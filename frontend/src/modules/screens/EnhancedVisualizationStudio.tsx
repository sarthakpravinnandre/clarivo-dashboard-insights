import React, { useState, useCallback, useRef, useEffect } from 'react';
import { useDatasets } from '../state/DatasetsContext';
import { BarChartCard } from '../shared/charts/BarChartCard';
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
import toast from 'react-hot-toast';
import { API_BASE } from '../services/api';

interface ChartInstance {
  id: string;
  type: string;
  title: string;
  xColumn: string;
  yColumn: string;
  zColumn?: string;
  position: { x: number; y: number };
  size: { width: number; height: number };
  data: any[];
  config: ChartConfig;
}

interface ChartConfig {
  colors: string[];
  showLegend: boolean;
  showGrid: boolean;
  theme: 'light' | 'dark';
  showValues?: boolean;
  colorScheme?: string;
  showAverage?: boolean;
  sortBy?: string;
  opacity?: number;
  strokeWidth?: number;
  borderRadius?: number;
  animation?: boolean;
  interactive?: boolean;
}

const CHART_TYPES = [
  { id: 'bar', name: 'Bar Chart', icon: 'BarChart', minColumns: 1, description: 'Compare categories' },
  { id: 'line', name: 'Line Chart', icon: 'TrendingUp', minColumns: 1, description: 'Visualize trends' },
  { id: 'scatter', name: 'Scatter Plot', icon: 'Scatter', minColumns: 2, description: 'Explore relationships' },
  { id: 'pie', name: 'Pie Chart', icon: 'PieChart', minColumns: 1, description: 'Show proportions' },
  { id: 'donut', name: 'Donut Chart', icon: 'DonutChart', minColumns: 1, description: 'Show proportions' },
  { id: 'histogram', name: 'Histogram', icon: 'BarChart3', minColumns: 1, description: 'Distribution' },
  { id: 'area', name: 'Area Chart', icon: 'AreaChart', minColumns: 1, description: 'Cumulative totals' },
  { id: 'heatmap', name: 'Heatmap', icon: 'Grid3X3', minColumns: 2, description: 'Data magnitude' },
];

const COLOR_SCHEMES = [
  { id: 'default', name: 'Default', colors: ['#3B82F6', '#EF4444', '#10B981', '#F59E0B', '#8B5CF6'] },
  { id: 'categorical', name: 'Categorical', colors: ['#3B82F6', '#EF4444', '#10B981', '#F59E0B', '#8B5CF6', '#EC4899', '#06B6D4', '#84CC16'] },
  { id: 'monochrome', name: 'Monochrome', colors: ['#6B7280', '#4B5563', '#374151', '#1F2937', '#111827'] },
  { id: 'performance', name: 'Performance', colors: ['#10B981', '#3B82F6', '#F59E0B', '#EF4444', '#6B7280'] }
];

const IconComponent = ({ name, className }: { name: string; className?: string }) => {
  // Simplified icon component for brevity
  return <div className={className}>{name[0]}</div>;
};

export const EnhancedVisualizationStudio: React.FC = () => {
  const { datasets, selectedId, preview } = useDatasets();
  const [charts, setCharts] = useState<ChartInstance[]>([]);
  const [selectedChart, setSelectedChart] = useState<string | null>(null);
  const [showChartPanel, setShowChartPanel] = useState(false);
  const [draggedChart, setDraggedChart] = useState<string | null>(null);
  const [dragOffset, setDragOffset] = useState({ x: 0, y: 0 });
  const [isLoading, setIsLoading] = useState(false);

  const [customChart, setCustomChart] = useState({
    type: 'bar',
    title: '',
    xColumn: '',
    yColumn: '',
    colorScheme: 'default',
    showLegend: true
  });

  const currentDataset = datasets.find(d => d.id === selectedId);
  const columns = preview?.columns || [];

  // Drag and drop logic
  useEffect(() => {
    const handleMouseMove = (e: MouseEvent) => {
      if (draggedChart) {
        setCharts(prev => prev.map(chart =>
          chart.id === draggedChart
            ? { ...chart, position: { x: Math.max(0, e.clientX - dragOffset.x), y: Math.max(0, e.clientY - dragOffset.y) } }
            : chart
        ));
      }
    };
    const handleMouseUp = () => setDraggedChart(null);
    if (draggedChart) {
      document.addEventListener('mousemove', handleMouseMove);
      document.addEventListener('mouseup', handleMouseUp);
    }
    return () => {
      document.removeEventListener('mousemove', handleMouseMove);
      document.removeEventListener('mouseup', handleMouseUp);
    };
  }, [draggedChart, dragOffset]);

  const addChart = useCallback(async () => {
    if (!selectedId) return;
    if (!customChart.xColumn) {
      toast.error('Please select an X column');
      return;
    }

    setIsLoading(true);
    try {
      const response = await fetch(`${API_BASE}/datasets/${selectedId}/generate_chart`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          dataset_id: selectedId,
          chart_type: customChart.type,
          title: customChart.title,
          config: {
            xAxis: customChart.xColumn,
            yAxis: customChart.yColumn || 'count',
            colorScheme: customChart.colorScheme
          }
        })
      });

      if (!response.ok) throw new Error('Failed to generate chart');

      const result = await response.json();
      const chartData = result.data.data; // Backend returns { data: { data: [...], type: ... } }

      const newChart: ChartInstance = {
        id: `chart-${Date.now()}`,
        type: customChart.type,
        title: customChart.title || `${customChart.type} of ${customChart.yColumn || 'count'} by ${customChart.xColumn}`,
        xColumn: 'category', // Backend standardizes output keys
        yColumn: 'value',
        position: { x: 50, y: 50 },
        size: { width: 500, height: 350 },
        data: chartData,
        config: {
          colors: COLOR_SCHEMES.find(s => s.id === customChart.colorScheme)?.colors || COLOR_SCHEMES[0].colors,
          showLegend: customChart.showLegend,
          showGrid: true,
          theme: 'dark'
        }
      };

      setCharts(prev => [...prev, newChart]);
      setShowChartPanel(false);
      toast.success('Chart added');
    } catch (error) {
      console.error(error);
      toast.error('Failed to create chart');
    } finally {
      setIsLoading(false);
    }
  }, [selectedId, customChart]);

  const removeChart = (id: string) => {
    setCharts(prev => prev.filter(c => c.id !== id));
  };

  const renderChart = (chart: ChartInstance) => {
    const props = {
      data: chart.data,
      xAxis: chart.xColumn,
      yAxis: chart.yColumn,
      title: '',
      width: chart.size.width,
      height: chart.size.height,
      showLegend: chart.config.showLegend
    };

    switch (chart.type) {
      case 'bar': return <BarChartCard chartId={chart.id} {...props} description="" />;
      case 'line': return <LineChart {...props} />;
      case 'donut': return <DonutChart {...props} />;
      case 'pie': return <DonutChart {...props} innerRadius={0} />;
      case 'scatter': return <ScatterChart {...props} />;
      case 'histogram': return <HistogramChart {...props} bins={15} />;
      case 'area': return <AreaChart {...props} />;
      case 'heatmap': return <HeatmapChart data={chart.data.map((d: any) => ({ x: d.category, y: 'Value', value: d.value }))} title="" />;
      default: return <div>Unsupported chart type</div>;
    }
  };

  if (!selectedId) return <div className="flex items-center justify-center h-full text-gray-400">Select a dataset</div>;

  return (
    <div className="h-full flex flex-col bg-[#121212] text-white">
      {/* Header */}
      <div className="flex items-center justify-between p-4 border-b border-[#333] bg-[#181818]/80 backdrop-blur-md">
        <h2 className="text-xl font-semibold">Visualization Studio</h2>
        <button
          onClick={() => setShowChartPanel(true)}
          className="px-4 py-2 bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors flex items-center gap-2"
        >
          <span>+ Add Chart</span>
        </button>
      </div>

      {/* Canvas */}
      <div className="flex-1 relative overflow-hidden bg-gradient-to-br from-[#121212] to-[#1a1a1a]">
        {charts.map(chart => (
          <div
            key={chart.id}
            className={`absolute rounded-xl shadow-2xl border border-[#333] bg-[#1E1E1E]/90 backdrop-blur-sm overflow-hidden flex flex-col transition-all ${selectedChart === chart.id ? 'ring-2 ring-blue-500' : ''}`}
            style={{
              left: chart.position.x,
              top: chart.position.y,
              width: chart.size.width,
              height: chart.size.height,
              zIndex: selectedChart === chart.id ? 10 : 1
            }}
            onMouseDown={(e) => {
              if ((e.target as HTMLElement).closest('.chart-header')) {
                setDraggedChart(chart.id);
                setDragOffset({ x: e.clientX - chart.position.x, y: e.clientY - chart.position.y });
                setSelectedChart(chart.id);
              }
            }}
          >
            <div className="chart-header p-3 border-b border-[#333] flex justify-between items-center cursor-move bg-[#252525]">
              <h3 className="font-medium truncate">{chart.title}</h3>
              <button onClick={() => removeChart(chart.id)} className="text-gray-500 hover:text-red-400">×</button>
            </div>
            <div className="flex-1 p-2 min-h-0">
              {renderChart(chart)}
            </div>
          </div>
        ))}

        {charts.length === 0 && (
          <div className="absolute inset-0 flex items-center justify-center text-gray-500 pointer-events-none">
            <div className="text-center">
              <p className="text-lg">Canvas is empty</p>
              <p className="text-sm">Add a chart to get started</p>
            </div>
          </div>
        )}
      </div>

      {/* Config Panel */}
      {showChartPanel && (
        <div className="absolute right-0 top-0 bottom-0 w-80 bg-[#181818] border-l border-[#333] shadow-2xl p-4 overflow-y-auto z-50">
          <div className="flex justify-between items-center mb-6">
            <h3 className="text-lg font-bold">New Chart</h3>
            <button onClick={() => setShowChartPanel(false)} className="text-gray-400 hover:text-white">×</button>
          </div>

          <div className="space-y-4">
            <div>
              <label className="block text-sm text-gray-400 mb-1">Type</label>
              <div className="grid grid-cols-2 gap-2">
                {CHART_TYPES.map(t => (
                  <button
                    key={t.id}
                    onClick={() => setCustomChart(p => ({ ...p, type: t.id }))}
                    className={`p-2 rounded border text-sm text-left ${customChart.type === t.id ? 'border-blue-500 bg-blue-900/20 text-blue-200' : 'border-[#333] hover:border-[#555]'}`}
                  >
                    {t.name}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-sm text-gray-400 mb-1">X Column</label>
              <select
                className="w-full bg-[#252525] border border-[#333] rounded p-2 text-sm"
                value={customChart.xColumn}
                onChange={e => setCustomChart(p => ({ ...p, xColumn: e.target.value }))}
                title="X Column"
              >
                <option value="">Select Column</option>
                <option value="index">Row Index</option>
                {columns.map(c => <option key={c} value={c}>{c}</option>)}
              </select>
            </div>

            <div>
              <label className="block text-sm text-gray-400 mb-1">Y Column</label>
              <select
                className="w-full bg-[#252525] border border-[#333] rounded p-2 text-sm"
                value={customChart.yColumn}
                onChange={e => setCustomChart(p => ({ ...p, yColumn: e.target.value }))}
                title="Y Column"
              >
                <option value="">Select Column (Optional)</option>
                <option value="count">Count (Frequency)</option>
                {columns.map(c => <option key={c} value={c}>{c}</option>)}
              </select>
            </div>

            <div>
              <label className="block text-sm text-gray-400 mb-1">Title</label>
              <input
                className="w-full bg-[#252525] border border-[#333] rounded p-2 text-sm"
                value={customChart.title}
                onChange={e => setCustomChart(p => ({ ...p, title: e.target.value }))}
                placeholder="Auto-generated"
              />
            </div>

            <button
              onClick={addChart}
              disabled={isLoading}
              className="w-full py-2 bg-blue-600 hover:bg-blue-700 rounded text-white font-medium disabled:opacity-50"
            >
              {isLoading ? 'Generating...' : 'Create Chart'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
