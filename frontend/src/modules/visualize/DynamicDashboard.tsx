import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { ChartContainer } from './ChartContainer';
import { FilterManager } from './FilterManager';
import { DashboardToolbar } from './DashboardToolbar';
import { ChartTypeSelector } from './ChartTypeSelector';
import type { ChartTypeId } from '../shared/constants/chartCatalog';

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
  filters?: FilterConfig[];
  interactions?: InteractionConfig;
  status: 'loading' | 'ready' | 'error' | 'no_data';
  message?: string;
  insight?: string;
}

export interface FilterConfig {
  column: string;
  type: 'range' | 'select' | 'multiselect' | 'text';
  values?: any[];
  min?: number;
  max?: number;
  active: boolean;
}

export interface InteractionConfig {
  crossFilter: boolean;
  drillDown: boolean;
  clickToFilter: boolean;
}

interface DynamicDashboardProps {
  datasetId: string;
  charts: ChartConfig[];
  onChartUpdate: (chartId: string, config: Partial<ChartConfig>) => void;
  onChartAdd: (type: ChartConfig['type']) => void;
  onChartRemove: (chartId: string) => void;
  onLayoutChange: (layout: any[]) => void;
  onFiltersChange: (filters: Record<string, any>) => void;
  className?: string;
}

export const DynamicDashboard: React.FC<DynamicDashboardProps> = ({
  datasetId,
  charts,
  onChartUpdate,
  onChartAdd,
  onChartRemove,
  onLayoutChange,
  onFiltersChange,
  className = ''
}) => {
  const [selectedChart, setSelectedChart] = useState<string | null>(null);
  const [showChartSelector, setShowChartSelector] = useState(false);
  const [globalFilters, setGlobalFilters] = useState<Record<string, any>>({});
  const [isEditMode, setIsEditMode] = useState(false);
  // Responsive grid layout: allow larger charts by spanning full width when few charts
  const getGridColumns = () => {
    if (charts.length <= 1) return 1;
    if (charts.length <= 2) return 1; // allow tall full-width charts
    if (charts.length <= 4) return 2;
    return 3;
  };

  const gridColumns = getGridColumns();

  const gridColumnClass = useMemo(() => {
    if (gridColumns <= 1) return 'grid-cols-1';
    if (gridColumns === 2) return 'grid-cols-2';
    return 'grid-cols-3';
  }, [gridColumns]);

  const getColumnSpanClass = useCallback((chart: ChartConfig) => {
    if (charts.length <= 2) {
      return 'col-span-full';
    }

    if (chart.config?.autoSize === false) {
      const preset = chart.config?.manualWidth || 'compact';
      if (preset === 'medium') {
        return 'col-span-2';
      }
      if (preset === 'wide') {
        return 'col-span-full';
      }
      return 'col-span-1';
    }

    const dataPoints = chart.data?.length || 0;
    const desiredSpan = dataPoints > 250 ? 3 : dataPoints > 120 ? 2 : 1;
    const clampedSpan = Math.min(desiredSpan, gridColumns);

    if (clampedSpan === gridColumns) {
      return 'col-span-full';
    }

    if (clampedSpan === 2) {
      return 'col-span-2';
    }

    return 'col-span-1';
  }, [charts.length, gridColumns]);

  // Handle global filter changes
  const handleGlobalFiltersChange = useCallback((filters: Record<string, any>) => {
    setGlobalFilters(filters);
    onFiltersChange(filters);
    
    // Apply filters to all charts
    charts.forEach(chart => {
      if (chart.interactions?.crossFilter) {
        // Trigger chart data refresh with filters
        onChartUpdate(chart.id, { 
          config: { 
            ...chart.config, 
            filters: filters 
          } 
        });
      }
    });
  }, [charts, onChartUpdate, onFiltersChange]);

  // Handle chart interactions
  const handleChartInteraction = useCallback((chartId: string, interaction: {
    type: 'click' | 'hover' | 'select';
    data: any;
    column?: string;
    value?: any;
  }) => {
    const chart = charts.find(c => c.id === chartId);
    if (!chart?.interactions?.clickToFilter) return;

    if (interaction.type === 'click' && interaction.column && interaction.value !== undefined) {
      // Create filter from clicked data point
      const newFilter = {
        [interaction.column]: interaction.value
      };
      
      handleGlobalFiltersChange({
        ...globalFilters,
        ...newFilter
      });
    }
  }, [charts, globalFilters, handleGlobalFiltersChange]);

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

  if (charts.length === 0) {
    return (
      <div className={`flex flex-col items-center justify-center h-full ${className}`}>
        <div className="text-center p-8">
          <div className="w-16 h-16 bg-gray-700 rounded-full flex items-center justify-center mx-auto mb-4">
            <svg className="w-8 h-8 text-gray-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" />
            </svg>
          </div>
          <h3 className="text-lg font-medium text-white mb-2">No Charts Yet</h3>
          <p className="text-gray-400 mb-4">Create your first visualization to get started</p>
          <button
            onClick={() => setShowChartSelector(true)}
            className="px-4 py-2 bg-purple-600 hover:bg-purple-700 text-white rounded-lg transition-colors"
          >
            Add Chart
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
    <div className={`flex flex-col h-full ${className}`}>
      {/* Dashboard Toolbar */}
      <DashboardToolbar
        isEditMode={isEditMode}
        onToggleEditMode={toggleEditMode}
        onAddChart={() => setShowChartSelector(true)}
        onClearFilters={() => handleGlobalFiltersChange({})}
        hasFilters={Object.keys(globalFilters).length > 0}
        chartsCount={charts.length}
      />

      {/* Filter Manager */}
      <FilterManager
        datasetId={datasetId}
        filters={globalFilters}
        onFiltersChange={handleGlobalFiltersChange}
        charts={charts}
      />

      {/* Responsive Grid Layout */}
      <div className="flex-1 overflow-auto p-4">
        <div 
          className={`grid gap-4 h-full min-h-full rounded-xl ${gridColumnClass} dashboard-grid-surface`}
        >
          {charts.map(chart => (
            <div 
              key={chart.id} 
              className={getColumnSpanClass(chart)}
            >
              <ChartContainer
                chart={chart}
                isSelected={selectedChart === chart.id}
                isEditMode={isEditMode}
                globalFilters={globalFilters}
                onSelect={() => setSelectedChart(chart.id)}
                onUpdate={(updates) => onChartUpdate(chart.id, updates)}
                onRemove={() => handleRemoveChart(chart.id)}
                onInteraction={(interaction) => handleChartInteraction(chart.id, interaction)}
              />
            </div>
          ))}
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

export default DynamicDashboard;