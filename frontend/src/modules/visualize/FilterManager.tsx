import React, { useState, useEffect } from 'react';
import { ChartConfig } from './DynamicDashboard';
import { useTheme } from '../shared/design/ThemeProvider';

interface FilterManagerProps {
  datasetId: string;
  filters: Record<string, any>;
  onFiltersChange: (filters: Record<string, any>) => void;
  charts: ChartConfig[];
}

export const FilterManager: React.FC<FilterManagerProps> = ({
  datasetId,
  filters,
  onFiltersChange,
  charts
}) => {
  const { theme } = useTheme();
  const [isExpanded, setIsExpanded] = useState(false);
  const [availableColumns, setAvailableColumns] = useState<string[]>([]);

  // Extract available columns from charts
  useEffect(() => {
    const columns = new Set<string>();
    
    charts.forEach(chart => {
      if (chart.config.xAxis) columns.add(chart.config.xAxis);
      if (chart.config.yAxis) columns.add(chart.config.yAxis);
      if (chart.config.groupBy) columns.add(chart.config.groupBy);
      
      // Extract columns from chart data
      if (chart.data && chart.data.length > 0) {
        Object.keys(chart.data[0]).forEach(key => {
          if (key !== 'category' && key !== 'value') {
            columns.add(key);
          }
        });
      }
    });

    setAvailableColumns(Array.from(columns));
  }, [charts]);

  const handleFilterChange = (column: string, value: any) => {
    const newFilters = { ...filters };
    
    if (value === null || value === undefined || value === '') {
      delete newFilters[column];
    } else {
      newFilters[column] = value;
    }
    
    onFiltersChange(newFilters);
  };

  const addFilter = (column: string) => {
    if (!filters[column]) {
      handleFilterChange(column, '');
    }
  };

  const removeFilter = (column: string) => {
    handleFilterChange(column, null);
  };

  const activeFilterCount = Object.keys(filters).length;

  if (!isExpanded && activeFilterCount === 0) {
    return (
      <div className="px-4 py-2 border-b border-gray-700">
        <button
          onClick={() => setIsExpanded(true)}
          className="flex items-center gap-2 text-sm text-gray-400 hover:text-white transition-colors"
        >
          <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 4a1 1 0 011-1h16a1 1 0 011 1v2.586a1 1 0 01-.293.707l-6.414 6.414a1 1 0 00-.293.707V17l-4 4v-6.586a1 1 0 00-.293-.707L3.293 7.414A1 1 0 013 6.707V4z" />
          </svg>
          Add Filters
        </button>
      </div>
    );
  }

  return (
    <div className="border-b border-gray-700 bg-gray-800/30">
      <div className="px-4 py-3">
        {/* Header */}
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2">
            <svg className="w-4 h-4 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 4a1 1 0 011-1h16a1 1 0 011 1v2.586a1 1 0 01-.293.707l-6.414 6.414a1 1 0 00-.293.707V17l-4 4v-6.586a1 1 0 00-.293-.707L3.293 7.414A1 1 0 013 6.707V4z" />
            </svg>
            <h3 className="text-sm font-medium text-white">
              Filters {activeFilterCount > 0 && `(${activeFilterCount})`}
            </h3>
          </div>
          
          <div className="flex items-center gap-2">
            {activeFilterCount > 0 && (
              <button
                onClick={() => onFiltersChange({})}
                className="text-xs text-gray-400 hover:text-white transition-colors"
              >
                Clear All
              </button>
            )}
            <button
              onClick={() => setIsExpanded(!isExpanded)}
              className="p-1 text-gray-400 hover:text-white transition-colors"
            >
              <svg 
                className={`w-4 h-4 transition-transform ${isExpanded ? 'rotate-180' : ''}`} 
                fill="none" 
                stroke="currentColor" 
                viewBox="0 0 24 24"
              >
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
              </svg>
            </button>
          </div>
        </div>

        {/* Active Filters */}
        {activeFilterCount > 0 && (
          <div className="flex flex-wrap gap-2 mb-3">
            {Object.entries(filters).map(([column, value]) => (
              <div
                key={column}
                className="flex items-center gap-1 px-2 py-1 bg-purple-600/20 border border-purple-500/30 rounded-md text-xs"
              >
                <span className="text-purple-300">{column}:</span>
                <span className="text-white">{String(value)}</span>
                <button
                  onClick={() => removeFilter(column)}
                  className="ml-1 text-purple-300 hover:text-white"
                >
                  <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                  </svg>
                </button>
              </div>
            ))}
          </div>
        )}

        {/* Expanded Filter Controls */}
        {isExpanded && (
          <div className="space-y-3">
            {/* Add New Filter */}
            {availableColumns.length > 0 && (
              <div>
                <label className="block text-xs font-medium text-gray-400 mb-1">
                  Add Filter
                </label>
                <select
                  onChange={(e) => {
                    if (e.target.value) {
                      addFilter(e.target.value);
                      e.target.value = '';
                    }
                  }}
                  className="w-full px-2 py-1 text-xs bg-gray-700 border border-gray-600 rounded text-white focus:outline-none focus:ring-1 focus:ring-purple-500"
                >
                  <option value="">Select column to filter...</option>
                  {availableColumns
                    .filter(col => !filters[col])
                    .map(column => (
                      <option key={column} value={column}>
                        {column}
                      </option>
                    ))}
                </select>
              </div>
            )}

            {/* Active Filter Inputs */}
            {Object.entries(filters).map(([column, value]) => (
              <div key={column} className="flex items-center gap-2">
                <div className="flex-1">
                  <label className="block text-xs font-medium text-gray-400 mb-1">
                    {column}
                  </label>
                  <input
                    type="text"
                    value={String(value)}
                    onChange={(e) => handleFilterChange(column, e.target.value)}
                    className="w-full px-2 py-1 text-xs bg-gray-700 border border-gray-600 rounded text-white placeholder-gray-400 focus:outline-none focus:ring-1 focus:ring-purple-500"
                    placeholder={`Filter by ${column}...`}
                  />
                </div>
                <button
                  onClick={() => removeFilter(column)}
                  className="mt-4 p-1 text-gray-400 hover:text-red-400 transition-colors"
                  title="Remove filter"
                >
                  <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                  </svg>
                </button>
              </div>
            ))}

            {availableColumns.length === 0 && (
              <p className="text-xs text-gray-500 italic">
                No filterable columns available. Add charts with data to enable filtering.
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

export default FilterManager;