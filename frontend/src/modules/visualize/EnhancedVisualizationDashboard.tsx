import React, { useEffect, useMemo, useState } from 'react';
import { DynamicDashboard, ChartConfig } from './DynamicDashboard';
import { useDatasets } from '../state/DatasetsContext';
import { buildAdvancedLineSeries } from '../shared/chartUtils';

interface EnhancedVisualizationDashboardProps {
  datasetId: string;
  className?: string;
}

export const EnhancedVisualizationDashboard: React.FC<EnhancedVisualizationDashboardProps> = ({
  datasetId,
  className = ''
}) => {
  const [charts, setCharts] = useState<ChartConfig[]>([]);
  const [loading, setLoading] = useState(false);
  const { selectedId, preview, select } = useDatasets();
  // Ensure the global selected dataset matches the prop for consistent preview data
  useEffect(() => {
    if (datasetId && selectedId !== datasetId) {
      select(datasetId);
    }
  }, [datasetId, selectedId, select]);

  // Reset charts when dataset changes to avoid mixing data
  useEffect(() => {
    setCharts([]);
  }, [datasetId]);

  const rows = preview?.data || [];
  const columns = preview?.columns || [];

  const firstNumeric = useMemo(() => {
    const sample = rows.slice(0, 20);
    return columns.find((c) => sample.some((r: any) => typeof r?.[c] === 'number'));
  }, [columns, rows]);

  const firstCategorical = useMemo(() => {
    const sample = rows.slice(0, 20);
    return columns.find((c) => sample.some((r: any) => typeof r?.[c] === 'string'));
  }, [columns, rows]);

  // Simple linear regression forecast for next k points
  const buildForecastSeries = (values: number[], k: number) => {
    const n = values.length;
    if (n < 2) return [];
    let sumX = 0, sumY = 0, sumXY = 0, sumXX = 0;
    for (let i = 0; i < n; i++) {
      const x = i + 1;
      const y = values[i];
      sumX += x; sumY += y; sumXY += x * y; sumXX += x * x;
    }
    const denom = n * sumXX - sumX * sumX;
    if (denom === 0) return [];
    const slope = (n * sumXY - sumX * sumY) / denom;
    const intercept = (sumY - slope * sumX) / n;
    const forecast: number[] = [];
    for (let j = 1; j <= k; j++) {
      const x = n + j;
      forecast.push(intercept + slope * x);
    }
    return forecast;
  };

  // Initialize charts from real dataset preview
  useEffect(() => {
    if (!datasetId) return;
    if (!rows || rows.length === 0 || charts.length > 0) return;

    const seeded: ChartConfig[] = [];

    if (firstCategorical) {
      const counts: Record<string, number> = {};
      rows.forEach((r: any) => {
        const k = String(r?.[firstCategorical] ?? 'Unknown');
        counts[k] = (counts[k] || 0) + 1;
      });
      const dataBar = Object.entries(counts)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 20)
        .map(([category, value]) => ({ category, value }));
      seeded.push({
        id: `enh-${Date.now()}-bar`,
        type: 'bar',
        title: `${firstCategorical} Distribution`,
        subtitle: 'Frequency by category',
        data: dataBar,
        config: { colorScheme: 'categorical', showLegend: true },
        position: { x: 0, y: 0, w: 12, h: 5 },
        status: dataBar.length ? 'ready' : 'no_data',
        interactions: { crossFilter: true, drillDown: false, clickToFilter: true }
      });
    }

    if (firstNumeric) {
      const actualPoints = rows.slice(0, 500).map((r: any, i: number) => ({
        category: String(i + 1),
        value: Number(r?.[firstNumeric]) || 0
      }));
      const enhancedActual = buildAdvancedLineSeries(actualPoints);
      const baseValues = actualPoints.map((point) => point.value);
      const forecast = buildForecastSeries(baseValues, 12);

      const dataLine = [
        ...enhancedActual.data.map((point) => ({ ...point, forecast: null })),
        ...forecast.map((v, i) => ({
          category: `t+${i + 1}`,
          value: null as any,
          forecast: v,
          movingAverage: null,
          cumulativeAverage: null,
          trendline: null
        }))
      ];

      seeded.push({
        id: `enh-${Date.now()}-line`,
        type: 'line',
        title: `${firstNumeric} Trend & Forecast`,
        subtitle: 'Linear forecast (next 12)',
        data: dataLine,
        config: { colorScheme: 'gradient', showLegend: true, seriesKeys: enhancedActual.seriesKeys },
        position: { x: 0, y: 5, w: 12, h: 6 },
        status: dataLine.length ? 'ready' : 'no_data',
        interactions: { crossFilter: false, drillDown: false, clickToFilter: false }
      });
    }

    if (seeded.length) setCharts(seeded);
  }, [datasetId, selectedId, rows, columns, firstCategorical, firstNumeric, charts.length]);

  const handleChartUpdate = (chartId: string, updates: Partial<ChartConfig>) => {
    setCharts(prevCharts => 
      prevCharts.map(chart => 
        chart.id === chartId ? { ...chart, ...updates } : chart
      )
    );
  };

  const handleChartAdd = (type: ChartConfig['type']) => {
    const configExtras: Record<string, any> = {};
    let sampleData = [
      { category: 'Sample A', value: Math.random() * 100 },
      { category: 'Sample B', value: Math.random() * 100 },
      { category: 'Sample C', value: Math.random() * 100 }
    ];

    if (type === 'line') {
      const enhanced = buildAdvancedLineSeries(sampleData as any);
      sampleData = enhanced.data;
      configExtras.seriesKeys = enhanced.seriesKeys;
    }

    const newChart: ChartConfig = {
      id: `chart-${Date.now()}`,
      type,
      title: `New ${type.charAt(0).toUpperCase() + type.slice(1)} Chart`,
      data: sampleData,
      config: {
        colorScheme: 'default',
        showLegend: true,
        ...configExtras
      },
      position: { x: 0, y: 0, w: 6, h: 4 },
      status: 'ready',
      interactions: {
        crossFilter: false,
        drillDown: false,
        clickToFilter: false
      }
    };

    setCharts(prevCharts => [...prevCharts, newChart]);
  };

  const handleChartRemove = (chartId: string) => {
    setCharts(prevCharts => prevCharts.filter(chart => chart.id !== chartId));
  };

  const handleLayoutChange = (layout: any[]) => {
    // Handle layout changes if needed
    console.log('Layout changed:', layout);
  };

  const handleFiltersChange = (filters: Record<string, any>) => {
    // Handle global filters
    console.log('Filters changed:', filters);
  };

  if (!datasetId) {
    return (
      <div className={`flex items-center justify-center h-full ${className}`}>
        <div className="text-center">
          <div className="w-16 h-16 bg-gray-700 rounded-full flex items-center justify-center mx-auto mb-4">
            <svg className="w-8 h-8 text-gray-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" />
            </svg>
          </div>
          <h3 className="text-lg font-medium text-white mb-2">No Dataset Selected</h3>
          <p className="text-sm text-gray-400">Select a dataset to start creating visualizations</p>
        </div>
      </div>
    );
  }

  return (
    <DynamicDashboard
      datasetId={datasetId}
      charts={charts}
      onChartUpdate={handleChartUpdate}
      onChartAdd={handleChartAdd}
      onChartRemove={handleChartRemove}
      onLayoutChange={handleLayoutChange}
      onFiltersChange={handleFiltersChange}
      className={className}
    />
  );
};

export default EnhancedVisualizationDashboard;