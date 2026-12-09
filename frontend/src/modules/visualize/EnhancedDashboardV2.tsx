import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { ChartContainer } from './ChartContainer';
import { FilterManager } from './FilterManager';
import { ChartTypeSelector } from './ChartTypeSelector';
import { 
  ChartConfig as DDChartConfig, 
  FilterConfig as DDFilterConfig, 
  InteractionConfig as DDInteractionConfig 
} from './DynamicDashboard';
import type { ChartTypeId } from '../shared/constants/chartCatalog';
import { useTheme } from '../shared/design/ThemeProvider';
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
  NoDataIcon,
  ProcessingIcon
} from '../shared/icons/ChartIcons';

// Reuse the canonical dashboard types to avoid incompatibilities
export type ChartConfig = DDChartConfig;
export type FilterConfig = DDFilterConfig;
export type InteractionConfig = DDInteractionConfig;

interface EnhancedDashboardV2Props {
  datasetId: string;
  charts: DDChartConfig[];
  onChartUpdate: (chartId: string, config: Partial<DDChartConfig>) => void;
  onChartAdd: (type: DDChartConfig['type']) => void;
  onChartRemove: (chartId: string) => void;
  onLayoutChange: (layout: any[]) => void;
  onFiltersChange: (filters: Record<string, any>) => void;
  className?: string;
}

const getChartIcon = (type: DDChartConfig['type'], className?: string) => {
  const iconProps = { className: className || "w-5 h-5" };
  
  switch (type) {
    case 'bar': return <BarChartIcon {...iconProps} />;
    case 'line': return <LineChartIcon {...iconProps} />;
    case 'pie': return <PieChartIcon {...iconProps} />;
    case 'donut': return <DonutChartIcon {...iconProps} />;
    case 'scatter': return <ScatterPlotIcon {...iconProps} />;
    case 'area': return <AreaChartIcon {...iconProps} />;
    case 'histogram': return <HistogramIcon {...iconProps} />;
    case 'boxplot': return <BoxPlotIcon {...iconProps} />;
    case 'heatmap': return <HeatmapIcon {...iconProps} />;
    default: return <BarChartIcon {...iconProps} />;
  }
};

export const EnhancedDashboardV2: React.FC<EnhancedDashboardV2Props> = ({
  datasetId,
  charts,
  onChartUpdate,
  onChartAdd,
  onChartRemove,
  onLayoutChange,
  onFiltersChange,
  className = ''
}) => {
  // Use theme with fallback
  let theme;
  try {
    theme = useTheme().theme;
  } catch (error) {
    // Fallback theme if ThemeProvider is not available
    theme = {
      colors: {
        background: { primary: '#1a1a1a' },
        surface: { primary: '#2a2a2a' },
        border: { primary: '#404040' }
      }
    };
  }
  const [selectedChart, setSelectedChart] = useState<string | null>(null);
  const [showChartSelector, setShowChartSelector] = useState(false);
  const [globalFilters, setGlobalFilters] = useState<Record<string, any>>({});
  const [isEditMode, setIsEditMode] = useState(false);
  const [viewMode, setViewMode] = useState<'grid' | 'masonry' | 'fullscreen'>('grid');
  const [gridSize, setGridSize] = useState<'small' | 'medium' | 'large'>('medium');
  const [showFilters, setShowFilters] = useState(true);
  const [showInsights, setShowInsights] = useState(true);

  // Responsive grid calculation
  const getGridConfig = () => {
    const baseColumns = {
      small: { cols: 4, minWidth: 300 },
      medium: { cols: 3, minWidth: 400 },
      large: { cols: 2, minWidth: 500 }
    };
    
    return baseColumns[gridSize];
  };

  const gridConfig = getGridConfig();

  // Handle global filter changes
  const handleGlobalFiltersChange = useCallback((filters: Record<string, any>) => {
    setGlobalFilters(filters);
    onFiltersChange(filters);
    
    // Apply filters to all charts with cross-filtering enabled
    charts.forEach(chart => {
      if (chart.interactions?.crossFilter) {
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

  // Export functions
  const handleExport = useCallback((format: 'png' | 'svg' | 'pdf' | 'csv' | 'json') => {
    // Implementation for export functionality
    console.log(`Exporting dashboard as ${format}`);
  }, []);

  // Save/Load layout
  const handleSaveLayout = useCallback(() => {
    const layout = charts.map(chart => ({
      id: chart.id,
      position: chart.position
    }));
    localStorage.setItem(`dashboard-layout-${datasetId}`, JSON.stringify(layout));
  }, [charts, datasetId]);

  const handleLoadLayout = useCallback(() => {
    const saved = localStorage.getItem(`dashboard-layout-${datasetId}`);
    if (saved) {
      const layout = JSON.parse(saved);
      onLayoutChange(layout);
    }
  }, [datasetId, onLayoutChange]);

  // Empty state
  if (charts.length === 0) {
    return (
      <div className={`flex flex-col items-center justify-center h-full ${className}`}>
        <div className="text-center p-12 max-w-md">
          <div className="w-20 h-20 bg-gradient-to-br from-purple-500/20 to-blue-500/20 rounded-2xl flex items-center justify-center mx-auto mb-6">
            <NoDataIcon className="w-10 h-10 text-purple-400" />
          </div>
          <h3 className="text-xl font-semibold text-white mb-3">Create Your First Visualization</h3>
          <p className="text-gray-400 mb-6 leading-relaxed">
            Transform your data into beautiful, interactive charts. Choose from multiple chart types 
            and customize them to tell your data story.
          </p>
          <button
            onClick={() => setShowChartSelector(true)}
            className="px-6 py-3 bg-gradient-to-r from-purple-600 to-blue-600 hover:from-purple-700 hover:to-blue-700 text-white rounded-xl font-medium transition-all duration-200 transform hover:scale-105 shadow-lg flex items-center gap-2 mx-auto"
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
    <div className={`flex flex-col h-full ${className}`}>
      {/* Enhanced Toolbar */}
      <div 
        className="flex items-center justify-between p-4 border-b backdrop-blur-sm"
        style={{ 
          backgroundColor: `${theme.colors.surface.primary}95`,
          borderColor: theme.colors.border.primary 
        }}
      >
        {/* Left Section - Dashboard Info & Controls */}
        <div className="flex items-center gap-6">
          <div>
            <h2 className="text-lg font-semibold text-white flex items-center gap-2">
              <div className="w-8 h-8 bg-gradient-to-br from-purple-500 to-blue-500 rounded-lg flex items-center justify-center">
                <svg className="w-4 h-4 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" />
                </svg>
              </div>
              Interactive Dashboard
            </h2>
            <div className="flex items-center gap-4 text-sm text-gray-400 mt-1">
              <span>{charts.length} chart{charts.length !== 1 ? 's' : ''}</span>
              {Object.keys(globalFilters).length > 0 && (
                <span className="flex items-center gap-1">
                  <div className="w-2 h-2 bg-blue-400 rounded-full"></div>
                  {Object.keys(globalFilters).length} filter{Object.keys(globalFilters).length !== 1 ? 's' : ''} active
                </span>
              )}
            </div>
          </div>

          {/* View Mode Controls */}
          <div className="flex items-center gap-2 bg-gray-800/50 rounded-lg p-1">
            {(['grid', 'masonry', 'fullscreen'] as const).map((mode) => (
              <button
                key={mode}
                onClick={() => setViewMode(mode)}
                className={`px-3 py-1.5 text-xs rounded-md transition-all ${
                  viewMode === mode
                    ? 'bg-purple-600 text-white shadow-sm'
                    : 'text-gray-400 hover:text-white hover:bg-gray-700'
                }`}
              >
                {mode.charAt(0).toUpperCase() + mode.slice(1)}
              </button>
            ))}
          </div>

          {/* Grid Size Controls */}
          {viewMode === 'grid' && (
            <div className="flex items-center gap-2 bg-gray-800/50 rounded-lg p-1">
              {(['small', 'medium', 'large'] as const).map((size) => (
                <button
                  key={size}
                  onClick={() => setGridSize(size)}
                  className={`px-2 py-1.5 text-xs rounded-md transition-all ${
                    gridSize === size
                      ? 'bg-blue-600 text-white shadow-sm'
                      : 'text-gray-400 hover:text-white hover:bg-gray-700'
                  }`}
                >
                  {size.charAt(0).toUpperCase()}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Right Section - Actions */}
        <div className="flex items-center gap-2">
          {/* Toggle Panels */}
          <div className="flex items-center gap-1 bg-gray-800/50 rounded-lg p-1">
            <button
              onClick={() => setShowFilters(!showFilters)}
              className={`px-2 py-1.5 text-xs rounded-md transition-all flex items-center gap-1 ${
                showFilters
                  ? 'bg-green-600 text-white'
                  : 'text-gray-400 hover:text-white hover:bg-gray-700'
              }`}
            >
              <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 4a1 1 0 011-1h16a1 1 0 011 1v2.586a1 1 0 01-.293.707l-6.414 6.414a1 1 0 00-.293.707V17l-4 4v-6.586a1 1 0 00-.293-.707L3.293 7.414A1 1 0 013 6.707V4z" />
              </svg>
              Filters
            </button>
            <button
              onClick={() => setShowInsights(!showInsights)}
              className={`px-2 py-1.5 text-xs rounded-md transition-all flex items-center gap-1 ${
                showInsights
                  ? 'bg-green-600 text-white'
                  : 'text-gray-400 hover:text-white hover:bg-gray-700'
              }`}
            >
              <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
              </svg>
              Insights
            </button>
          </div>

          {/* Clear Filters */}
          {Object.keys(globalFilters).length > 0 && (
            <button
              onClick={() => handleGlobalFiltersChange({})}
              className="px-3 py-1.5 text-sm text-gray-300 hover:text-white bg-gray-700 hover:bg-gray-600 rounded-lg transition-colors flex items-center gap-2"
            >
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
              </svg>
              Clear Filters
            </button>
          )}

          {/* Add Chart */}
          <button
            onClick={() => setShowChartSelector(true)}
            className="px-4 py-1.5 text-sm text-white bg-gradient-to-r from-purple-600 to-blue-600 hover:from-purple-700 hover:to-blue-700 rounded-lg transition-all duration-200 flex items-center gap-2 shadow-lg"
          >
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
            </svg>
            Add Chart
          </button>

          {/* Edit Mode Toggle */}
          <button
            onClick={toggleEditMode}
            className={`px-3 py-1.5 text-sm rounded-lg transition-all duration-200 flex items-center gap-2 ${
              isEditMode
                ? 'text-white bg-green-600 hover:bg-green-700 shadow-lg'
                : 'text-gray-300 hover:text-white bg-gray-700 hover:bg-gray-600'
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

          {/* Export Menu */}
          <div className="relative group">
            <button className="px-3 py-1.5 text-sm text-gray-300 hover:text-white bg-gray-700 hover:bg-gray-600 rounded-lg transition-colors flex items-center gap-2">
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 10v6m0 0l-3-3m3 3l3-3m2 8H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
              </svg>
              Export
              <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
              </svg>
            </button>

            <div className="absolute right-0 top-full mt-1 w-48 bg-gray-800 border border-gray-700 rounded-lg shadow-xl opacity-0 invisible group-hover:opacity-100 group-hover:visible transition-all duration-200 z-50">
              <div className="py-2">
                {[
                  { format: 'png', label: 'Export as PNG', icon: '🖼️' },
                  { format: 'svg', label: 'Export as SVG', icon: '🎨' },
                  { format: 'pdf', label: 'Export as PDF', icon: '📄' },
                  { format: 'csv', label: 'Export Data (CSV)', icon: '📊' },
                  { format: 'json', label: 'Export Data (JSON)', icon: '📋' }
                ].map(({ format, label }) => (
                  <button
                    key={format}
                    onClick={() => handleExport(format as any)}
                    className="w-full px-4 py-2 text-left text-sm text-gray-300 hover:text-white hover:bg-gray-700 transition-colors flex items-center gap-3"
                  >
                    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 10v6m0 0l-3-3m3 3l3-3" />
                    </svg>
                    {label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Options Menu */}
          <div className="relative group">
            <button className="p-1.5 text-gray-400 hover:text-white hover:bg-gray-700 rounded-lg transition-colors">
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 5v.01M12 12v.01M12 19v.01M12 6a1 1 0 110-2 1 1 0 010 2zm0 7a1 1 0 110-2 1 1 0 010 2zm0 7a1 1 0 110-2 1 1 0 010 2z" />
              </svg>
            </button>

            <div className="absolute right-0 top-full mt-1 w-48 bg-gray-800 border border-gray-700 rounded-lg shadow-xl opacity-0 invisible group-hover:opacity-100 group-hover:visible transition-all duration-200 z-50">
              <div className="py-2">
                <button
                  onClick={handleSaveLayout}
                  className="w-full px-4 py-2 text-left text-sm text-gray-300 hover:text-white hover:bg-gray-700 transition-colors"
                >
                  Save Layout
                </button>
                <button
                  onClick={handleLoadLayout}
                  className="w-full px-4 py-2 text-left text-sm text-gray-300 hover:text-white hover:bg-gray-700 transition-colors"
                >
                  Load Layout
                </button>
                <div className="border-t border-gray-700 my-1"></div>
                <button className="w-full px-4 py-2 text-left text-sm text-gray-300 hover:text-white hover:bg-gray-700 transition-colors">
                  Dashboard Settings
                </button>
                <button className="w-full px-4 py-2 text-left text-sm text-gray-300 hover:text-white hover:bg-gray-700 transition-colors">
                  Theme Options
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Filter Manager */}
      {showFilters && (
        <FilterManager
          datasetId={datasetId}
          filters={globalFilters}
          onFiltersChange={handleGlobalFiltersChange}
          charts={charts}
        />
      )}

      {/* Main Content Area */}
      <div className="flex-1 overflow-hidden">
        <div className="h-full overflow-auto p-4">
          {/* Grid Layout */}
          {viewMode === 'grid' && (
            <div 
              className="grid gap-4 h-full"
              style={{
                gridTemplateColumns: `repeat(auto-fit, minmax(${gridConfig.minWidth}px, 1fr))`,
                backgroundColor: theme.colors.background.primary
              }}
            >
              {charts.map(chart => (
                <div 
                  key={chart.id} 
                  className="min-h-[400px] max-h-[600px] transition-all duration-200 hover:scale-[1.02]"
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
          )}

          {/* Masonry Layout */}
          {viewMode === 'masonry' && (
            <div className="columns-1 md:columns-2 lg:columns-3 xl:columns-4 gap-4">
              {charts.map(chart => (
                <div 
                  key={chart.id} 
                  className="break-inside-avoid mb-4 transition-all duration-200 hover:scale-[1.02]"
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
          )}

          {/* Fullscreen Layout */}
          {viewMode === 'fullscreen' && selectedChart && (
            <div className="h-full">
              {charts
                .filter(chart => chart.id === selectedChart)
                .map(chart => (
                  <ChartContainer
                    key={chart.id}
                    chart={chart}
                    isSelected={true}
                    isEditMode={isEditMode}
                    globalFilters={globalFilters}
                    onSelect={() => setSelectedChart(chart.id)}
                    onUpdate={(updates) => onChartUpdate(chart.id, updates)}
                    onRemove={() => handleRemoveChart(chart.id)}
                    onInteraction={(interaction) => handleChartInteraction(chart.id, interaction)}
                  />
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

export default EnhancedDashboardV2;