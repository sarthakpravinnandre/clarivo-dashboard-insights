import React, { useState, useCallback, useMemo } from 'react';
import { ChartConfig } from './DynamicDashboard';
import { BarChart } from '../shared/charts/BarChart';
import { LineChart } from '../shared/charts/LineChart';
import { DonutChart } from '../shared/charts/DonutChart';
import { ScatterChart } from '../shared/charts/ScatterChart';
import { HistogramChart } from '../shared/charts/HistogramChart';
import { HeatmapChart } from '../shared/charts/HeatmapChart';
import { BoxPlotChart } from '../shared/charts/BoxPlotChart';
import { AreaChart } from '../shared/charts/AreaChart';
import { BubbleChart } from '../shared/charts/BubbleChart';
import { RadarChart } from '../shared/charts/RadarChart';
import { TreemapChart } from '../shared/charts/TreemapChart';
import { ChartConfigPanel } from './ChartConfigPanel';
import { getChartInsight } from '../shared/utils/chartInsights';

const LINE_RESERVED_FIELDS = new Set(['category', 'forecast']);

const deriveLineSeriesKeys = (data: any[] | undefined, explicit?: string[]): string[] => {
  if (explicit && explicit.length > 0) {
    return [...explicit];
  }

  if (!data || data.length === 0) {
    return ['value'];
  }

  const ordered: string[] = [];
  const seen = new Set<string>();

  const addKey = (key: string) => {
    if (LINE_RESERVED_FIELDS.has(key)) return;
    if (seen.has(key)) return;
    seen.add(key);
    ordered.push(key);
  };

  data.forEach((row) => {
    Object.entries(row || {}).forEach(([key, value]) => {
      if (typeof value !== 'number' || Number.isNaN(value)) return;
      addKey(key);
    });
  });

  if (ordered.length === 0) {
    ordered.push('value');
  } else if (ordered.includes('value')) {
    const idx = ordered.indexOf('value');
    if (idx > 0) {
      ordered.splice(idx, 1);
      ordered.unshift('value');
    }
  }

  return ordered;
};

interface ChartContainerProps {
  chart: ChartConfig;
  isSelected: boolean;
  isEditMode: boolean;
  globalFilters: Record<string, any>;
  onSelect: () => void;
  onUpdate: (updates: Partial<ChartConfig>) => void;
  onRemove: () => void;
  onInteraction: (interaction: {
    type: 'click' | 'hover' | 'select';
    data: any;
    column?: string;
    value?: any;
  }) => void;
  accentIndex?: number;
}

export const ChartContainer: React.FC<ChartContainerProps> = ({
  chart,
  isSelected,
  isEditMode,
  globalFilters,
  onSelect,
  onUpdate,
  onRemove,
  onInteraction,
  accentIndex
}) => {
  const [showConfig, setShowConfig] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const accentPalette = ['#22d3ee', '#a78bfa', '#fb7185', '#f97794', '#facc15', '#34d399', '#38bdf8', '#c084fc'];
  const derivedAccent = useMemo(() => {
    if (typeof accentIndex === 'number') {
      return accentPalette[Math.abs(accentIndex) % accentPalette.length];
    }
    const hash = Array.from(`${chart.id}-${chart.type}`).reduce((acc, char) => acc + char.charCodeAt(0), 0);
    return accentPalette[hash % accentPalette.length];
  }, [accentIndex, chart.id, chart.type]);

  // Filter chart data based on global filters
  const filteredData = useMemo(() => {
    if (!chart.data || Object.keys(globalFilters).length === 0) {
      return chart.data;
    }

    return chart.data.filter(item => {
      return Object.entries(globalFilters).every(([column, filterValue]) => {
        if (filterValue === null || filterValue === undefined) return true;
        
        const itemValue = item[column];
        
        if (typeof filterValue === 'object' && filterValue.min !== undefined && filterValue.max !== undefined) {
          // Range filter
          return itemValue >= filterValue.min && itemValue <= filterValue.max;
        } else if (Array.isArray(filterValue)) {
          // Multi-select filter
          return filterValue.includes(itemValue);
        } else {
          // Exact match filter
          return itemValue === filterValue;
        }
      });
    });
  }, [chart.data, globalFilters]);

  const derivedInsight = useMemo(() => {
    if (chart.status !== 'ready') return null;
    if (!filteredData || filteredData.length === 0) return null;

    return getChartInsight({
      type: chart.type as any,
      data: filteredData,
      xLabel: chart.config?.xAxis,
      yLabel: chart.config?.yAxis,
    });
  }, [chart.status, chart.type, chart.config?.xAxis, chart.config?.yAxis, filteredData]);

  const dataLength = filteredData?.length ?? 0;
  const autoSizeEnabled = chart.config?.autoSize !== false && !isEditMode;

  const getManualHeightClass = () => {
    const manual = chart.config?.manualHeight;
    switch (manual) {
      case 'short':
        return 'min-h-[220px]';
      case 'tall':
        return 'min-h-[420px]';
      case 'standard':
      default:
        return 'min-h-[280px]';
    }
  };

  const dynamicHeightClass = useMemo(() => {
    if (!autoSizeEnabled) return getManualHeightClass();
    if (dataLength > 400) return 'min-h-[520px]';
    if (dataLength > 250) return 'min-h-[460px]';
    if (dataLength > 120) return 'min-h-[380px]';
    return 'min-h-[280px]';
  }, [autoSizeEnabled, dataLength, chart.config?.manualHeight]);

  // Handle chart click interactions
  const handleChartClick = useCallback((data: any, column?: string, value?: any) => {
    if (chart.interactions?.clickToFilter && column && value !== undefined) {
      onInteraction({
        type: 'click',
        data,
        column,
        value
      });
    }
  }, [chart.interactions, onInteraction]);

  // Render appropriate chart component
  const renderChart = useCallback(() => {
    const baseProps = {
      data: filteredData || [],
      title: undefined,
      subtitle: undefined
    };

    // Map colorScheme to valid values for each chart type
    const getValidColorScheme = (type: string, scheme?: string) => {
      const validSchemes = {
        bar: ['default', 'categorical', 'performance'],
        line: ['default', 'categorical', 'performance', 'monochrome'],
        donut: ['default', 'categorical', 'performance', 'monochrome'],
        scatter: ['default', 'categorical', 'performance', 'monochrome'],
        histogram: ['default', 'categorical', 'performance', 'monochrome'],
        heatmap: ['default', 'categorical', 'performance', 'monochrome'],
        boxplot: ['default', 'categorical', 'performance', 'monochrome'],
        area: ['default', 'categorical', 'performance', 'monochrome']
      };

      const valid = validSchemes[type as keyof typeof validSchemes] || ['default'];
      return valid.includes(scheme || 'default') ? scheme : 'default';
    };

    switch (chart.type) {
      case 'bar':
        return <BarChart 
          {...baseProps}
          colorScheme={getValidColorScheme('bar', chart.config.colorScheme) as 'default' | 'categorical' | 'performance'}
          showLegend={chart.config.showLegend}
        />;
      case 'line':
        return <LineChart 
          {...baseProps}
          accentColor={derivedAccent}
          colorScheme={getValidColorScheme('line', chart.config.colorScheme) as 'default' | 'categorical' | 'performance' | 'monochrome'}
          showLegend={chart.config.showLegend}
          seriesKeys={deriveLineSeriesKeys(filteredData, chart.config.seriesKeys)}
        />;
      case 'pie':
        return <DonutChart 
          {...baseProps}
          innerRadius={0}
          colorScheme={getValidColorScheme('donut', chart.config.colorScheme) as 'default' | 'categorical' | 'performance' | 'monochrome'}
          showLegend={chart.config.showLegend}
        />;
      case 'donut':
        return <DonutChart 
          {...baseProps}
          colorScheme={getValidColorScheme('donut', chart.config.colorScheme) as 'default' | 'categorical' | 'performance' | 'monochrome'}
          showLegend={chart.config.showLegend}
        />;
      case 'scatter':
        return <ScatterChart 
          {...baseProps}
          accentColor={derivedAccent}
          colorScheme={getValidColorScheme('scatter', chart.config.colorScheme) as 'default' | 'categorical' | 'performance' | 'monochrome'}
        />;
      case 'histogram':
        return <HistogramChart 
          {...baseProps}
          colorScheme={getValidColorScheme('histogram', chart.config.colorScheme) as 'default' | 'categorical' | 'performance' | 'monochrome'}
        />;
      case 'heatmap':
        return <HeatmapChart 
          {...baseProps}
          colorScheme={getValidColorScheme('heatmap', chart.config.colorScheme) as 'default' | 'categorical' | 'performance' | 'monochrome'}
        />;
      case 'boxplot':
        return <BoxPlotChart 
          {...baseProps}
          colorScheme={getValidColorScheme('boxplot', chart.config.colorScheme) as 'default' | 'categorical' | 'performance' | 'monochrome'}
        />;
      case 'area':
        return <AreaChart 
          {...baseProps}
          accentColor={derivedAccent}
          colorScheme={getValidColorScheme('area', chart.config.colorScheme) as 'default' | 'categorical' | 'performance' | 'monochrome'}
          showLegend={chart.config.showLegend}
        />;
      case 'bubble':
        return <BubbleChart 
          {...baseProps}
          colorScheme={getValidColorScheme('scatter', chart.config.colorScheme) as 'default' | 'categorical' | 'performance' | 'monochrome'}
        />;
      case 'radar':
        return <RadarChart 
          {...baseProps}
          colorScheme={getValidColorScheme('line', chart.config.colorScheme) as 'default' | 'categorical' | 'performance' | 'monochrome'}
        />;
      case 'treemap':
        return <TreemapChart 
          {...baseProps}
          colorScheme={getValidColorScheme('heatmap', chart.config.colorScheme) as 'default' | 'categorical' | 'performance' | 'monochrome'}
        />;
      default:
        return (
          <div className="flex items-center justify-center h-full text-gray-400">
            <p>Chart type '{chart.type}' not supported</p>
          </div>
        );
    }
  }, [chart.type, chart.title, chart.subtitle, chart.config, filteredData, handleChartClick]);

  // Render chart status
  const renderChartContent = () => {
    if (chart.status === 'loading' || isLoading) {
      return (
        <div className="flex items-center justify-center h-full">
          <div className="flex flex-col items-center gap-3">
            <div className="animate-spin motion-reduce:animate-none rounded-full h-8 w-8 border-b-2 border-white"></div>
            <p className="text-sm text-gray-400">Loading chart...</p>
          </div>
        </div>
      );
    }

    if (chart.status === 'error') {
      return (
        <div className="flex items-center justify-center h-full">
          <div className="text-center">
            <div className="w-12 h-12 bg-red-500/20 rounded-full flex items-center justify-center mx-auto mb-3">
              <svg className="w-6 h-6 text-red-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
              </svg>
            </div>
            <p className="text-sm text-red-400 mb-2">Chart Error</p>
            <p className="text-xs text-gray-500">{chart.message || 'Failed to load chart'}</p>
          </div>
        </div>
      );
    }

    if (chart.status === 'no_data' || !filteredData || filteredData.length === 0) {
      return (
        <div className="flex items-center justify-center h-full">
          <div className="text-center">
            <div className="w-12 h-12 bg-[#333] rounded-full flex items-center justify-center mx-auto mb-3">
              <svg className="w-6 h-6 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
              </svg>
            </div>
            <p className="text-sm text-gray-400 mb-2">No Data</p>
            <p className="text-xs text-gray-500">
              {Object.keys(globalFilters).length > 0 
                ? 'No data matches current filters' 
                : 'No data available for this chart'
              }
            </p>
          </div>
        </div>
      );
    }

    return renderChart();
  };

  return (
    <div
      className={`
        relative h-full bg-[#151515] border rounded-xl overflow-hidden transition-all duration-200 motion-reduce:transition-none flex flex-col
        ${isSelected ? 'border-primary/70 shadow-lg shadow-primary/20' : 'border-white/10 hover:border-white/20'}
        ${isEditMode ? 'cursor-move' : 'cursor-pointer'}
      `}
      onClick={onSelect}
    >
      {/* Chart Header */}
      <div className="flex items-center justify-between px-3 py-2.5 border-b border-white/10 bg-[#1f1f1f]">
        <div className="flex-1 min-w-0">
          <h3 className="text-sm font-semibold text-white truncate">{chart.title}</h3>
          {chart.subtitle && (
            <p className="text-xs text-gray-400 truncate">{chart.subtitle}</p>
          )}
        </div>

        {/* Chart Actions */}
        <div className="flex items-center gap-1.5 ml-3 text-gray-400">
          {/* Status Indicator */}
          <div className={`w-2 h-2 rounded-full ${
            chart.status === 'ready' ? 'bg-green-400' :
            chart.status === 'loading' ? 'bg-yellow-400' :
            chart.status === 'error' ? 'bg-red-400' :
            'bg-gray-400'
          }`} />

          {/* Filter Indicator */}
          {Object.keys(globalFilters).length > 0 && (
            <div className="w-2 h-2 rounded-full bg-blue-400" title="Filters applied" />
          )}

          {/* Cross-filter Indicator */}
          {chart.interactions?.crossFilter && (
            <div className="w-2 h-2 rounded-full bg-purple-400" title="Cross-filtering enabled" />
          )}

          {/* Config Button */}
          {isEditMode && (
            <button
              onClick={(e) => {
                e.stopPropagation();
                setShowConfig(!showConfig);
              }}
              className="p-1 text-gray-400 hover:text-white hover:bg-gray-700 rounded transition-colors"
              title="Configure chart"
            >
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z" />
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
              </svg>
            </button>
          )}

          {/* Remove Button */}
          {isEditMode && (
            <button
              onClick={(e) => {
                e.stopPropagation();
                onRemove();
              }}
              className="p-1 text-gray-400 hover:text-red-400 hover:bg-gray-700 rounded transition-colors"
              title="Remove chart"
            >
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          )}
        </div>
      </div>

      {/* Chart Content */}
      <div className={`w-full flex-1 overflow-hidden flex flex-col ${dynamicHeightClass}`}>
        {renderChartContent()}
      </div>

      {/* Chart Insight */}
      {(chart.insight || derivedInsight) && chart.status === 'ready' && (
        <div className="absolute bottom-0 left-0 right-0 p-2 bg-[#141414] border-t border-white/5">
          <div className="flex items-start gap-2 text-xs">
            <div className="w-4 h-4 bg-[#252525] border border-[#333] rounded-full flex items-center justify-center flex-shrink-0 mt-0.5">
              <svg className="w-2 h-2 text-blue-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
              </svg>
            </div>
            <p className="text-gray-300 line-clamp-2">{chart.insight || derivedInsight}</p>
          </div>
        </div>
      )}

      {/* Configuration Panel */}
      {showConfig && isEditMode && (
        <ChartConfigPanel
          chart={chart}
          onUpdate={onUpdate}
          onClose={() => setShowConfig(false)}
        />
      )}
    </div>
  );
};

export default ChartContainer;