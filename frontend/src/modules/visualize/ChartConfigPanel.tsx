import React, { useMemo, useState } from 'react';
import { ChartConfig } from './DynamicDashboard';
import { useTheme } from '../shared/design/ThemeProvider';

interface ChartConfigPanelProps {
  chart: ChartConfig;
  onUpdate: (updates: Partial<ChartConfig>) => void;
  onClose: () => void;
}

export const ChartConfigPanel: React.FC<ChartConfigPanelProps> = ({
  chart,
  onUpdate,
  onClose
}) => {
  const { theme } = useTheme();
  const [localConfig, setLocalConfig] = useState(chart.config);

  const handleConfigChange = (key: string, value: any) => {
    const newConfig = { ...localConfig, [key]: value };
    setLocalConfig(newConfig);
    onUpdate({ config: newConfig });
  };

  const colorSchemes = [
    { value: 'default', label: 'Default' },
    { value: 'gradient', label: 'Gradient' },
    { value: 'categorical', label: 'Categorical' },
    { value: 'performance', label: 'Performance' }
  ];

  const manualWidthOptions = useMemo(() => ([
    { value: 'compact', label: 'Compact (1 column)' },
    { value: 'medium', label: 'Medium (2 columns)' },
    { value: 'wide', label: 'Wide (full width)' }
  ]), []);

  const manualHeightOptions = useMemo(() => ([
    { value: 'short', label: 'Short' },
    { value: 'standard', label: 'Standard' },
    { value: 'tall', label: 'Tall' }
  ]), []);

  const handleAutoSizeToggle = (checked: boolean) => {
    handleConfigChange('autoSize', checked);
    if (!checked) {
      if (!localConfig.manualWidth) {
        handleConfigChange('manualWidth', 'medium');
      }
      if (!localConfig.manualHeight) {
        handleConfigChange('manualHeight', 'standard');
      }
    }
  };

  return (
    <div className="absolute top-0 right-0 w-80 h-full bg-gray-800 border-l border-gray-700 z-10 overflow-y-auto">
      <div className="p-4">
        {/* Header */}
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-lg font-medium text-white">Chart Configuration</h3>
          <button
            onClick={onClose}
            aria-label="Close chart configuration panel"
            className="p-1 text-gray-400 hover:text-white hover:bg-gray-700 rounded"
          >
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        {/* Chart Title */}
        <div className="mb-4">
          <label className="block text-sm font-medium text-gray-300 mb-2">
            Chart Title
          </label>
          <input
            type="text"
            value={chart.title}
            onChange={(e) => onUpdate({ title: e.target.value })}
            className="w-full px-3 py-2 bg-gray-700 border border-gray-600 rounded-md text-white placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-purple-500"
            placeholder="Enter chart title"
          />
        </div>

        {/* Chart Subtitle */}
        <div className="mb-4">
          <label className="block text-sm font-medium text-gray-300 mb-2">
            Subtitle
          </label>
          <input
            type="text"
            value={chart.subtitle || ''}
            onChange={(e) => onUpdate({ subtitle: e.target.value })}
            className="w-full px-3 py-2 bg-gray-700 border border-gray-600 rounded-md text-white placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-purple-500"
            placeholder="Enter subtitle (optional)"
          />
        </div>

        {/* Color Scheme */}
        <div className="mb-4">
          <label className="block text-sm font-medium text-gray-300 mb-2">
            Color Scheme
          </label>
          <select
            value={localConfig.colorScheme || 'default'}
            onChange={(e) => handleConfigChange('colorScheme', e.target.value)}
            aria-label="Color scheme"
            className="w-full px-3 py-2 bg-gray-700 border border-gray-600 rounded-md text-white focus:outline-none focus:ring-2 focus:ring-purple-500"
          >
            {colorSchemes.map(scheme => (
              <option key={scheme.value} value={scheme.value}>
                {scheme.label}
              </option>
            ))}
          </select>
        </div>

        {/* Show Legend */}
        <div className="mb-4">
          <label className="flex items-center">
            <input
              type="checkbox"
              checked={localConfig.showLegend !== false}
              onChange={(e) => handleConfigChange('showLegend', e.target.checked)}
              className="mr-2 rounded border-gray-600 bg-gray-700 text-purple-600 focus:ring-purple-500"
            />
            <span className="text-sm text-gray-300">Show Legend</span>
          </label>
        </div>

        {/* Auto Size Toggle */}
        <div className="mb-4">
          <label className="flex items-start gap-2">
            <input
              type="checkbox"
              checked={localConfig.autoSize !== false}
              onChange={(e) => handleAutoSizeToggle(e.target.checked)}
              className="mt-1 rounded border-gray-600 bg-gray-700 text-purple-600 focus:ring-purple-500"
            />
            <div>
              <span className="text-sm text-gray-300">Auto size based on data volume</span>
              <p className="text-xs text-gray-500 mt-1">
                Disable to manually control the chart&apos;s width and height without automatic stretching.
              </p>
            </div>
          </label>
        </div>

        {localConfig.autoSize === false && (
          <div className="space-y-4 mb-4">
            <div>
              <label className="block text-sm font-medium text-gray-300 mb-2">
                Manual Width
              </label>
              <select
                value={localConfig.manualWidth || 'compact'}
                onChange={(e) => handleConfigChange('manualWidth', e.target.value)}
                aria-label="Manual width"
                className="w-full px-3 py-2 bg-gray-700 border border-gray-600 rounded-md text-white focus:outline-none focus:ring-2 focus:ring-purple-500"
              >
                {manualWidthOptions.map(option => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-sm font-medium text-gray-300 mb-2">
                Manual Height
              </label>
              <select
                value={localConfig.manualHeight || 'standard'}
                onChange={(e) => handleConfigChange('manualHeight', e.target.value)}
                aria-label="Manual height"
                className="w-full px-3 py-2 bg-gray-700 border border-gray-600 rounded-md text-white focus:outline-none focus:ring-2 focus:ring-purple-500"
              >
                {manualHeightOptions.map(option => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </div>
          </div>
        )}

        {/* X Axis */}
        <div className="mb-4">
          <label className="block text-sm font-medium text-gray-300 mb-2">
            X Axis Column
          </label>
          <input
            type="text"
            value={localConfig.xAxis || ''}
            onChange={(e) => handleConfigChange('xAxis', e.target.value)}
            className="w-full px-3 py-2 bg-gray-700 border border-gray-600 rounded-md text-white placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-purple-500"
            placeholder="Column name for X axis"
          />
        </div>

        {/* Y Axis */}
        <div className="mb-4">
          <label className="block text-sm font-medium text-gray-300 mb-2">
            Y Axis Column
          </label>
          <input
            type="text"
            value={localConfig.yAxis || ''}
            onChange={(e) => handleConfigChange('yAxis', e.target.value)}
            className="w-full px-3 py-2 bg-gray-700 border border-gray-600 rounded-md text-white placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-purple-500"
            placeholder="Column name for Y axis"
          />
        </div>

        {/* Group By */}
        <div className="mb-4">
          <label className="block text-sm font-medium text-gray-300 mb-2">
            Group By Column
          </label>
          <input
            type="text"
            value={localConfig.groupBy || ''}
            onChange={(e) => handleConfigChange('groupBy', e.target.value)}
            className="w-full px-3 py-2 bg-gray-700 border border-gray-600 rounded-md text-white placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-purple-500"
            placeholder="Column name for grouping (optional)"
          />
        </div>

        {/* Interactions */}
        <div className="mb-4">
          <h4 className="text-sm font-medium text-gray-300 mb-2">Interactions</h4>
          
          <label className="flex items-center mb-2">
            <input
              type="checkbox"
              checked={chart.interactions?.crossFilter || false}
              onChange={(e) => onUpdate({ 
                interactions: { 
                  crossFilter: e.target.checked,
                  drillDown: chart.interactions?.drillDown || false,
                  clickToFilter: chart.interactions?.clickToFilter || false
                } 
              })}
              className="mr-2 rounded border-gray-600 bg-gray-700 text-purple-600 focus:ring-purple-500"
            />
            <span className="text-sm text-gray-300">Enable Cross-filtering</span>
          </label>

          <label className="flex items-center mb-2">
            <input
              type="checkbox"
              checked={chart.interactions?.clickToFilter || false}
              onChange={(e) => onUpdate({ 
                interactions: { 
                  crossFilter: chart.interactions?.crossFilter || false,
                  drillDown: chart.interactions?.drillDown || false,
                  clickToFilter: e.target.checked
                } 
              })}
              className="mr-2 rounded border-gray-600 bg-gray-700 text-purple-600 focus:ring-purple-500"
            />
            <span className="text-sm text-gray-300">Click to Filter</span>
          </label>

          <label className="flex items-center">
            <input
              type="checkbox"
              checked={chart.interactions?.drillDown || false}
              onChange={(e) => onUpdate({ 
                interactions: { 
                  crossFilter: chart.interactions?.crossFilter || false,
                  drillDown: e.target.checked,
                  clickToFilter: chart.interactions?.clickToFilter || false
                } 
              })}
              className="mr-2 rounded border-gray-600 bg-gray-700 text-purple-600 focus:ring-purple-500"
            />
            <span className="text-sm text-gray-300">Enable Drill-down</span>
          </label>
        </div>
      </div>
    </div>
  );
};

export default ChartConfigPanel;