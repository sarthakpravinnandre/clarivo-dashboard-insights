import { getChartInsight } from '../shared/utils/chartInsights';
import React, { useState, useCallback, useRef, useEffect } from 'react';
import { useDatasets } from '../state/DatasetsContext';
import { BarChart, KpiChart } from '../shared/charts';
import { LineChart } from '../shared/charts/LineChart';
import { DonutChart } from '../shared/charts/DonutChart';
import { ScatterChart } from '../shared/charts/ScatterChart';
import { HistogramChart } from '../shared/charts/HistogramChart';
import { AreaChart } from '../shared/charts/AreaChart';
import { BoxPlotChart } from '../shared/charts/BoxPlotChart';
import { HeatmapChart } from '../shared/charts/HeatmapChart';
import { BubbleChart } from '../shared/charts/BubbleChart';
import { RadarChart } from '../shared/charts/RadarChart';
import { TreemapChart } from '../shared/charts/TreemapChart';
import { sanitizeChartData, buildAdvancedLineSeries } from '../shared/chartUtils';
import { getVisualizationSeries } from '../services/api';
import toast from 'react-hot-toast';
import {
  BarChartIcon,
  LineChartIcon,
  PieChartIcon,
  ScatterPlotIcon,
  AreaChartIcon,
  HistogramIcon,
  BoxPlotIcon,
  HeatmapIcon,
  DonutChartIcon
} from '../shared/icons/ChartIcons';
import { chartCatalog, chartCategoryMeta, chartCategoryOrder, uniqueChartCatalog } from '../shared/constants/chartCatalog';

interface ChartInstance {
  id: string;
  type: 'bar' | 'line' | 'donut' | 'pie' | 'scatter' | 'histogram' | 'heatmap' | 'area' | 'boxplot' | 'bubble' | 'radar' | 'treemap' | 'kpi';
  title: string;
  xColumn: string;
  yColumn: string;
  zColumn?: string;
  insight?: string;
  position: { x: number; y: number };
  size: { width: number; height: number };
  data: any[];
  config: ChartConfig;
  minimized?: boolean;
}

interface ChartConfig {
  colors: string[];
  showLegend: boolean;
  showGrid: boolean;
  theme: 'light' | 'dark';
  showValues?: boolean;
  colorScheme?: 'default' | 'categorical' | 'performance';
  showAverage?: boolean;
  sortBy?: 'none' | 'ascending' | 'descending' | 'alphabetical';
  seriesKeys?: string[];
	stacked?: boolean;
	rightAxisKeys?: string[];
}

interface Filter {
  column: string;
  operator: 'equals' | 'contains' | 'between' | 'greater' | 'less';
  values: any[];
  active: boolean;
}

interface CustomChartForm {
  type: ChartInstance['type'];
  title: string;
  xColumn: string;
  yColumn: string;
  yColumns: string[];
  multiSeries: boolean;
	stacked: boolean;
	dualAxis: boolean;
	rightYColumn: string;
  zColumn: string;
  showValues: boolean;
  colorScheme: 'default' | 'categorical' | 'performance';
  showAverage: boolean;
  sortBy: 'none' | 'ascending' | 'descending' | 'alphabetical';
  forecastEnabled: boolean;
  forecastPeriods: number;
}

export const VisualizationStudio: React.FC = () => {
  const { preview, datasets, selectedId } = useDatasets();
  const [charts, setCharts] = useState<ChartInstance[]>([]);
  const [selectedChart, setSelectedChart] = useState<string | null>(null);
  const [dashboardName, setDashboardName] = useState('Untitled Dashboard');
  const [showSavedDashboards, setShowSavedDashboards] = useState(false);
  const [savedDashboards, setSavedDashboards] = useState<Array<{ key: string; name: string; createdAt?: string; chartsCount: number }>>([]);
  const savedDashboardsAnchorRef = useRef<HTMLButtonElement | null>(null);
  const savedDashboardsMenuRef = useRef<HTMLDivElement | null>(null);
  const [showAutoArrangeMenu, setShowAutoArrangeMenu] = useState(false);
  const autoArrangeAnchorRef = useRef<HTMLButtonElement | null>(null);
  const autoArrangeMenuRef = useRef<HTMLDivElement | null>(null);
  const [showChartPanel, setShowChartPanel] = useState(false);
  const [showRightPanel, setShowRightPanel] = useState(false);
  const [activeSidebarTab, setActiveSidebarTab] = useState<'charts' | 'data'>('charts');
  const [isLeftSidebarMinimized, setIsLeftSidebarMinimized] = useState(false);
  const [filters, setFilters] = useState<Filter[]>([]);
  const [customChart, setCustomChart] = useState<CustomChartForm>({
    type: 'bar',
    title: '',
    xColumn: '',
    yColumn: '',
    yColumns: [],
    multiSeries: false,
	stacked: false,
	dualAxis: false,
	rightYColumn: '',
    zColumn: '',
    showValues: false,
    colorScheme: 'default',
    showAverage: false,
    sortBy: 'none',
    forecastEnabled: false,
    forecastPeriods: 12
  });

  // Enhanced drag and drop state
  const [isDragging, setIsDragging] = useState(false);
  const [isResizing, setIsResizing] = useState(false);
  const [dragOffset, setDragOffset] = useState({ x: 0, y: 0 });
  const [draggedChart, setDraggedChart] = useState<string | null>(null);
  const [resizedChart, setResizedChart] = useState<string | null>(null);
  const [dragStartPos, setDragStartPos] = useState({ x: 0, y: 0 });
  const [resizeStartSize, setResizeStartSize] = useState({ width: 0, height: 0 });

  const canvasRef = useRef<HTMLDivElement>(null);
  const chartRefs = useRef<{ [key: string]: HTMLDivElement | null }>({});

  // Grid and snapping settings
  const GRID_SIZE = 20;
  const MIN_CHART_SIZE = { width: 280, height: 200 };
  const MAX_CHART_SIZE = { width: 1200, height: 800 };
  const [showGrid, setShowGrid] = useState(false);
  const [snapToGrid, setSnapToGrid] = useState(false);

  // Get data and columns from current dataset (preview only; charts are computed server-side for full accuracy)
  const data = preview?.data || [];
  const columns = preview?.columns || [];
  const currentDataset = datasets.find(d => d.id === selectedId);
  const categoricalColumns = columns.filter((col: string) => {
    const sampleValues = data.slice(0, 100).map((row: any) => row[col]);
    return sampleValues.some((val: any) => typeof val === 'string' || isNaN(Number(val)));
  });
  const numericColumns = columns.filter((col: string) => {
    const sampleValues = data.slice(0, 100).map((row: any) => row[col]);
    return sampleValues.every((val: any) => !isNaN(Number(val)) && val !== null && val !== '');
  });

  const getColumnType = useCallback((column: string): 'number' | 'string' | 'date' => {
    if (numericColumns.includes(column)) return 'number';
    if (categoricalColumns.includes(column)) return 'string';
    return 'string';
  }, [numericColumns, categoricalColumns]);

  const selectedChartMeta = chartCatalog.find(entry => entry.type === customChart.type);

  const builderChartGroups = chartCategoryOrder
    .map(category => ({
      category,
      charts: uniqueChartCatalog.filter(entry => entry.category === category)
    }))
    .filter(group => group.charts.length > 0);

  // Create chart data based on columns (legacy preview-based fallback; primary chart data is fetched server-side)
  const createChartData = useCallback((xColumn: string, yColumn: string, options?: { zColumn?: string; chartType?: ChartInstance['type']; }) => {
    if (!data.length) return [];

    const zColumn = options?.zColumn;
    let chartData = [];
    const MAX_POINTS = 100;

    if (yColumn === 'count') {
      // Count aggregation for categorical data
      const counts = data.reduce((acc: Record<string, number>, row: any) => {
        const key = String(row[xColumn] || 'Unknown');
        acc[key] = (acc[key] || 0) + 1;
        return acc;
      }, {});

      chartData = Object.entries(counts)
        .sort(([,a]: [string, number], [,b]: [string, number]) => b - a)
        .slice(0, 20)
        .map(([category, value]) => ({
          category,
          value,
          [xColumn]: category,
          [yColumn]: value
        }));
    } else if (xColumn === 'index') {
      // Index-based data for trends - sample if too large
      const step = data.length > MAX_POINTS ? Math.ceil(data.length / MAX_POINTS) : 1;
      chartData = [];
      for (let i = 0; i < data.length; i += step) {
        const row = data[i];
        chartData.push({
          category: (i + 1).toString(),
          value: Number(row[yColumn]) || 0,
          [xColumn]: i + 1,
          [yColumn]: Number(row[yColumn]) || 0
        });
      }
    } else {
      // Direct column mapping with aggregation for categorical x-axis
      if (getColumnType(xColumn) === 'string') {
        // Group by categorical column and aggregate numeric column
        const groups = data.reduce((acc: Record<string, number[]>, row: any) => {
          const key = String(row[xColumn] || 'Unknown');
          if (!acc[key]) acc[key] = [];
          acc[key].push(Number(row[yColumn]) || 0);
          return acc;
        }, {} as Record<string, number[]>);

        chartData = Object.entries(groups)
          .map(([category, values]: [string, number[]]) => ({
            category,
            value: values.reduce((sum: number, val: number) => sum + val, 0) / values.length,
            [xColumn]: category,
            [yColumn]: values.reduce((sum: number, val: number) => sum + val, 0) / values.length
          }))
          .sort((a, b) => b.value - a.value)
          .slice(0, 20);
      } else {
        // Both numeric - direct mapping with sampling for large datasets
          const step = data.length > MAX_POINTS ? Math.ceil(data.length / MAX_POINTS) : 1;
        chartData = [];
        
        for (let i = 0; i < data.length; i += step) {
          const row = data[i];
          if (row[xColumn] != null && row[yColumn] != null) {
            chartData.push({
              category: String(row[xColumn]),
              value: Number(row[yColumn]) || 0,
              [xColumn]: Number(row[xColumn]) || 0,
              [yColumn]: Number(row[yColumn]) || 0,
              size: zColumn ? Number(row[zColumn]) || 0 : undefined
            });
          }
        }
      }
    }

    return chartData;
  }, [data, getColumnType]);

  // Ensure z-axis default is populated when required
  useEffect(() => {
    const requiresZAxis = chartCatalog.find(entry => entry.type === customChart.type)?.builder?.requiresZAxis;

    if (requiresZAxis) {
      if (!customChart.zColumn && numericColumns.length > 0) {
        setCustomChart(prev => ({
          ...prev,
          zColumn: numericColumns[1] || numericColumns[0] || ''
        }));
      }
    } else if (customChart.zColumn) {
      setCustomChart(prev => ({
        ...prev,
        zColumn: ''
      }));
    }
  }, [customChart.type, customChart.zColumn, numericColumns]);

  // Chart type recommendations
  const getChartRecommendations = useCallback(() => {
    if (!data.length || !columns.length) return [];

    const recommendations: Array<{
      type: 'bar' | 'line' | 'donut' | 'pie' | 'area' | 'scatter' | 'histogram' | 'heatmap' | 'boxplot' | 'radar' | 'treemap';
      title: string;
      xColumn: string;
      yColumn: string;
      reason: string;
      confidence: number;
    }> = [];

    // Categorical distributions
    categoricalColumns.slice(0, 3).forEach((catCol: string) => {
      recommendations.push({
        type: 'bar' as const,
        title: `${catCol} Distribution`,
        xColumn: catCol,
        yColumn: 'count',
        reason: 'Shows frequency of categories',
        confidence: 0.9
      });
      
      recommendations.push({
        type: 'donut' as const,
        title: `${catCol} Breakdown`,
        xColumn: catCol,
        yColumn: 'count',
        reason: 'Visual proportion of categories',
        confidence: 0.85
      });

      recommendations.push({
        type: 'treemap' as const,
        title: `${catCol} Composition (Treemap)`,
        xColumn: catCol,
        yColumn: 'count',
        reason: 'Treemap highlights which categories dominate',
        confidence: 0.78
      });

      recommendations.push({
        type: 'radar' as const,
        title: `${catCol} Comparison (Radar)`,
        xColumn: catCol,
        yColumn: 'count',
        reason: 'Alternative comparison view for small category sets',
        confidence: 0.7
      });
    });

    // Numeric trends
    numericColumns.slice(0, 3).forEach((numCol: string) => {
      recommendations.push({
        type: 'line' as const,
        title: `${numCol} Trend`,
        xColumn: 'index',
        yColumn: numCol,
        reason: 'Shows progression over sequence',
        confidence: 0.8
      });
      
      recommendations.push({
        type: 'area' as const,
        title: `${numCol} Area Trend`,
        xColumn: 'index',
        yColumn: numCol,
        reason: 'Shows cumulative progression with filled area',
        confidence: 0.75
      });

      recommendations.push({
        type: 'histogram' as const,
        title: `${numCol} Distribution`,
        xColumn: numCol,
        yColumn: 'frequency',
        reason: 'Shows distribution shape and outliers',
        confidence: 0.85
      });
    });

    // Cross-column analysis
    categoricalColumns.slice(0, 2).forEach((catCol: string) => {
      numericColumns.slice(0, 2).forEach((numCol: string) => {
        recommendations.push({
          type: 'bar' as const,
          title: `Average ${numCol} by ${catCol}`,
          xColumn: catCol,
          yColumn: numCol,
          reason: `Compare ${numCol} across ${catCol} categories`,
          confidence: 0.95
        });
      });
    });

    // Box plots for numeric distributions
    numericColumns.slice(0, 2).forEach((numCol: string) => {
      recommendations.push({
        type: 'boxplot' as const,
        title: `${numCol} Box Plot`,
        xColumn: 'category',
        yColumn: numCol,
        reason: 'Shows quartiles, median, and outliers',
        confidence: 0.8
      });
    });

    // Correlation analysis (scatter plots)
    for (let i = 0; i < numericColumns.length - 1; i++) {
      for (let j = i + 1; j < numericColumns.length && j < i + 2; j++) {
        recommendations.push({
          type: 'scatter' as const,
          title: `${numericColumns[i]} vs ${numericColumns[j]}`,
          xColumn: numericColumns[i],
          yColumn: numericColumns[j],
          reason: 'Explore correlation between numeric variables',
          confidence: 0.8
        });
      }
    }

    // Box plots for numeric distributions by category
    if (categoricalColumns.length > 0 && numericColumns.length > 0) {
      recommendations.push({
        type: 'boxplot' as const,
        title: `${numericColumns[0]} Distribution Analysis`,
        xColumn: categoricalColumns[0],
        yColumn: numericColumns[0],
        reason: 'Shows quartiles, outliers, and distribution shape',
        confidence: 0.7
      });
    }

    // Heatmap for correlation matrix
    if (numericColumns.length >= 2) {
      recommendations.push({
        type: 'heatmap' as const,
        title: 'Data Correlation Heatmap',
        xColumn: numericColumns[0],
        yColumn: numericColumns[1],
        reason: 'Shows relationships between multiple variables',
        confidence: 0.6
      });
    }

    return recommendations.slice(0, 12);
  }, [data, columns, categoricalColumns, numericColumns]);

  const fetchServerChartData = useCallback(
    async (
      type: ChartInstance['type'],
      xColumn: string,
      yColumn: string | null,
      options?: { zColumn?: string }
    ) => {
      if (!selectedId) return [] as any[];

      const payload = {
        chart_type: type,
        x_column: xColumn,
        y_column: yColumn ?? null,
        z_column: options?.zColumn || null,
        top_n: 50,
        max_points: 500,
        bins: 15,
      };

      const resp = await getVisualizationSeries(selectedId, payload as any);
      return sanitizeChartData((resp as any)?.data || []);
    },
    [selectedId]
  );

  const fetchMultiSeriesXYData = useCallback(
    async (type: 'line' | 'area' | 'bar', xColumn: string, yColumns: string[]) => {
      if (!selectedId) return [] as any[];

      const uniqueY = Array.from(new Set((yColumns || []).filter(Boolean)));
      if (uniqueY.length === 0) return [] as any[];

      const seriesResults = await Promise.all(
        uniqueY.map(async (yCol) => {
          const series = await fetchServerChartData(type as any, xColumn, yCol);
          return { yCol, series };
        })
      );

      const order: string[] = [];
      const byCategory = new Map<string, Record<string, any>>();

      for (const { yCol, series } of seriesResults) {
        for (const point of series || []) {
          const category = String((point as any)?.category ?? '');
          if (!byCategory.has(category)) {
            byCategory.set(category, { category });
            order.push(category);
          }

          const v = (point as any)?.[yCol];
          const value = typeof v === 'number' ? v : Number((point as any)?.value);
          (byCategory.get(category) as any)[yCol] = Number.isFinite(value) ? value : null;
        }
      }

      return order.map((k) => byCategory.get(k)).filter(Boolean) as any[];
    },
    [fetchServerChartData, selectedId]
  );

  const fetchMultiSeriesLineData = useCallback(
    async (xColumn: string, yColumns: string[]) => {
      return fetchMultiSeriesXYData('line', xColumn, yColumns);
    },
    [fetchMultiSeriesXYData]
  );

  const addKpiQuick = useCallback(async () => {
    if (!selectedId) {
      toast.error('No dataset selected');
      return;
    }

    const col = numericColumns[0];
    if (!col) {
      toast.error('No numeric columns available for KPI');
      return;
    }

    const toastId = toast.loading('Computing KPIs over full dataset...');
    try {
      const kpiData = await fetchServerChartData('kpi', col, null);
      toast.dismiss(toastId);

      if (!kpiData || kpiData.length === 0) {
        toast.error('No KPI data available');
        return;
      }

      const newChart: ChartInstance = {
        id: `chart-${Date.now()}`,
        type: 'kpi',
        title: `KPIs: ${col}`,
        xColumn: col,
        yColumn: '',
        insight: getChartInsight({ type: 'kpi', data: kpiData, xLabel: col }) || undefined,
        position: { x: 50 + charts.length * 30, y: 50 + charts.length * 30 },
        size: { width: 420, height: 260 },
        data: kpiData,
        config: {
          colors: ['#3b82f6', '#10b981', '#f59e0b', '#ef4444', '#8b5cf6'],
          showLegend: false,
          showGrid: false,
          theme: 'dark',
        },
      };

      setCharts((prev) => [...prev, newChart]);
      setSelectedChart(newChart.id);
      toast.success('Added KPI cards');
    } catch (e: any) {
      toast.dismiss(toastId);
      toast.error(e?.response?.data?.detail || 'Failed to compute KPI');
    }
  }, [charts.length, fetchServerChartData, numericColumns, selectedId]);

  // Add new chart to canvas
  const addChart = useCallback(async (type: ChartInstance['type'], title: string, xColumn: string, yColumn: string) => {
    const toastId = toast.loading('Computing chart over full dataset...');
    try {
      const chartData = await fetchServerChartData(type, xColumn, yColumn);
      toast.dismiss(toastId);

      const insight = getChartInsight({
        type: type as any,
        data: chartData,
        xLabel: xColumn,
        yLabel: yColumn,
      }) || undefined;

      if (!chartData || chartData.length === 0) {
        toast.error('No data available for this chart');
        return;
      }

      let preparedData = chartData;
    let seriesKeys: string[] | undefined;

    if (type === 'line') {
      const enriched = buildAdvancedLineSeries(chartData as any);
      preparedData = enriched.data;
      seriesKeys = enriched.seriesKeys;
    }

    const newChart: ChartInstance = {
      id: `chart-${Date.now()}`,
      type,
      title,
      xColumn,
      yColumn,
      position: { x: 50 + charts.length * 30, y: 50 + charts.length * 30 },
      size: { width: 500, height: 400 },
      data: preparedData,
      config: {
        colors: ['#3b82f6', '#10b981', '#f59e0b', '#ef4444', '#8b5cf6'],
        showLegend: true,
        showGrid: true,
        theme: 'dark',
        showValues: false,
        colorScheme: 'default',
        showAverage: false,
        sortBy: 'none',
        ...(seriesKeys ? { seriesKeys } : {})
      }
    };

    setCharts(prev => [...prev, newChart]);
    setSelectedChart(newChart.id);
    toast.success(`Added ${title} chart`);
    } catch (e: any) {
      toast.dismiss(toastId);
      toast.error(e?.response?.data?.detail || 'Failed to compute chart');
    }
  }, [charts.length, fetchServerChartData]);

  // Remove chart
  const removeChart = useCallback((chartId: string) => {
    setCharts(prev => prev.filter(c => c.id !== chartId));
    if (selectedChart === chartId) {
      setSelectedChart(null);
    }
    toast.success('Chart removed');
  }, [selectedChart]);

  // Enhanced drag and drop handlers
  const handleMouseDown = useCallback((e: React.MouseEvent, chartId: string, action: 'drag' | 'resize' = 'drag') => {
    e.preventDefault();
    e.stopPropagation();

    const chart = charts.find(c => c.id === chartId);
    if (!chart) return;

    const canvasRect = canvasRef.current?.getBoundingClientRect();
    const canvas = canvasRef.current;
    if (!canvasRect || !canvas) return;

    if (action === 'drag') {
      setIsDragging(true);
      setDraggedChart(chartId);
      setDragStartPos({ x: chart.position.x, y: chart.position.y });
      setDragOffset({
        x: e.clientX - canvasRect.left - (chart.position.x - canvas.scrollLeft),
        y: e.clientY - canvasRect.top - (chart.position.y - canvas.scrollTop)
      });
    } else if (action === 'resize') {
      setIsResizing(true);
      setResizedChart(chartId);
      setResizeStartSize({ width: chart.size.width, height: chart.size.height });
      setDragOffset({
        x: e.clientX - canvasRect.left - (chart.position.x - canvas.scrollLeft + chart.size.width),
        y: e.clientY - canvasRect.top - (chart.position.y - canvas.scrollTop + chart.size.height)
      });
    }

    setSelectedChart(chartId);
  }, [charts]);

  const handleMouseMove = useCallback((e: MouseEvent) => {
    if (!canvasRef.current) return;

    const canvasRect = canvasRef.current.getBoundingClientRect();
    const canvas = canvasRef.current;

    if (isDragging && draggedChart) {
      const chart = charts.find(c => c.id === draggedChart);
      if (!chart) return;

      let newX = e.clientX - canvasRect.left - dragOffset.x + canvas.scrollLeft;
      let newY = e.clientY - canvasRect.top - dragOffset.y + canvas.scrollTop;

      // Grid snapping (optional - can be toggled)
      if (snapToGrid) {
        newX = Math.round(newX / GRID_SIZE) * GRID_SIZE;
        newY = Math.round(newY / GRID_SIZE) * GRID_SIZE;
      }

      // Auto-scroll when dragging near edges
      const scrollThreshold = 50;
      const scrollSpeed = 10;

      if (e.clientX - canvasRect.left < scrollThreshold && canvas.scrollLeft > 0) {
        canvas.scrollLeft -= scrollSpeed;
      }
      if (e.clientX - canvasRect.right > -scrollThreshold && canvas.scrollLeft < canvas.scrollWidth - canvas.clientWidth) {
        canvas.scrollLeft += scrollSpeed;
      }
      if (e.clientY - canvasRect.top < scrollThreshold && canvas.scrollTop > 0) {
        canvas.scrollTop -= scrollSpeed;
      }
      if (e.clientY - canvasRect.bottom > -scrollThreshold && canvas.scrollTop < canvas.scrollHeight - canvas.clientHeight) {
        canvas.scrollTop += scrollSpeed;
      }

      setCharts(prev => prev.map(c =>
        c.id === draggedChart
          ? { ...c, position: { x: newX, y: newY } }
          : c
      ));
    }

    if (isResizing && resizedChart) {
      const chart = charts.find(c => c.id === resizedChart);
      if (!chart) return;

      const deltaX = e.clientX - canvasRect.left - (chart.position.x - canvas.scrollLeft + chart.size.width) - dragOffset.x;
      const deltaY = e.clientY - canvasRect.top - (chart.position.y - canvas.scrollTop + chart.size.height) - dragOffset.y;

      let newWidth = resizeStartSize.width + deltaX;
      let newHeight = resizeStartSize.height + deltaY;

      // Grid snapping for resize
      newWidth = Math.round(newWidth / GRID_SIZE) * GRID_SIZE;
      newHeight = Math.round(newHeight / GRID_SIZE) * GRID_SIZE;

      // Constrain to min/max sizes
      newWidth = Math.max(MIN_CHART_SIZE.width, Math.min(newWidth, MAX_CHART_SIZE.width));
      newHeight = Math.max(MIN_CHART_SIZE.height, Math.min(newHeight, MAX_CHART_SIZE.height));

      setCharts(prev => prev.map(c =>
        c.id === resizedChart
          ? { ...c, size: { width: newWidth, height: newHeight } }
          : c
      ));
    }
  }, [isDragging, isResizing, draggedChart, resizedChart, dragOffset, resizeStartSize, charts, snapToGrid]);

  const handleMouseUp = useCallback(() => {
    setIsDragging(false);
    setIsResizing(false);
    setDraggedChart(null);
    setResizedChart(null);
    setDragOffset({ x: 0, y: 0 });
  }, []);

  // Keyboard shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Delete selected chart
      if (e.key === 'Delete' && selectedChart) {
        removeChart(selectedChart);
        e.preventDefault();
      }

      // Select all charts (Ctrl+A)
      if (e.ctrlKey && e.key === 'a') {
        e.preventDefault();
        // Could implement multi-select in future
      }

      // Auto arrange (Ctrl+R)
      if (e.ctrlKey && e.key === 'r') {
        autoArrangeCharts();
        e.preventDefault();
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [selectedChart, removeChart]);

  // Add event listeners
  useEffect(() => {
    if (draggedChart || isResizing) {
      document.addEventListener('mousemove', handleMouseMove);
      document.addEventListener('mouseup', handleMouseUp);
      
      return () => {
        document.removeEventListener('mousemove', handleMouseMove);
        document.removeEventListener('mouseup', handleMouseUp);
      };
    }
  }, [draggedChart, isResizing, handleMouseMove, handleMouseUp]);


  // Apply filters to chart data
  const getFilteredData = useCallback((originalData: any[]) => {
    let filteredData = [...originalData];

    filters.filter(f => f.active).forEach(filter => {
      filteredData = filteredData.filter(row => {
        const value = row[filter.column];
        switch (filter.operator) {
          case 'equals':
            return filter.values.includes(value);
          case 'contains':
            return filter.values.some(filterVal => 
              String(value).toLowerCase().includes(String(filterVal).toLowerCase())
            );
          case 'between':
            return value >= filter.values[0] && value <= filter.values[1];
          case 'greater':
            return value > filter.values[0];
          case 'less':
            return value < filter.values[0];
          default:
            return true;
        }
      });
    });

    return filteredData;
  }, [filters]);

  // Render chart component
  const renderChart = useCallback((chart: ChartInstance) => {
    const filteredData = getFilteredData(chart.data);
    const commonProps = {
      data: filteredData,
      title: '', // We'll show title in header
      showLegend: chart.config.showLegend,
      showGrid: chart.config.showGrid,
      theme: 'dark' as const,
      compact: true
    };

    switch (chart.type) {
      case 'bar':
        return (
          <BarChart 
            {...commonProps} 
            showValues={chart.config.showValues}
            colorScheme={chart.config.colorScheme}
            showAverage={chart.config.showAverage}
            sortBy={chart.config.sortBy}
			seriesKeys={chart.config.seriesKeys}
			stacked={chart.config.stacked}
          />
        );
      case 'line':
		return <LineChart {...commonProps} seriesKeys={chart.config.seriesKeys} rightAxisKeys={chart.config.rightAxisKeys} />;
      case 'donut':
        return <DonutChart {...commonProps} />;
      case 'pie':
        return <DonutChart {...commonProps} innerRadius={0} />;
      case 'scatter':
        return <ScatterChart {...commonProps} />;
      case 'histogram':
        return <HistogramChart {...commonProps} bins={15} />;
      case 'area':
		return <AreaChart {...commonProps} seriesKeys={chart.config.seriesKeys} stacked={chart.config.stacked} />;
	  case 'kpi':
		return <KpiChart data={filteredData as any} compact={true} />;
      case 'heatmap':
        // Transform data for heatmap
        const heatmapData = filteredData.map((item, index) => ({
          x: item.category,
          y: 'Value',
          value: item.value
        }));
        return <HeatmapChart data={heatmapData} title={chart.title} />;
      case 'boxplot':
        if (filteredData.length === 0) {
          return <div className="flex items-center justify-center h-full text-gray-400">No data for box plot</div>;
        }

        // Prefer server-computed quartiles (full-dataset accurate)
        const first: any = filteredData[0];
        const looksPrecomputed = typeof first?.q1 === 'number' && typeof first?.median === 'number' && typeof first?.q3 === 'number';
        if (looksPrecomputed) {
          return <BoxPlotChart data={filteredData as any} title={chart.title} />;
        }

        // Legacy fallback: approximate quartiles from provided values
        const values = filteredData
          .map((d: any) => (typeof d?.value === 'number' ? d.value : Number(d?.value ?? NaN)))
          .filter((v: any) => typeof v === 'number' && !isNaN(v))
          .sort((a: number, b: number) => a - b);
        if (values.length === 0) {
          return <div className="flex items-center justify-center h-full text-gray-400">No numeric data for box plot</div>;
        }
        const boxplotData = [{
          category: 'Data',
          value: values[Math.floor(values.length * 0.5)] || 0,
          min: Math.min(...values),
          q1: values[Math.floor(values.length * 0.25)] || 0,
          median: values[Math.floor(values.length * 0.5)] || 0,
          q3: values[Math.floor(values.length * 0.75)] || 0,
          max: Math.max(...values)
        }];
        return <BoxPlotChart data={boxplotData} title={chart.title} />;
      case 'bubble':
        return (
          <BubbleChart
            data={filteredData}
            title=""
            showLegend={chart.config.showLegend}
            showGrid={chart.config.showGrid}
            colorScheme={chart.config.colorScheme}
          />
        );
      case 'radar':
        return (
          <RadarChart
            data={filteredData}
            title=""
            showLegend={chart.config.showLegend}
            showGrid={chart.config.showGrid}
            colorScheme={chart.config.colorScheme}
          />
        );
      case 'treemap':
        return (
          <TreemapChart
            data={filteredData}
            title=""
            showLegend={chart.config.showLegend}
            colorScheme={chart.config.colorScheme}
          />
        );
      default:
        return <div className="flex items-center justify-center h-full text-gray-400">
          <div className="text-center">
            <div className="text-4xl mb-2">🚧</div>
            <p>Chart type '{chart.type}' coming soon...</p>
          </div>
        </div>;
    }
  }, [getFilteredData]);

  // Auto-arrange charts in a grid
  const autoArrangeCharts = useCallback((fixedCols?: number) => {
    if (charts.length === 0) return;
    
    const canvasRect = canvasRef.current?.getBoundingClientRect();
    if (!canvasRect) return;
    
    const padding = 20;
    const cols = Math.max(1, Math.min(charts.length, fixedCols ?? Math.floor(Math.sqrt(charts.length))));
    const availableWidth = canvasRect.width - (padding * 2);
    const availableHeight = canvasRect.height - (padding * 2);
    
    const chartWidth = Math.min(500, (availableWidth - (padding * (cols - 1))) / cols);
    const chartHeight = Math.min(400, chartWidth * 0.8); // Maintain aspect ratio
    
    const arrangedCharts = charts.map((chart, index) => {
      const col = index % cols;
      const row = Math.floor(index / cols);
      
      const x = padding + col * (chartWidth + padding);
      const y = padding + row * (chartHeight + padding);
      
      return {
        ...chart,
        position: { x, y },
        size: { width: chartWidth, height: chartHeight }
      };
    });
    
    setCharts(arrangedCharts);
    toast.success('Charts auto-arranged!');
  }, [charts]);

  // Save dashboard
  const saveDashboard = useCallback(() => {
    const dashboard = {
      name: dashboardName,
      charts,
      filters,
      createdAt: new Date().toISOString()
    };
    
    localStorage.setItem(`clarivo-dashboard-${Date.now()}`, JSON.stringify(dashboard));
    toast.success('Dashboard saved successfully!');
  }, [dashboardName, charts, filters]);

  const refreshSavedDashboards = useCallback(() => {
    try {
      const prefix = 'clarivo-dashboard-';
      const keys: string[] = [];
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && k.startsWith(prefix)) keys.push(k);
      }

      const items: Array<{ key: string; name: string; createdAt?: string; chartsCount: number }> = [];
      keys.forEach((key) => {
        try {
          const raw = localStorage.getItem(key);
          if (!raw) return;
          const parsed: unknown = JSON.parse(raw);
          const parsedObj = (parsed && typeof parsed === 'object') ? (parsed as any) : null;
          const name = typeof parsedObj?.name === 'string' ? parsedObj.name : 'Untitled Dashboard';
          const createdAt = typeof parsedObj?.createdAt === 'string' ? parsedObj.createdAt : undefined;
          const chartsCount = Array.isArray(parsedObj?.charts) ? parsedObj.charts.length : 0;
          items.push({ key, name, createdAt, chartsCount });
        } catch {
          // ignore invalid entries
        }
      });

      items.sort((a, b) => {
        const at = a.createdAt ? Date.parse(a.createdAt) : NaN;
        const bt = b.createdAt ? Date.parse(b.createdAt) : NaN;
        if (!Number.isNaN(at) && !Number.isNaN(bt)) return bt - at;
        if (!Number.isNaN(at)) return -1;
        if (!Number.isNaN(bt)) return 1;
        return b.key.localeCompare(a.key);
      });

      setSavedDashboards(items);
    } catch {
      setSavedDashboards([]);
    }
  }, []);

  const loadSavedDashboard = useCallback((key: string) => {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) {
        toast.error('Saved dashboard not found');
        return;
      }
      const parsed = JSON.parse(raw);
      const name = typeof parsed?.name === 'string' ? parsed.name : 'Untitled Dashboard';
      const nextCharts = Array.isArray(parsed?.charts) ? parsed.charts : [];
      const nextFilters = Array.isArray(parsed?.filters) ? parsed.filters : [];

      setDashboardName(name);
      setCharts(nextCharts);
      setFilters(nextFilters);
      setSelectedChart(null);
      chartRefs.current = {};
      setActiveSidebarTab('charts');
      setShowSavedDashboards(false);
      toast.success('Dashboard loaded');
    } catch {
      toast.error('Failed to load dashboard');
    }
  }, []);

  const deleteSavedDashboard = useCallback((key: string) => {
    if (!window.confirm('Delete this saved dashboard?')) return;
    try {
      localStorage.removeItem(key);
      refreshSavedDashboards();
      toast.success('Dashboard deleted');
    } catch {
      toast.error('Failed to delete dashboard');
    }
  }, [refreshSavedDashboards]);

  useEffect(() => {
    if (showSavedDashboards) refreshSavedDashboards();
  }, [showSavedDashboards, refreshSavedDashboards]);

  useEffect(() => {
    if (!showSavedDashboards) return;
    const anchor = savedDashboardsAnchorRef.current;
    const menu = savedDashboardsMenuRef.current;
    if (!anchor || !menu) return;

    const position = () => {
      const rect = anchor.getBoundingClientRect();
      const menuWidth = 320; // w-80
      const gap = 8;
      const left = Math.max(12, Math.min(rect.right - menuWidth, window.innerWidth - menuWidth - 12));
      const top = Math.min(window.innerHeight - 24, rect.bottom + gap);
      menu.style.left = `${left}px`;
      menu.style.top = `${top}px`;
    };

    position();
    window.addEventListener('resize', position);
    window.addEventListener('scroll', position, true);
    return () => {
      window.removeEventListener('resize', position);
      window.removeEventListener('scroll', position, true);
    };
  }, [showSavedDashboards]);

  useEffect(() => {
    if (!showAutoArrangeMenu) return;
    const anchor = autoArrangeAnchorRef.current;
    const menu = autoArrangeMenuRef.current;
    if (!anchor || !menu) return;

    const position = () => {
      const rect = anchor.getBoundingClientRect();
      const menuWidth = 220;
      const gap = 8;
      const left = Math.max(12, Math.min(rect.right - menuWidth, window.innerWidth - menuWidth - 12));
      const top = Math.min(window.innerHeight - 24, rect.bottom + gap);
      menu.style.left = `${left}px`;
      menu.style.top = `${top}px`;
    };

    position();
    window.addEventListener('resize', position);
    window.addEventListener('scroll', position, true);
    return () => {
      window.removeEventListener('resize', position);
      window.removeEventListener('scroll', position, true);
    };
  }, [showAutoArrangeMenu]);

  // Quick sample chart for demo
  const createTestChart = useCallback(() => {
    const testData = [
      { category: 'A', value: 10 },
      { category: 'B', value: 20 },
      { category: 'C', value: 15 },
      { category: 'D', value: 25 },
      { category: 'E', value: 12 }
    ];

    const insight = getChartInsight({
      type: 'bar',
      data: testData,
      xLabel: 'category',
      yLabel: 'value',
    }) || undefined;

    const testChart: ChartInstance = {
      id: `test-chart-${Date.now()}`,
      type: 'bar',
      title: 'Sample Bar Chart',
      xColumn: 'category',
      yColumn: 'value',
		insight,
      position: { x: 100, y: 100 },
      size: { width: 500, height: 400 },
      data: testData,
      config: {
        colors: ['#3b82f6', '#10b981', '#f59e0b', '#ef4444', '#8b5cf6'],
        showLegend: true,
        showGrid: true,
        theme: 'dark',
        showValues: true,
        colorScheme: 'categorical',
        showAverage: true,
        sortBy: 'descending'
      }
    };
    setCharts(prev => [...prev, testChart]);
    toast.success('Sample chart added!');
  }, []);

  // Export dashboard
  const exportDashboard = useCallback(async (format: 'png' | 'pdf') => {
    if (!canvasRef.current) {
      toast.error('Canvas not available for export');
      return;
    }

    try {
      // Import html2canvas dynamically
      const html2canvas = (await import('html2canvas')).default;
      
      // Create canvas from the dashboard
      const canvas = await html2canvas(canvasRef.current, {
        backgroundColor: '#111827', // gray-900
        scale: 2, // Higher resolution
        useCORS: true,
        allowTaint: true,
        width: canvasRef.current.scrollWidth,
        height: canvasRef.current.scrollHeight
      });

      if (format === 'png') {
        // Download as PNG
        const link = document.createElement('a');
        link.download = `${dashboardName.replace(/\s+/g, '_')}_dashboard.png`;
        link.href = canvas.toDataURL('image/png');
        link.click();
        toast.success('Dashboard exported as PNG!');
      } else if (format === 'pdf') {
        // Import jsPDF dynamically
        const { jsPDF } = await import('jspdf');
        
        const imgData = canvas.toDataURL('image/png');
        const pdf = new jsPDF({
          orientation: canvas.width > canvas.height ? 'landscape' : 'portrait',
          unit: 'px',
          format: [canvas.width, canvas.height]
        });
        
        pdf.addImage(imgData, 'PNG', 0, 0, canvas.width, canvas.height);
        pdf.save(`${dashboardName.replace(/\s+/g, '_')}_dashboard.pdf`);
        toast.success('Dashboard exported as PDF!');
      }
    } catch (error) {
      console.error('Export failed:', error);
      toast.error('Export failed. Please try again.');
    }
  }, [dashboardName]);

  // Handle custom chart creation
  const handleCustomChartSubmit = useCallback(async () => {
    const isKpi = customChart.type === 'kpi';
    const supportsMultiSeries = (customChart.type === 'line' || customChart.type === 'area' || customChart.type === 'bar') && customChart.multiSeries;
    const isDualAxisLine = customChart.type === 'line' && customChart.dualAxis;
    const yCols = Array.from(new Set((customChart.yColumns || []).filter(Boolean)));

    if (!customChart.title || !customChart.xColumn) {
      toast.error('Please fill in all fields');
      return;
    }
    if (!isKpi) {
      if (isDualAxisLine && (!customChart.yColumn || !customChart.rightYColumn)) {
        toast.error('Please choose both Y columns for dual-axis line');
        return;
      }
      if (supportsMultiSeries && yCols.length === 0) {
        toast.error('Please select at least one Y column');
        return;
      }
      if (!supportsMultiSeries && !isDualAxisLine && !customChart.yColumn) {
        toast.error('Please select a Y column');
        return;
      }
    }

    const selectedDefinition = chartCatalog.find(entry => entry.type === customChart.type);
    const requiresZAxis = selectedDefinition?.builder?.requiresZAxis;

    if (requiresZAxis && !customChart.zColumn) {
      toast.error('Please choose a size column for bubble charts');
      return;
    }

    const toastId = toast.loading('Computing chart over full dataset...');
    let baseData: any[] = [];
    let seriesKeys: string[] | undefined;
    let rightAxisKeys: string[] | undefined;
    try {
      if (isKpi) {
        baseData = await fetchServerChartData('kpi', customChart.xColumn, null);
      } else if (isDualAxisLine) {
        const [leftSeries, rightSeries] = await Promise.all([
          fetchServerChartData('line', customChart.xColumn, customChart.yColumn),
          fetchServerChartData('line', customChart.xColumn, customChart.rightYColumn),
        ]);

        const order: string[] = [];
        const byCategory = new Map<string, Record<string, any>>();

        const addSeries = (series: any[], key: string) => {
          for (const point of series || []) {
            const category = String((point as any)?.category ?? '');
            if (!byCategory.has(category)) {
              byCategory.set(category, { category });
              order.push(category);
            }
            const v = (point as any)?.[key];
            const value = typeof v === 'number' ? v : Number((point as any)?.value);
            (byCategory.get(category) as any)[key] = Number.isFinite(value) ? value : null;
          }
        };

        addSeries(leftSeries, customChart.yColumn);
        addSeries(rightSeries, customChart.rightYColumn);

        baseData = order.map((k) => byCategory.get(k)).filter(Boolean) as any[];
        seriesKeys = [customChart.yColumn, customChart.rightYColumn].filter(Boolean);
        rightAxisKeys = [customChart.rightYColumn].filter(Boolean);
      } else if (supportsMultiSeries) {
        baseData = await fetchMultiSeriesXYData(customChart.type as any, customChart.xColumn, yCols);
        seriesKeys = yCols;
      } else {
        baseData = await fetchServerChartData(customChart.type, customChart.xColumn, customChart.yColumn, {
          zColumn: requiresZAxis ? customChart.zColumn : undefined,
        });
      }
      toast.dismiss(toastId);
    } catch (e: any) {
      toast.dismiss(toastId);
      toast.error(e?.response?.data?.detail || 'Failed to compute chart');
      return;
    }

    if (!baseData || baseData.length === 0) {
      toast.error('No data available for this chart');
      return;
    }

    // If forecasting is enabled for line/area charts, append forecast series
    let finalData = baseData;
    if ((customChart.type === 'line' || customChart.type === 'area') && !supportsMultiSeries && !isDualAxisLine && customChart.forecastEnabled && baseData.length > 1) {
      const values = baseData
        .map((d: any) => (typeof d?.value === 'number' ? d.value : Number(d?.[customChart.yColumn] ?? NaN)))
        .filter((v: any) => typeof v === 'number' && !isNaN(v));
      const n = values.length;
      let sumX = 0, sumY = 0, sumXY = 0, sumXX = 0;
      for (let i = 0; i < n; i++) {
        const x = i + 1;
        const y = values[i];
        sumX += x; sumY += y; sumXY += x * y; sumXX += x * x;
      }
      const denom = n * sumXX - sumX * sumX;
      if (denom !== 0) {
        const slope = (n * sumXY - sumX * sumY) / denom;
        const intercept = (sumY - slope * sumX) / n;
        const forecastPoints = Array.from({ length: Math.max(1, customChart.forecastPeriods || 0) }, (_, i) => {
          const x = n + (i + 1);
          return {
            category: `t+${i + 1}`,
            value: null as any,
            forecast: intercept + slope * x
          };
        });
        // ensure existing points have forecast null to render separate series
        finalData = baseData.map((d: any) => ({ ...d, forecast: null })).concat(forecastPoints);
      }
    }

    const newChart: ChartInstance = {
      id: `chart-${Date.now()}`,
      type: customChart.type,
      title: customChart.title,
      xColumn: customChart.xColumn,
      yColumn: isKpi ? '' : (supportsMultiSeries ? (yCols[0] || customChart.yColumn) : customChart.yColumn),
      zColumn: requiresZAxis ? customChart.zColumn : undefined,
      position: { x: 50 + charts.length * 30, y: 50 + charts.length * 30 },
      size: { width: 500, height: 400 },
      data: finalData,
      config: {
        colors: ['#3b82f6', '#10b981', '#f59e0b', '#ef4444', '#8b5cf6'],
        showLegend: true,
        showGrid: true,
        theme: 'dark',
        showValues: customChart.showValues,
        colorScheme: customChart.colorScheme,
        showAverage: customChart.showAverage,
        sortBy: customChart.sortBy,
		...(seriesKeys ? { seriesKeys } : {}),
		...(rightAxisKeys ? { rightAxisKeys } : {}),
		...((supportsMultiSeries && (customChart.type === 'bar' || customChart.type === 'area')) ? { stacked: customChart.stacked } : {})
      }
    };

    setCharts(prev => [...prev, newChart]);
    setSelectedChart(newChart.id);
    toast.success(`Added ${customChart.title} chart`);
    
    setCustomChart({ 
      type: 'bar', 
      title: '', 
      xColumn: '', 
      yColumn: '',
      yColumns: [],
      multiSeries: false,
		stacked: false,
		dualAxis: false,
		rightYColumn: '',
      zColumn: '',
      showValues: false,
      colorScheme: 'default',
      showAverage: false,
      sortBy: 'none',
      forecastEnabled: false,
      forecastPeriods: 12
    });
    setShowChartPanel(false);
  }, [customChart, charts.length, fetchMultiSeriesLineData, fetchMultiSeriesXYData, fetchServerChartData]);

  if (!currentDataset) {
    return (
      <div className="h-full flex items-center justify-center bg-gray-900">
        <div className="text-center">
          <div className="w-16 h-16 bg-gray-700 rounded-full flex items-center justify-center mx-auto mb-4">
            <svg className="w-8 h-8 text-gray-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" />
            </svg>
          </div>
          <h3 className="text-lg font-medium text-white mb-2">Select a Dataset</h3>
          <p className="text-gray-400">Choose a dataset to start creating visualizations</p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full bg-graphite-950 text-white">
      {/* Dashboard Title Bar */}
      <div className="flex items-center justify-between px-4 py-1 border-b border-graphite-800/50 bg-graphite-900/30">
        <div className="flex items-center gap-1 min-w-0">
          <span className="text-xs font-semibold text-text-secondary uppercase tracking-[0.25em]">Dashboard</span>
          <span className="text-text-muted">•</span>
          <input
            type="text"
            value={dashboardName}
            onChange={(e) => setDashboardName(e.target.value)}
            className="bg-transparent border-b border-transparent text-white text-xs font-medium focus:outline-none focus:border-primary/70 placeholder-text-muted transition-colors max-w-xs"
            placeholder="Untitled Dashboard"
            aria-label="Dashboard name"
          />
        </div>

        <div className="flex items-center gap-3">
          <button
            onClick={() => setShowChartPanel(true)}
            className="flex items-center gap-2 px-3 py-1.5 bg-gradient-to-r from-primary to-primary/80 text-white rounded-lg text-xs font-semibold tracking-wide shadow-lg shadow-primary/30 hover:shadow-primary/40 transition-all"
            title="Add chart"
          >
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
            </svg>
            Add Chart
          </button>
          <button
            onClick={addKpiQuick}
            className="flex items-center gap-2 px-3 py-1.5 bg-white/5 border border-white/10 text-white rounded-lg text-xs font-semibold tracking-wide hover:bg-white/10 transition-all"
            title="Add KPI cards"
          >
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 13h6m4 0h6M7 7v10m10-10v10" />
            </svg>
            Add KPI
          </button>
          <button
            ref={autoArrangeAnchorRef}
            onClick={() => setShowAutoArrangeMenu(v => !v)}
            className={`p-2 rounded-lg transition-colors ${showAutoArrangeMenu ? 'text-white bg-graphite-800/60' : 'text-text-secondary hover:text-white hover:bg-graphite-800/60'}`}
            title="Auto arrange"
          >
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h7M4 10h7M4 14h7M4 18h7M15 6h5M15 10h5M15 14h5M15 18h5" />
            </svg>
          </button>

          <button
            ref={savedDashboardsAnchorRef}
            onClick={() => setShowSavedDashboards(v => !v)}
            className="text-xs text-text-secondary hover:text-white"
            title="Saved Dashboards"
          >
            Saved Dashboards
          </button>
          <button
            onClick={saveDashboard}
            className="text-xs text-text-secondary hover:text-white"
            title="Save Dashboard"
          >
            Save
          </button>
          <button
            onClick={() => exportDashboard('png')}
            className="text-xs text-text-secondary hover:text-white"
            title="Export as PNG"
          >
            Export PNG
          </button>
          <button
            onClick={() => exportDashboard('pdf')}
            className="text-xs text-text-secondary hover:text-white"
            title="Export as PDF"
          >
            Export PDF
          </button>
          <button
            onClick={() => setShowRightPanel(!showRightPanel)}
            className="text-xs text-text-secondary hover:text-white"
            title="Toggle Properties Panel"
          >
            Properties
          </button>
        </div>
      </div>

      {showSavedDashboards && (
        <div
          ref={savedDashboardsMenuRef}
          className="fixed w-80 rounded-xl border border-graphite-700/60 bg-graphite-950/95 backdrop-blur-md shadow-2xl z-[9999] overflow-hidden"
          onMouseDown={(e) => e.stopPropagation()}
        >
          <div className="px-3 py-2 border-b border-graphite-800/60 flex items-center justify-between">
            <div className="text-xs font-semibold text-text-secondary uppercase tracking-[0.25em]">Saved Dashboards</div>
            <button
              onClick={() => refreshSavedDashboards()}
              className="text-xs text-text-secondary hover:text-white"
              title="Refresh"
            >
              Refresh
            </button>
          </div>

          {savedDashboards.length === 0 ? (
            <div className="px-3 py-3 text-xs text-text-secondary">No saved dashboards yet.</div>
          ) : (
            <div className="max-h-80 overflow-auto">
              {savedDashboards.map((d) => (
                <div key={d.key} className="px-3 py-2 border-b border-graphite-900/60 hover:bg-white/5">
                  <div className="flex items-start justify-between gap-2">
                    <button
                      onClick={() => loadSavedDashboard(d.key)}
                      className="text-left flex-1 min-w-0"
                      title="Load this dashboard"
                    >
                      <div className="text-sm text-white font-medium truncate">{d.name}</div>
                      <div className="text-[11px] text-text-secondary">
                        {d.chartsCount} charts{d.createdAt ? ` • ${new Date(d.createdAt).toLocaleString()}` : ''}
                      </div>
                    </button>
                    <button
                      onClick={() => deleteSavedDashboard(d.key)}
                      className="px-2 py-1 text-xs text-text-secondary hover:text-white hover:bg-graphite-800/60 rounded-md"
                      title="Delete"
                    >
                      Delete
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          <div className="px-3 py-2 border-t border-graphite-800/60 flex items-center justify-end">
            <button
              onClick={() => setShowSavedDashboards(false)}
              className="text-xs text-text-secondary hover:text-white"
            >
              Close
            </button>
          </div>
        </div>
      )}

      {showAutoArrangeMenu && (
        <div
          ref={autoArrangeMenuRef}
          className="fixed w-[220px] rounded-xl border border-graphite-700/60 bg-graphite-950/95 backdrop-blur-md shadow-2xl z-[9999] overflow-hidden"
          onMouseDown={(e) => e.stopPropagation()}
        >
          <div className="px-3 py-2 border-b border-graphite-800/60">
            <div className="text-xs font-semibold text-text-secondary uppercase tracking-[0.25em]">Auto Arrange</div>
          </div>
          <div className="py-1">
            <button
              onClick={() => { autoArrangeCharts(); setShowAutoArrangeMenu(false); }}
              className="w-full text-left px-3 py-2 text-sm text-white hover:bg-white/5"
            >
              Auto
            </button>
            <button
              onClick={() => { autoArrangeCharts(2); setShowAutoArrangeMenu(false); }}
              className="w-full text-left px-3 py-2 text-sm text-white hover:bg-white/5"
            >
              2 columns
            </button>
            <button
              onClick={() => { autoArrangeCharts(3); setShowAutoArrangeMenu(false); }}
              className="w-full text-left px-3 py-2 text-sm text-white hover:bg-white/5"
            >
              3 columns
            </button>
            <button
              onClick={() => { autoArrangeCharts(4); setShowAutoArrangeMenu(false); }}
              className="w-full text-left px-3 py-2 text-sm text-white hover:bg-white/5"
            >
              4 columns
            </button>
          </div>
          <div className="px-3 py-2 border-t border-graphite-800/60 flex items-center justify-end">
            <button
              onClick={() => setShowAutoArrangeMenu(false)}
              className="text-xs text-text-secondary hover:text-white"
            >
              Close
            </button>
          </div>
        </div>
      )}
      <div className="flex-1 flex overflow-hidden relative">
        {/* Left Sidebar - Chart Types & Data */}
        <div className="w-52 bg-graphite-900/80 border-r border-graphite-700/50 flex flex-col z-10">
          <div className="px-2 py-2 border-b border-graphite-700/50 bg-graphite-900/60">
            <div className="bg-graphite-800/60 rounded-full p-1 flex gap-1 w-full">
              {(['charts', 'data'] as const).map((tab) => (
                <button
                  key={tab}
                  onClick={() => setActiveSidebarTab(tab)}
                  className={`flex-1 py-1.5 text-xs font-semibold rounded-full transition-colors ${
                    activeSidebarTab === tab
                      ? 'bg-primary text-white shadow-lg shadow-primary/20'
                      : 'text-text-secondary hover:text-white'
                  }`}
                >
                  {tab === 'charts' ? 'Charts' : 'Data'}
                </button>
              ))}
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-2">
            {activeSidebarTab === 'charts' ? (
              <div className="space-y-2">
                <div className="space-y-1">
                  <div className="flex items-center justify-between">
                    <h3 className="text-[10px] font-semibold text-text-secondary uppercase tracking-[0.25em]">Active Charts</h3>
                    <span className="text-[10px] text-text-muted uppercase tracking-[0.25em]">{charts.length || 0}</span>
                  </div>
                  {charts.length === 0 ? (
                    <div className="rounded-lg border border-dashed border-graphite-600/60 bg-graphite-900/50 px-2 py-3 text-center text-xs text-text-secondary">
                      No charts added yet
                    </div>
                  ) : (
                    charts.map(chart => (
                      <div
                        key={chart.id}
                        onClick={() => setSelectedChart(chart.id)}
                        className={`p-2 rounded-lg cursor-pointer border transition-all ${
                          selectedChart === chart.id
                            ? 'border-primary/70 bg-primary/10'
                            : 'border-graphite-700/50 bg-graphite-900/50 hover:border-graphite-500'
                        }`}
                      >
                        <div className="flex items-center gap-2">
                          <div className="w-6 h-6 rounded-md bg-graphite-800 flex-shrink-0 flex items-center justify-center text-text-secondary">
                            {chart.type === 'bar' && <BarChartIcon className="w-3 h-3" />}
                            {chart.type === 'line' && <LineChartIcon className="w-3 h-3" />}
                            {chart.type === 'area' && <AreaChartIcon className="w-3 h-3" />}
                            {chart.type === 'pie' && <PieChartIcon className="w-3 h-3" />}
                            {chart.type === 'donut' && <DonutChartIcon className="w-3 h-3" />}
                            {chart.type === 'scatter' && <ScatterPlotIcon className="w-3 h-3" />}
                            {chart.type === 'histogram' && <HistogramIcon className="w-3 h-3" />}
                            {chart.type === 'heatmap' && <HeatmapIcon className="w-3 h-3" />}
                            {chart.type === 'boxplot' && <BoxPlotIcon className="w-3 h-3" />}
                          </div>
                          <div className="flex-1 min-w-0">
                            <div className="text-xs font-semibold text-white truncate">{chart.title}</div>
                            <p className="text-[10px] text-text-secondary truncate">
                              {chart.xColumn} × {chart.yColumn}
                            </p>
                          </div>
                        </div>
                      </div>
                    ))
                  )}
                </div>

                <div className="space-y-1">
                  <h3 className="text-[10px] font-semibold text-text-secondary uppercase tracking-[0.25em]">Recommendations</h3>
                  <div className="space-y-0.5">
                    {getChartRecommendations().slice(0, 3).map((rec, idx) => (
                      <button
                        key={idx}
                        onClick={() => addChart(rec.type, rec.title, rec.xColumn, rec.yColumn)}
                        className="w-full flex items-center justify-between gap-1 px-2 py-1 rounded text-left border border-white/10 bg-graphite-900 hover:border-primary/40 hover:bg-graphite-800 transition-colors group text-[10px]"
                      >
                        <span className="font-semibold text-primary whitespace-nowrap">{Math.round(rec.confidence * 100)}%</span>
                        <span className="text-white truncate flex-1">{rec.title}</span>
                        <svg className="w-2 h-2 text-text-secondary flex-shrink-0 opacity-0 group-hover:opacity-100" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
                        </svg>
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            ) : (
              <div className="space-y-2">
                <div className="p-2 bg-graphite-800 rounded border border-graphite-700">
                  <div className="text-[10px] text-text-secondary mb-0.5 uppercase tracking-[0.25em]">Current Dataset</div>
                  <div className="text-xs font-medium text-white truncate">{currentDataset.name}</div>
                  <div className="flex gap-2 mt-1 text-[10px] text-text-secondary">
                    <div>{data.length} rows</div>
                    <div>{columns.length} cols</div>
                  </div>
                </div>
                
                <div className="space-y-0.5">
                  <h3 className="text-[10px] font-semibold text-text-secondary uppercase tracking-[0.25em]">Columns</h3>
                  {columns.map(col => (
                    <div key={col} className="flex items-center justify-between p-1 hover:bg-graphite-800 rounded transition-colors text-[10px]">
                      <div className="flex items-center gap-1 min-w-0 flex-1">
                        <span className={`w-1.5 h-1.5 rounded-full flex-shrink-0 ${
                          getColumnType(col) === 'number' ? 'bg-blue-500' :
                          getColumnType(col) === 'date' ? 'bg-green-500' : 'bg-purple-500'
                        }`} />
                        <span className="text-text-main truncate">{col}</span>
                      </div>
                      <span className="text-[9px] text-text-secondary uppercase ml-1 flex-shrink-0">{getColumnType(col)}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Main Canvas Area */}
        <div className="flex-1 relative overflow-hidden bg-gradient-to-br from-graphite-950 to-graphite-900 border-l border-graphite-800/50">
          <div
            ref={canvasRef}
            className="absolute inset-0 overflow-auto"
          >
            <div 
              className="relative min-w-[1600px] min-h-[1100px]"
              onMouseMove={(e) => {
                // Pass through to existing handler if needed, but we use document listener
              }}
            >
              {charts.map(chart => {
                const isSelected = selectedChart === chart.id;
                const isBeingDragged = draggedChart === chart.id;
                const isBeingResized = resizedChart === chart.id;

                return (
                  <div
                    key={chart.id}
                    className={`absolute bg-graphite-900/95 backdrop-blur-sm border rounded-2xl shadow-2xl cursor-move select-none group flex flex-col transition-all ${
                      isSelected
                        ? 'border-primary ring-2 ring-primary/30 z-20 shadow-primary/20'
                        : 'border-graphite-700/60 hover:border-graphite-600/80 z-10 hover:shadow-xl'
                    }`}
                    ref={(element) => {
                      chartRefs.current[chart.id] = element;
                      if (element) {
                        element.style.left = `${chart.position.x}px`;
                        element.style.top = `${chart.position.y}px`;
                        element.style.width = `${chart.size.width}px`;
                        element.style.height = `${chart.minimized ? 60 : chart.size.height}px`;
                      }
                    }}
                    onMouseDown={(e) => handleMouseDown(e, chart.id, 'drag')}
                  >
                    {/* Chart Header */}
                    <div className={`flex items-center justify-between px-4 py-3 border-b backdrop-blur-sm transition-all duration-300 ${
                      isSelected ? 'border-primary/40 bg-gradient-to-r from-primary/15 to-primary/5 shadow-lg shadow-primary/10' : 'border-graphite-700/40 bg-graphite-900/60'
                    } rounded-t-2xl`}>
                      <div className="flex items-center gap-3 min-w-0 flex-1">
                        <div className={`w-3 h-3 rounded-full flex-shrink-0 transition-all ${
                          isSelected ? 'bg-primary shadow-lg shadow-primary/50 scale-125' : 'bg-graphite-600'
                        }`} />
                        <div className="min-w-0">
                          <h4 className="text-sm font-bold bg-gradient-to-r from-blue-300 to-cyan-300 bg-clip-text text-transparent truncate">{chart.title}</h4>
                          {chart.insight && (
                            <p className="text-[11px] text-text-secondary truncate">{chart.insight}</p>
                          )}
                        </div>
                        <span className="text-xs text-text-secondary ml-auto whitespace-nowrap">
                          {chart.xColumn} × {chart.yColumn}
                        </span>
                      </div>
                      <div className="flex items-center gap-0.5 ml-3 flex-shrink-0">
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            setCharts(prev => prev.map(c => c.id === chart.id ? { ...c, minimized: !c.minimized } : c));
                          }}
                          className="p-1.5 text-text-secondary hover:text-cyan-400 hover:bg-cyan-500/10 rounded-lg opacity-60 group-hover:opacity-100 transition-all hover:scale-110"
                          title={chart.minimized ? "Maximize chart" : "Minimize chart"}
                        >
                          <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            {chart.minimized ? (
                              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 8V4m0 0h4M4 4l5 5m11-1V4m0 0h-4m4 0l-5 5M4 16v4m0 0h4m-4 0l5-5m11 5l-5-5m5 5v-4m0 4h-4" />
                            ) : (
                              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M20 12H4" />
                            )}
                          </svg>
                        </button>
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            removeChart(chart.id);
                          }}
                          className="p-1.5 text-text-secondary hover:text-red-400 hover:bg-red-500/10 rounded-lg opacity-60 group-hover:opacity-100 transition-all hover:scale-110"
                          title="Remove chart"
                        >
                          <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                          </svg>
                        </button>
                      </div>
                    </div>

                    {/* Chart Content */}
                    {!chart.minimized && (
                      <div className="flex-1 w-full h-full overflow-hidden relative bg-gradient-to-br from-graphite-900/80 via-graphite-950/60 to-graphite-950/80 backdrop-blur-sm transition-all duration-300">
                        {renderChart(chart)}

                        {/* Resize Handle */}
                        <div
                          className={`absolute bottom-3 right-3 w-6 h-6 cursor-se-resize opacity-0 group-hover:opacity-100 rounded-lg transition-all ${
                            isSelected ? 'bg-primary/40 hover:bg-primary/60 shadow-lg shadow-primary/20' : 'bg-graphite-700/40 hover:bg-graphite-600/60'
                          } flex items-center justify-center`}
                          onMouseDown={(e) => {
                            e.stopPropagation();
                            handleMouseDown(e, chart.id, 'resize');
                          }}
                          title="Resize chart (drag)"
                        >
                          <svg className="w-3.5 h-3.5 text-white/60" viewBox="0 0 24 24" fill="currentColor">
                            <path d="M22 22H20V20H22V22ZM22 18H20V16H22V18ZM18 22H16V20H18V22ZM22 14H20V12H22V14ZM14 22H12V20H14V22ZM18 18H16V16H18V18Z" />
                          </svg>
                        </div>

                        {/* Selection Indicator */}
                        {isSelected && (
                          <div className="absolute inset-0 pointer-events-none rounded-xl border-2 border-primary/40 shadow-lg shadow-primary/20" />
                        )}
                      </div>
                    )}

                    {/* Minimized State Indicator */}
                    {chart.minimized && (
                      <div className="flex-1 flex items-center justify-center p-4">
                        <div className="text-center">
                          <svg className="w-6 h-6 text-text-secondary mx-auto mb-2" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" />
                          </svg>
                          <p className="text-xs text-text-secondary">Chart minimized</p>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}

              {/* Empty State */}
              {charts.length === 0 && (
                <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                  <div className="text-center max-w-lg p-12 rounded-3xl bg-gradient-to-br from-graphite-900/60 to-graphite-950/80 backdrop-blur-xl border border-graphite-700/60">
                    <div className="w-24 h-24 bg-gradient-to-br from-primary/20 to-primary/10 rounded-full flex items-center justify-center mx-auto mb-8 shadow-lg shadow-primary/10">
                      <svg className="w-12 h-12 text-primary" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" />
                      </svg>
                    </div>
                    <h3 className="text-2xl font-semibold text-white mb-3">Welcome to Visualization Studio</h3>
                    <p className="text-text-secondary mb-2">Create stunning, interactive visualizations of your data.</p>
                    <p className="text-sm text-text-muted mb-8">Tip: Load the full dataset above for comprehensive visualizations across all records.</p>
                    <button
                      onClick={() => setShowChartPanel(true)}
                      className="px-8 py-3 bg-gradient-to-r from-primary to-primary/80 text-white rounded-xl font-semibold shadow-lg shadow-primary/20 hover:shadow-primary/30 transition-all hover:-translate-y-0.5 pointer-events-auto"
                    >
                      Create First Chart
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Right Sidebar - Properties */}
        {showRightPanel && selectedChart && (
          <div className="w-52 bg-graphite-900/80 border-l border-graphite-700/50 flex flex-col z-10">
            <div className="p-2 border-b border-graphite-700/50">
              <h3 className="text-sm font-semibold text-white">Properties</h3>
            </div>
            <div className="flex-1 overflow-y-auto p-2 space-y-3">
              {/* Chart Info */}
              <div className="space-y-1">
                <label className="block text-[10px] font-medium text-text-secondary uppercase">Title</label>
                <input
                  type="text"
                  value={charts.find(c => c.id === selectedChart)?.title || ''}
                  onChange={(e) => {
                    setCharts(prev => prev.map(c => c.id === selectedChart ? { ...c, title: e.target.value } : c));
                  }}
                  className="w-full bg-white/5 border border-white/10 rounded px-2 py-1 text-white text-xs focus:ring-1 focus:ring-primary/60 focus:border-primary/60"
                  placeholder="Chart title"
                  aria-label="Chart title"
                />
              </div>

              {/* Appearance */}
              <div className="space-y-1">
                <label className="block text-[10px] font-medium text-text-secondary uppercase">Appearance</label>
                <div className="space-y-1">
                  <label className="flex items-center justify-between text-xs text-text-secondary">
                    <span>Legend</span>
                    <input
                      type="checkbox"
                      checked={charts.find(c => c.id === selectedChart)?.config.showLegend || false}
                      onChange={(e) => {
                        setCharts(prev => prev.map(c => c.id === selectedChart ? { ...c, config: { ...c.config, showLegend: e.target.checked } } : c));
                      }}
                      className="rounded border-gray-600 bg-gray-700 text-primary focus:ring-primary/60"
                    />
                  </label>
                  <label className="flex items-center justify-between text-xs text-text-secondary">
                    <span>Grid</span>
                    <input
                      type="checkbox"
                      checked={charts.find(c => c.id === selectedChart)?.config.showGrid || false}
                      onChange={(e) => {
                        setCharts(prev => prev.map(c => c.id === selectedChart ? { ...c, config: { ...c.config, showGrid: e.target.checked } } : c));
                      }}
                      className="rounded border-gray-600 bg-gray-700 text-primary focus:ring-primary/60"
                    />
                  </label>
                </div>
              </div>

              {/* Data Config */}
              <div className="space-y-1">
                <label className="block text-[10px] font-medium text-text-secondary uppercase">Data Config</label>
                <div className="p-2 bg-white/5 rounded text-[10px] space-y-0.5">
                  <div className="flex justify-between">
                    <span className="text-text-secondary">X-Axis</span>
                    <span className="text-white font-medium truncate">{charts.find(c => c.id === selectedChart)?.xColumn}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-text-secondary">Y-Axis</span>
                    <span className="text-white font-medium truncate">{charts.find(c => c.id === selectedChart)?.yColumn}</span>
                  </div>
                </div>
              </div>

              {/* Actions */}
              <div className="pt-2 border-t border-graphite-700/50">
                <button
                  onClick={() => selectedChart && removeChart(selectedChart)}
                  className="w-full py-1.5 px-2 bg-red-500/10 hover:bg-red-500/20 text-red-400 rounded text-xs font-medium transition-colors"
                >
                  Delete
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Chart Selection Panel (Modal) */}
      {showChartPanel && (
        <div className="fixed inset-0 bg-black/80 backdrop-blur-sm flex items-center justify-center z-50">
          <div className="bg-[#1E1E1E] border border-white/10 rounded-xl p-6 w-[800px] max-h-[85vh] overflow-y-auto shadow-2xl">
            <div className="flex items-center justify-between mb-6">
              <h2 className="text-xl font-semibold text-white">Add New Chart</h2>
              <button
                onClick={() => setShowChartPanel(false)}
                className="text-gray-400 hover:text-white transition-colors"
                aria-label="Close chart panel"
              >
                <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>

            {/* Custom Chart Builder */}
            <div className="mb-8 p-5 bg-graphite-900/40 rounded-xl border border-graphite-700/50">
              <h3 className="text-sm font-semibold text-white mb-5 uppercase tracking-[0.2em]">Create Chart</h3>
              
              <div className="space-y-5">
                {/* Chart Type Selection */}
                <div className="space-y-3">
                  <label className="block text-xs font-medium text-gray-300 uppercase tracking-[0.15em]">Chart Type</label>
                  <div className="space-y-3">
                    {builderChartGroups.map(group => (
                      <div key={group.category} className="space-y-2">
                        <div className="text-xs text-gray-400 uppercase tracking-[0.2em] font-medium">{chartCategoryMeta[group.category].name}</div>
                        <div className="flex flex-wrap gap-2">
                          {group.charts.map(chart => {
                            const isActive = customChart.type === chart.type;
                            return (
                              <button
                                key={`${group.category}-${chart.name}`}
                                title={chart.description}
                                onClick={() => setCustomChart(prev => ({
                                  ...prev,
                                  type: chart.type,
                                  // Reset incompatible builder modes when switching types
                                  multiSeries: (chart.type === 'line' || chart.type === 'area' || chart.type === 'bar') ? prev.multiSeries : false,
                                  yColumns: (chart.type === 'line' || chart.type === 'area' || chart.type === 'bar') ? prev.yColumns : [],
                                  dualAxis: chart.type === 'line' ? prev.dualAxis : false,
                                  rightYColumn: chart.type === 'line' ? prev.rightYColumn : '',
                                  stacked: chart.type === 'area' ? true : (chart.type === 'bar' ? false : prev.stacked),
                                  forecastEnabled: (chart.type === 'line' || chart.type === 'area') ? prev.forecastEnabled : false,
                                  zColumn: chart.builder?.requiresZAxis
                                    ? (prev.zColumn || numericColumns[1] || numericColumns[0] || '')
                                    : ''
                                }))}
                                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded border text-xs transition-colors whitespace-nowrap ${
                                  isActive
                                    ? 'border-blue-500/60 bg-blue-500/10 text-white'
                                    : 'border-graphite-700/50 bg-graphite-800/20 text-gray-300 hover:border-graphite-600/60'
                                }`}
                              >
                                <div className={`w-4 h-4 rounded flex items-center justify-center flex-shrink-0 ${
                                  isActive ? 'bg-blue-500/30 text-blue-300 text-xs' : 'bg-graphite-700/40 text-gray-400 text-xs'
                                }`}>
                                  {chart.icon}
                                </div>
                                <span className="font-medium">{chart.name}</span>
                                {chart.recommended && (
                                  <span className="text-[8px] text-blue-300 font-semibold">Rec</span>
                                )}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Configuration */}
                <div className="space-y-3 border-t border-graphite-700/30 pt-4">
                  <div>
                    <label className="block text-xs font-medium text-gray-300 mb-2 uppercase tracking-[0.15em]">Title</label>
                    <input
                      type="text"
                      value={customChart.title}
                      onChange={(e) => setCustomChart(prev => ({ ...prev, title: e.target.value }))}
                      className="w-full bg-graphite-800/40 border border-graphite-700/50 rounded px-3 py-2 text-sm text-white placeholder-gray-500 focus:ring-1 focus:ring-blue-500/60 focus:border-blue-500/60"
                      placeholder="Chart title"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-gray-300 mb-2 uppercase tracking-[0.15em]">
						{customChart.type === 'kpi' ? 'Column' : 'X-Axis'}
					</label>
                    <select
                      value={customChart.xColumn}
                      onChange={(e) => setCustomChart(prev => ({ ...prev, xColumn: e.target.value }))}
                      className="w-full bg-graphite-800/40 border border-graphite-700/50 rounded px-3 py-2 text-sm text-white focus:ring-1 focus:ring-blue-500/60 focus:border-blue-500/60"
                      aria-label="Select X-axis column"
                    >
                      <option value="">Select column</option>
						{customChart.type === 'kpi' ? (
							numericColumns.map(col => (
								<option key={col} value={col}>{col}</option>
							))
						) : (
							<>
								<option value="index">Index</option>
								{columns.map(col => (
									<option key={col} value={col}>{col}</option>
								))}
							</>
						)}
                    </select>
                  </div>
				  {customChart.type !== 'kpi' && (
				  <div>
                    <label className="block text-xs font-medium text-gray-300 mb-2 uppercase tracking-[0.15em]">Y-Axis</label>
					{customChart.type === 'line' && numericColumns.length > 1 && (
						<label className="mt-2 flex items-center justify-between text-xs text-gray-300">
							<span className="uppercase tracking-[0.15em]">Dual-axis</span>
							<input
								type="checkbox"
								checked={customChart.dualAxis}
								onChange={(e) => {
									const enabled = e.target.checked;
									setCustomChart((prev) => {
										const left = prev.yColumn && prev.yColumn !== 'count' ? prev.yColumn : (numericColumns[0] || '');
										const right = prev.rightYColumn && prev.rightYColumn !== left
											? prev.rightYColumn
											: (numericColumns.find((c) => c !== left) || '');
										return {
											...prev,
											dualAxis: enabled,
											yColumn: left,
											rightYColumn: right,
											multiSeries: enabled ? false : prev.multiSeries,
											yColumns: enabled ? [] : prev.yColumns,
											forecastEnabled: enabled ? false : prev.forecastEnabled,
										};
									});
								}}
								className="rounded border-graphite-700 bg-graphite-800/40 text-blue-500 focus:ring-blue-500/60"
							/>
						</label>
					)}

					{(customChart.type === 'line' || customChart.type === 'area' || customChart.type === 'bar') && numericColumns.length > 1 && !customChart.dualAxis && (
                      <label className="mt-2 flex items-center justify-between text-xs text-gray-300">
                        <span className="uppercase tracking-[0.15em]">Multi-series</span>
                        <input
                          type="checkbox"
                          checked={customChart.multiSeries}
                          onChange={(e) => {
                            const enabled = e.target.checked;
                            setCustomChart((prev) => {
                              const first = (prev.yColumn && numericColumns.includes(prev.yColumn))
                                ? prev.yColumn
                                : (numericColumns[0] || '');
                              const second = numericColumns.find((c) => c !== first) || '';
                              const nextY = enabled
                                ? (prev.yColumns && prev.yColumns.length > 0
                                    ? prev.yColumns
                                    : [first, second].filter(Boolean) as string[])
                                : [];
                              return {
                                ...prev,
                                multiSeries: enabled,
                                yColumns: nextY,
                                yColumn: enabled ? first : prev.yColumn,
                                // Forecast UI is single-series only
                                forecastEnabled: enabled ? false : prev.forecastEnabled,
                              };
                            });
                          }}
                          className="rounded border-graphite-700 bg-graphite-800/40 text-blue-500 focus:ring-blue-500/60"
                        />
                      </label>
                    )}

					{customChart.multiSeries && (customChart.type === 'bar' || customChart.type === 'area') && (
						<label className="mt-2 flex items-center justify-between text-xs text-gray-300">
							<span className="uppercase tracking-[0.15em]">Stacked</span>
							<input
								type="checkbox"
								checked={customChart.stacked}
								onChange={(e) => setCustomChart((prev) => ({ ...prev, stacked: e.target.checked }))}
								className="rounded border-graphite-700 bg-graphite-800/40 text-blue-500 focus:ring-blue-500/60"
							/>
						</label>
					)}

					{customChart.type === 'line' && customChart.dualAxis ? (
						<div className="mt-3 grid grid-cols-2 gap-3">
							<div>
								<div className="text-[11px] text-gray-400 mb-2">Left Y</div>
								<select
									value={customChart.yColumn}
									onChange={(e) => setCustomChart((prev) => ({ ...prev, yColumn: e.target.value }))}
									className="w-full bg-graphite-800/40 border border-graphite-700/50 rounded px-3 py-2 text-sm text-white focus:ring-1 focus:ring-blue-500/60 focus:border-blue-500/60"
									aria-label="Select left Y-axis column"
								>
									<option value="">Select column</option>
									{numericColumns.map(col => (
										<option key={col} value={col}>{col}</option>
									))}
								</select>
							</div>
							<div>
								<div className="text-[11px] text-gray-400 mb-2">Right Y</div>
								<select
									value={customChart.rightYColumn}
									onChange={(e) => setCustomChart((prev) => ({ ...prev, rightYColumn: e.target.value }))}
									className="w-full bg-graphite-800/40 border border-graphite-700/50 rounded px-3 py-2 text-sm text-white focus:ring-1 focus:ring-blue-500/60 focus:border-blue-500/60"
									aria-label="Select right Y-axis column"
								>
									<option value="">Select column</option>
									{numericColumns.map(col => (
										<option key={col} value={col}>{col}</option>
									))}
								</select>
							</div>
						</div>
					) : ((customChart.type === 'line' || customChart.type === 'area' || customChart.type === 'bar') && customChart.multiSeries ? (
                      <div className="mt-3 max-h-40 overflow-y-auto rounded border border-graphite-700/50 bg-graphite-800/20 p-2">
							<div className="text-[11px] text-gray-400 mb-2">
								Select Y columns ({customChart.type === 'bar' ? 'bars' : customChart.type === 'area' ? 'areas' : 'lines'})
							</div>
                        <div className="space-y-2">
                          {numericColumns.map((col) => {
                            const checked = (customChart.yColumns || []).includes(col);
                            return (
                              <label key={col} className="flex items-center justify-between gap-3 text-sm text-gray-200">
                                <span className="truncate">{col}</span>
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={(e) => {
                                    const nextChecked = e.target.checked;
                                    setCustomChart((prev) => {
                                      const current = new Set((prev.yColumns || []).filter(Boolean));
                                      if (nextChecked) current.add(col);
                                      else current.delete(col);
                                      return { ...prev, yColumns: Array.from(current) };
                                    });
                                  }}
                                  className="rounded border-graphite-700 bg-graphite-800/40 text-blue-500 focus:ring-blue-500/60"
                                />
                              </label>
                            );
                          })}
                        </div>
                      </div>
					) : (
                      <select
                        value={customChart.yColumn}
                        onChange={(e) => setCustomChart(prev => ({ ...prev, yColumn: e.target.value }))}
                        className="w-full bg-graphite-800/40 border border-graphite-700/50 rounded px-3 py-2 text-sm text-white focus:ring-1 focus:ring-blue-500/60 focus:border-blue-500/60"
                        aria-label="Select Y-axis column"
                      >
                        <option value="">Select column</option>
                        <option value="count">Count</option>
                        {columns.map(col => (
                          <option key={col} value={col}>{col}</option>
                        ))}
                      </select>
					))}
                  </div>
				  )}
                  {selectedChartMeta?.builder?.requiresZAxis && (
                    <div>
                      <label className="block text-xs font-medium text-gray-300 mb-2 uppercase tracking-[0.15em]">Bubble Size</label>
                      <select
                        value={customChart.zColumn}
                        onChange={(e) => setCustomChart(prev => ({ ...prev, zColumn: e.target.value }))}
                        className="w-full bg-graphite-800/40 border border-graphite-700/50 rounded px-3 py-2 text-sm text-white focus:ring-1 focus:ring-blue-500/60 focus:border-blue-500/60"
                        aria-label="Select bubble size column"
                      >
                        <option value="">Select column</option>
                        {numericColumns.map(col => (
                          <option key={col} value={col}>{col}</option>
                        ))}
                      </select>
                    </div>
                  )}
                </div>
              </div>
              
              <button
                onClick={handleCustomChartSubmit}
                className="mt-4 w-full bg-blue-600 hover:bg-blue-700 text-white px-4 py-2.5 rounded-lg text-sm font-medium transition-colors"
              >
                Create Chart
              </button>
            </div>

            {/* Recommended Charts */}
            <div className="space-y-2">
              <h3 className="text-sm font-semibold text-white uppercase tracking-[0.25em]">AI Recommendations</h3>
              <div className="space-y-1">
                {getChartRecommendations().map((rec, idx) => (
                  <button
                    key={idx}
                    onClick={() => addChart(rec.type, rec.title, rec.xColumn, rec.yColumn)}
                    className="w-full flex items-center justify-between gap-2 px-3 py-2 text-left bg-white/5 hover:bg-primary/10 border border-white/10 hover:border-primary/40 rounded-lg transition-all group"
                  >
                    <div className="flex items-center gap-2 min-w-0 flex-1">
                      <span className="text-[10px] font-semibold text-primary uppercase whitespace-nowrap">{Math.round(rec.confidence * 100)}%</span>
                      <span className="text-xs text-white truncate">{rec.title}</span>
                      <span className="text-[10px] text-text-muted ml-auto">{rec.xColumn}</span>
                    </div>
                    <svg className="w-3 h-3 text-text-secondary flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
                    </svg>
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};