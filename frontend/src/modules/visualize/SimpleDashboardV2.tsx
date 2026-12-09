import React, { useState, useCallback, useRef } from 'react';
import toast from 'react-hot-toast';
import { LayoutGrid, Rows, Wand2, RefreshCcw, ImageDown, FileDown } from 'lucide-react';
import { ChartContainer } from './ChartContainer';
import { ChartTypeSelector } from './ChartTypeSelector';
import type { ChartTypeId } from '../shared/constants/chartCatalog';
import { 
  BarChartIcon, 
  LineChartIcon, 
  PieChartIcon, 
  ScatterPlotIcon,
  AreaChartIcon,
  HistogramIcon,
  BoxPlotIcon,
  HeatmapIcon,
  DonutChartIcon,
  NoDataIcon
} from '../shared/icons/ChartIcons';

export interface ChartConfig {
  id: string;
  type: 'bar' | 'line' | 'pie' | 'donut' | 'scatter' | 'histogram' | 'heatmap' | 'boxplot' | 'area' | 'bubble' | 'radar' | 'treemap' | 'kpi';
  title: string;
  subtitle?: string;
  data: any[];
  config: {
    xAxis?: string;
    yAxis?: string;
    groupBy?: string;
    colorScheme?: string;
    showLegend?: boolean;
    autoSize?: boolean;
    manualWidth?: 'compact' | 'medium' | 'wide';
    manualHeight?: 'short' | 'standard' | 'tall';
    [key: string]: any;
  };
  position: {
    x: number;
    y: number;
    w: number;
    h: number;
  };
  status: 'loading' | 'ready' | 'error' | 'no_data';
  message?: string;
}

const chartSpanHints: Partial<Record<ChartConfig['type'], { col?: string; row?: string }>> = {
  line: { col: 'col-span-2' },
  area: { col: 'col-span-2' },
  heatmap: { col: 'col-span-2', row: 'row-span-2' },
  scatter: { col: 'col-span-1' },
  histogram: { row: 'row-span-1' },
  treemap: { col: 'col-span-2', row: 'row-span-2' },
  bubble: { col: 'col-span-2' },
  bar: { col: 'col-span-1' },
  donut: { col: 'col-span-1' },
  pie: { col: 'col-span-1' },
  boxplot: { col: 'col-span-1', row: 'row-span-1' },
  radar: { col: 'col-span-1' }
};

interface SimpleDashboardV2Props {
  datasetId: string;
  datasetName?: string;
  charts: ChartConfig[];
  onChartUpdate: (chartId: string, config: Partial<ChartConfig>) => void;
  onChartAdd: (type: ChartConfig['type']) => void;
  onChartRemove: (chartId: string) => void;
  onLayoutChange: (layout: any[]) => void;
  onFiltersChange: (filters: Record<string, any>) => void;
  className?: string;
}

const getChartIcon = (type: ChartConfig['type'], className?: string) => {
  const iconProps = { className: className || "w-5 h-5" };
  
  switch (type) {
    case 'kpi': return <BarChartIcon {...iconProps} />;
    case 'bar': return <BarChartIcon {...iconProps} />;
    case 'line': return <LineChartIcon {...iconProps} />;
    case 'pie': return <PieChartIcon {...iconProps} />;
    case 'donut': return <DonutChartIcon {...iconProps} />;
    case 'scatter': return <ScatterPlotIcon {...iconProps} />;
    case 'area': return <AreaChartIcon {...iconProps} />;
    case 'histogram': return <HistogramIcon {...iconProps} />;
    case 'boxplot': return <BoxPlotIcon {...iconProps} />;
    case 'heatmap': return <HeatmapIcon {...iconProps} />;
    case 'bubble': return <ScatterPlotIcon {...iconProps} />;
    case 'radar': return <LineChartIcon {...iconProps} />;
    case 'treemap': return <HeatmapIcon {...iconProps} />;
    default: return <BarChartIcon {...iconProps} />;
  }
};

export const SimpleDashboardV2: React.FC<SimpleDashboardV2Props> = ({
  datasetId,
  datasetName = '',
  charts,
  onChartUpdate,
  onChartAdd,
  onChartRemove,
  onLayoutChange,
  onFiltersChange,
  className = ''
}) => {
  const dashboardRef = useRef<HTMLDivElement>(null);
  const [selectedChart, setSelectedChart] = useState<string | null>(null);
  const [showChartSelector, setShowChartSelector] = useState(false);
  const [globalFilters, setGlobalFilters] = useState<Record<string, any>>({});
  const [isEditMode, setIsEditMode] = useState(false);
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  const datasetLabel = datasetName || datasetId || 'No dataset selected';
  const filenameBase = (datasetLabel || 'clarivo_dashboard').replace(/[^a-z0-9_-]+/gi, '_');

  const readyCharts = charts.filter(chart => chart.status === 'ready').length;
  const chartDiversity = new Set(charts.map(chart => chart.type)).size;
  const featuredCharts = charts.slice(0, 2);

  const highlightMetrics = [
    { label: 'Active Charts', value: charts.length.toString(), hint: 'Visuals in this dashboard' },
    { label: 'Ready To Present', value: readyCharts.toString(), hint: 'Charts with live data' },
    { label: 'Chart Families', value: chartDiversity.toString(), hint: 'Type diversity' }
  ];

  const viewOptions: Array<{ key: 'grid' | 'list'; label: string; icon: React.ReactNode }> = [
    { key: 'grid', label: 'Grid', icon: <LayoutGrid className="w-3.5 h-3.5" /> },
    { key: 'list', label: 'List', icon: <Rows className="w-3.5 h-3.5" /> }
  ];

  const getChartSpanClasses = (chart: ChartConfig, index: number) => {
    const spans: string[] = [];
    const hints = chartSpanHints[chart.type];
    const allowAutoSize = chart.config?.autoSize !== false;

    if (!allowAutoSize) {
      const widthPreset = chart.config?.manualWidth || 'compact';
      if (widthPreset === 'medium') {
        spans.push('col-span-1 md:col-span-2');
      } else if (widthPreset === 'wide') {
        spans.push('col-span-1 md:col-span-2 lg:col-span-3 xl:col-span-4');
      } else {
        spans.push('col-span-1');
      }

      const heightPreset = chart.config?.manualHeight || 'standard';
      if (heightPreset === 'tall') {
        spans.push('row-span-2');
      }
    } else {
      // Default to single column on mobile, responsive on larger screens
      spans.push('col-span-1');

      // Apply type-specific hints for larger screens
      if (hints?.col) {
        if (hints.col.includes('col-span-2')) {
          spans.push('md:col-span-2');
        } else if (hints.col.includes('col-span-3')) {
          spans.push('lg:col-span-3');
        }
      }

      if (hints?.row && hints.row.includes('row-span-2')) {
        spans.push('row-span-2');
      }

      // Data-driven sizing for larger screens only
      const dataPoints = chart.data?.length || 0;
      if (dataPoints > 250) {
        spans.push('lg:col-span-2 xl:col-span-3');
      } else if (dataPoints > 120) {
        spans.push('md:col-span-2');
      }

      // Position-based sizing (from drag-drop or manual config)
      if ((chart.position?.w || 0) >= 8) spans.push('md:col-span-2');
      if ((chart.position?.h || 0) >= 5) spans.push('row-span-2');

      // Alternating pattern for visual variety
      if (spans.length === 1 && index % 4 === 0 && charts.length > 2) {
        spans.push('md:col-span-2');
      }
    }

    return Array.from(new Set(spans)).join(' ');
  };

  // Handle chart interactions
  const handleChartInteraction = useCallback((chartId: string, interaction: {
    type: 'click' | 'hover' | 'select';
    data: any;
    column?: string;
    value?: any;
  }) => {
    console.log('Chart interaction:', chartId, interaction);
  }, []);

  // Add new chart
  const handleAddChart = useCallback((type: ChartTypeId) => {
    onChartAdd(type);
    setShowChartSelector(false);
  }, [onChartAdd]);

  // Remove chart with confirmation
  const handleRemoveChart = useCallback((chartId: string) => {
    if (window.confirm('Are you sure you want to remove this chart?')) {
      onChartRemove(chartId);
      if (selectedChart === chartId) {
        setSelectedChart(null);
      }
    }
  }, [onChartRemove, selectedChart]);

  // Toggle edit mode
  const toggleEditMode = useCallback(() => {
    setIsEditMode(!isEditMode);
    setSelectedChart(null);
  }, [isEditMode]);

  const handleAutoLayout = useCallback(() => {
    if (charts.length === 0) return;

    const columns = 3;
    const columnWidth = 420;
    const rowHeight = 420;

    const layout = charts.map((chart, index) => {
      const col = index % columns;
      const row = Math.floor(index / columns);
      const position = {
        x: col * columnWidth,
        y: row * rowHeight,
        w: chart.position?.w || 6,
        h: chart.position?.h || 4
      };

      onChartUpdate(chart.id, { position });
      return { id: chart.id, ...position };
    });

    onLayoutChange(layout);
    toast.success('Smart layout applied');
  }, [charts, onChartUpdate, onLayoutChange]);

  const handleExport = useCallback(async (format: 'png' | 'pdf') => {
    if (!dashboardRef.current) {
      toast.error('Dashboard is not ready for export');
      return;
    }

    try {
      const html2canvas = (await import('html2canvas')).default;

      // Find the scrollable content area
      const contentArea = dashboardRef.current.querySelector('.overflow-auto') as HTMLElement;
      if (!contentArea) {
        toast.error('Could not find dashboard content');
        return;
      }

      // Temporarily adjust styles for better capture
      const originalOverflow = contentArea.style.overflow;
      const originalMaxHeight = contentArea.style.maxHeight;
      contentArea.style.overflow = 'visible';
      contentArea.style.maxHeight = 'none';

      const canvas = await html2canvas(contentArea, {
        backgroundColor: '#111827',
        scale: 1.5,
        useCORS: true,
        allowTaint: true,
        scrollX: 0,
        scrollY: 0,
        width: contentArea.scrollWidth,
        height: contentArea.scrollHeight
      });

      // Restore original styles
      contentArea.style.overflow = originalOverflow;
      contentArea.style.maxHeight = originalMaxHeight;

      if (format === 'png') {
        const link = document.createElement('a');
        link.download = `${filenameBase}_dashboard.png`;
        link.href = canvas.toDataURL('image/png');
        link.click();
        toast.success('Dashboard exported as PNG');
      } else {
        const { jsPDF } = await import('jspdf');
        const imgData = canvas.toDataURL('image/png');
        const pdf = new jsPDF({
          orientation: canvas.width > canvas.height ? 'landscape' : 'portrait',
          unit: 'px',
          format: [canvas.width, canvas.height]
        });

        pdf.addImage(imgData, 'PNG', 0, 0, canvas.width, canvas.height);
        pdf.save(`${filenameBase}_dashboard.pdf`);
        toast.success('Dashboard exported as PDF');
      }
    } catch (error) {
      console.error('Export failed:', error);
      toast.error('Export failed. Please try again.');
    }
  }, [filenameBase]);

  // Empty state
  if (charts.length === 0) {
    return (
      <div className={`flex flex-col items-center justify-center h-full bg-[#121212] ${className}`}>
        <div className="text-center p-12 max-w-md">
          <div className="w-20 h-20 bg-white/5 border border-white/10 rounded-2xl flex items-center justify-center mx-auto mb-6">
            <NoDataIcon className="w-10 h-10 text-white" />
          </div>
          <h3 className="text-xl font-semibold text-white mb-3">Create Your First Visualization</h3>
          <p className="text-gray-400 mb-6 leading-relaxed">
            Transform your data into beautiful, interactive charts. Choose from multiple chart types 
            and customize them to tell your data story.
          </p>
          <button
            onClick={() => setShowChartSelector(true)}
            className="px-6 py-3 bg-white hover:bg-gray-200 text-black rounded-lg font-medium transition-all duration-200 transform hover:scale-105 shadow-sm flex items-center gap-2 mx-auto"
          >
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
            </svg>
            Add Your First Chart
          </button>
        </div>

        {showChartSelector && (
          <ChartTypeSelector
            onSelect={handleAddChart}
            onClose={() => setShowChartSelector(false)}
          />
        )}
      </div>
    );
  }

  return (
    <div ref={dashboardRef} className={`flex flex-col h-full bg-[#121212] ${className}`}>
      {/* Executive Toolbar */}
      <div className="border-b border-white/10 bg-gradient-to-r from-[#131313] via-[#0f0f0f] to-[#131313] px-4 py-3 shadow-[0_8px_30px_rgba(0,0,0,0.4)]">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 text-[11px] text-gray-300">
            <span className="uppercase tracking-[0.35em] text-gray-500">Dataset</span>
            <span className="px-2 py-0.5 rounded-full bg-white/5 border border-white/10 text-white truncate max-w-[220px]" title={datasetLabel}>
              {datasetLabel}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="bg-black/30 border border-white/10 rounded-full p-0.5 flex items-center gap-1">
              {viewOptions.map((option) => (
                <button
                  key={option.key}
                  onClick={() => setViewMode(option.key)}
                  className={`flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold rounded-full transition-all ${
                    viewMode === option.key
                      ? 'bg-white text-black shadow shadow-black/20'
                      : 'text-gray-400 hover:text-white'
                  }`}
                >
                  {option.icon}
                  {option.label}
                </button>
              ))}
            </div>

            <button
              onClick={handleAutoLayout}
              className="flex items-center gap-1.5 px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.2em] text-white bg-white/5 border border-white/15 rounded-lg hover:bg-white/10 transition-all"
            >
              <RefreshCcw className="w-3.5 h-3.5" />
              Smart Layout
            </button>

            <div className="flex items-center gap-1">
              <button
                onClick={() => handleExport('png')}
                className="flex items-center gap-1.5 px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.2em] text-white bg-white/5 border border-white/15 rounded-lg hover:bg-white/10 transition-all"
              >
                <ImageDown className="w-3.5 h-3.5" />
                PNG
              </button>
              <button
                onClick={() => handleExport('pdf')}
                className="flex items-center gap-1.5 px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.2em] text-white bg-white/5 border border-white/15 rounded-lg hover:bg-white/10 transition-all"
              >
                <FileDown className="w-3.5 h-3.5" />
                PDF
              </button>
            </div>

            <button
              onClick={toggleEditMode}
              className={`flex items-center gap-1.5 px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.2em] rounded-lg transition-all ${
                isEditMode ? 'bg-white text-black shadow shadow-white/10' : 'text-white border border-white/15 hover:bg-white/10'
              }`}
            >
              {isEditMode ? (
                <>
                  <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                  </svg>
                  Done
                </>
              ) : (
                <>
                  <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
                  </svg>
                  Edit
                </>
              )}
            </button>

            <button
              onClick={() => setShowChartSelector(true)}
              className="flex items-center gap-1.5 px-3.5 py-1.5 text-sm font-semibold text-black bg-white rounded-full shadow shadow-black/30 hover:-translate-y-0.5 transition-all"
            >
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
              </svg>
              Add Chart
            </button>
          </div>
        </div>

      </div>

      {/* Main Content Area */}
      <div className="flex-1 overflow-hidden">
        <div className="h-full overflow-auto p-4">
          {/* Grid Layout - improved responsive grid */}
          {viewMode === 'grid' && (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4 p-2 auto-rows-fr min-h-full">
              {charts.map((chart, idx) => (
                <div
                  key={chart.id}
                  className={`transition-all duration-200 hover:scale-[1.005] ${getChartSpanClasses(chart, idx)}`}
                >
                  <ChartContainer
                    chart={chart}
                    isSelected={selectedChart === chart.id}
                    isEditMode={isEditMode}
                    globalFilters={globalFilters}
                    accentIndex={idx}
                    onSelect={() => setSelectedChart(chart.id)}
                    onUpdate={(updates) => onChartUpdate(chart.id, updates)}
                    onRemove={() => handleRemoveChart(chart.id)}
                    onInteraction={(interaction) => handleChartInteraction(chart.id, interaction)}
                  />
                </div>
              ))}
            </div>
          )}

          {/* List Layout - full width, comfortable height */}
          {viewMode === 'list' && (
            <div className="space-y-4">
              {charts.map((chart, idx) => (
                <div key={chart.id} className="transition-all duration-200">
                  <div className="h-[460px]">
                    <ChartContainer
                      chart={chart}
                      isSelected={selectedChart === chart.id}
                      isEditMode={isEditMode}
                      globalFilters={globalFilters}
                      accentIndex={idx}
                      onSelect={() => setSelectedChart(chart.id)}
                      onUpdate={(updates) => onChartUpdate(chart.id, updates)}
                      onRemove={() => handleRemoveChart(chart.id)}
                      onInteraction={(interaction) => handleChartInteraction(chart.id, interaction)}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Chart Type Selector Modal */}
      {showChartSelector && (
        <ChartTypeSelector
          onSelect={handleAddChart}
          onClose={() => setShowChartSelector(false)}
        />
      )}
    </div>
  );
};

export default SimpleDashboardV2;