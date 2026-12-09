import React, { useEffect, useMemo, useState } from 'react';
import { VisualizationStudio } from './VisualizationStudio';
import SimpleDashboardV2, { ChartConfig as V2ChartConfig } from '../visualize/SimpleDashboardV2';
import { useDatasets } from '../state/DatasetsContext';
import { useApp } from '../state/AppContext';
import { buildAdvancedLineSeries } from '../shared/chartUtils';

export const Visualize: React.FC = () => {
  const [dashboardMode, setDashboardMode] = useState<'studio' | 'v2'>('studio');
	const { datasets, selectedId, select, preview, isLoading } = useDatasets();
  const { requestChartFromSuggestion } = useApp();
  const { pendingSuggestion, clearPendingSuggestion } = useApp();
  const selectedDataset = datasets.find((d) => d.id === selectedId);

  // Professional (v2) dashboard state and handlers
  const [chartsV2, setChartsV2] = useState<V2ChartConfig[]>([]);

  // Auto-switch to v2 mode when a suggestion arrives
  useEffect(() => {
    if (pendingSuggestion) {
      setDashboardMode('v2');
    }
  }, [pendingSuggestion]);

  const columns = preview?.columns || [];
  const rows = preview?.data || [];

  const firstCategorical = useMemo(() => {
    const sample = rows.slice(0, 20);
    return columns.find((c) => sample.some((r: any) => typeof r?.[c] === 'string'));
  }, [columns, rows]);

  const firstNumeric = useMemo(() => {
    const sample = rows.slice(0, 20);
    return columns.find((c) => sample.some((r: any) => typeof r?.[c] === 'number'));
  }, [columns, rows]);

  // If there is a pending NL→Charts suggestion, seed a chart for it on first load of Visualize.
  useEffect(() => {
    if (!pendingSuggestion) return;

    const s = pendingSuggestion;
    // build a chart from the suggestion with proper data handling
    const type = (s.type || 'bar') as V2ChartConfig['type'];
    const title = s.title || `${type.charAt(0).toUpperCase() + type.slice(1)} Chart`;

    let data: any[] = [];
    const xCol = s.xColumn;
    const yCol = s.yColumn;

    // Validate columns exist in data
    const xColumnExists = xCol && xCol !== 'index' && columns.includes(xCol);
    const yColumnExists = yCol && yCol !== 'count' && yCol !== 'frequency' && columns.includes(yCol);

    try {
      if (!xCol || !yCol) {
        console.warn('Missing x or y column in suggestion', { xCol, yCol });
        return;
      }

      // Handle different chart types with proper data transformation
      const needsCategoryValueShape = type === 'pie' || type === 'donut' || type === 'treemap' || type === 'radar';

      if (yCol === 'count' && xColumnExists) {
        // Count aggregation for categorical columns
        const counts: Record<string, number> = {};
        rows.forEach((r: any) => {
          const k = String(r?.[xCol] ?? 'Unknown');
          counts[k] = (counts[k] || 0) + 1;
        });
        
        const sorted = Object.entries(counts)
          .sort((a, b) => b[1] - a[1])
          .slice(0, 50);
        
        // For charts that expect {category,value}, normalize shape
        if (needsCategoryValueShape) {
          data = sorted.map(([category, value]) => ({ category, value }));
        } else {
          // For other charts, use the column name
          data = sorted.map(([category, value]) => ({ [xCol]: category, count: value }));
        }
      } else if (yCol === 'frequency' && xColumnExists) {
        // Frequency/histogram for numeric columns
        const values = rows
          .map((r: any) => Number(r?.[xCol]))
          .filter((v) => !isNaN(v));
        
        if (values.length > 0) {
          const min = Math.min(...values);
          const max = Math.max(...values);
          const bins = 20;
          const binWidth = (max - min) / bins || 1;
          const binCounts: number[] = new Array(bins).fill(0);
          
          values.forEach((v) => {
            let idx = Math.floor((v - min) / binWidth);
            if (idx < 0) idx = 0;
            if (idx >= bins) idx = bins - 1;
            binCounts[idx]++;
          });
          
          data = binCounts.map((count, idx) => ({
            [xCol]: `${(min + idx * binWidth).toFixed(1)}-${(min + (idx + 1) * binWidth).toFixed(1)}`,
            frequency: count
          }));
        }
      } else if (xColumnExists && yColumnExists) {
        // Direct column mapping (numeric vs numeric, or category vs numeric)
        data = rows
          .slice(0, 500)
          .filter((r: any) => r?.[xCol] != null && r?.[yCol] != null)
          .map((r: any) => {
            if (needsCategoryValueShape) {
              return { category: String(r[xCol]), value: Number(r[yCol]) };
            }
            return { [xCol]: String(r[xCol]), [yCol]: Number(r[yCol]) };
          });
      } else if (xCol === 'index' && yColumnExists) {
        // Index-based chart (for trends/sequences)
        data = rows
          .slice(0, 500)
          .map((r: any, i: number) => ({
            index: i + 1,
            [yCol]: Number(r?.[yCol]) || 0
          }));
      } else {
        console.warn('Could not create chart data with given columns', { xCol, yCol, columns });
        return;
      }

      if (data.length === 0) {
        console.warn('No data available for chart', { xCol, yCol });
        return;
      }

      const chartConfig = { colorScheme: 'default', showLegend: true };

      const newChart: V2ChartConfig = {
        id: `suggestion-${Date.now()}`,
        type,
        title,
        data,
        config: chartConfig,
        position: { x: 0, y: 0, w: 6, h: 4 },
        status: data.length ? 'ready' : 'no_data'
      };

      setChartsV2((prev) => [newChart, ...prev]);
      clearPendingSuggestion && clearPendingSuggestion();
    } catch (error) {
      console.error('Error creating chart from suggestion:', error, { xCol, yCol, columns });
      clearPendingSuggestion && clearPendingSuggestion();
    }
  }, [pendingSuggestion, columns, rows, clearPendingSuggestion]);

  // Seed recommended charts when dataset changes and no charts exist yet
  useEffect(() => {
    if (!selectedId || chartsV2.length > 0) return;
    const seeded: V2ChartConfig[] = [];

    // 1) Categorical distribution (bar)
    if (firstCategorical) {
      // compute counts
      const counts: Record<string, number> = {};
      rows.forEach((r: any) => {
        const k = String(r?.[firstCategorical] ?? 'Unknown');
        counts[k] = (counts[k] || 0) + 1;
      });
      const data = Object.entries(counts)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 20)
        .map(([category, value]) => ({ category, value }));

      seeded.push({
        id: `chart-${Date.now()}-1`,
        type: 'bar',
        title: `${firstCategorical} Distribution`,
        data,
        config: { colorScheme: 'categorical', showLegend: true },
        position: { x: 0, y: 0, w: 6, h: 4 },
        status: data.length ? 'ready' : 'no_data'
      });
    }

    // 2) Numeric trend (line) over row index
    if (firstNumeric) {
      const baseLineData = rows.slice(0, 500).map((r: any, i: number) => ({ category: String(i + 1), value: Number(r?.[firstNumeric]) || 0 }));
      const enhanced = buildAdvancedLineSeries(baseLineData);
      seeded.push({
        id: `chart-${Date.now()}-2`,
        type: 'line',
        title: `${firstNumeric} Trend`,
        data: enhanced.data,
        config: { colorScheme: 'default', showLegend: true, seriesKeys: enhanced.seriesKeys },
        position: { x: 6, y: 0, w: 6, h: 4 },
        status: enhanced.data.length ? 'ready' : 'no_data'
      });
    }

    if (seeded.length > 0) setChartsV2(seeded);
  }, [selectedId, firstCategorical, firstNumeric, rows, chartsV2.length]);

  const handleV2Update = (chartId: string, updates: Partial<V2ChartConfig>) => {
    setChartsV2((prev) => prev.map((c) => (c.id === chartId ? { ...c, ...updates } : c)));
  };

  const handleV2Add = (type: V2ChartConfig['type']) => {
    // Create a sensible default based on available columns
    let data: any[] = [];
    let title = `New ${type.charAt(0).toUpperCase() + type.slice(1)} Chart`;
    const configExtras: Record<string, any> = {};

    if (type === 'bar' && firstCategorical) {
      const counts: Record<string, number> = {};
      rows.forEach((r: any) => {
        const k = String(r?.[firstCategorical] ?? 'Unknown');
        counts[k] = (counts[k] || 0) + 1;
      });
      data = Object.entries(counts).slice(0, 20).map(([category, value]) => ({ category, value }));
      title = `${firstCategorical} Distribution`;
    } else if (type === 'line' && firstNumeric) {
      const baseLineData = rows.slice(0, 500).map((r: any, i: number) => ({ category: String(i + 1), value: Number(r?.[firstNumeric]) || 0 }));
      const enhanced = buildAdvancedLineSeries(baseLineData);
      data = enhanced.data;
      title = `${firstNumeric} Trend`;
      configExtras.seriesKeys = enhanced.seriesKeys;
    } else if (firstNumeric) {
      // fallback for other types using the first numeric column
      data = rows.slice(0, 200).map((r: any, i: number) => ({ category: String(i + 1), value: Number(r?.[firstNumeric]) || 0 }));
    }

    // If still no data, create sample data
    if (data.length === 0) {
      data = [
        { category: 'Sample A', value: 10 },
        { category: 'Sample B', value: 25 },
        { category: 'Sample C', value: 15 },
        { category: 'Sample D', value: 30 }
      ];
      title = `${title} (Sample Data)`;
    }

    const chartConfig = { colorScheme: 'default', showLegend: true, ...configExtras };

    const newChart: V2ChartConfig = {
      id: `chart-${Date.now()}`,
      type,
      title,
      data,
      config: chartConfig,
      position: { x: 0, y: 0, w: 6, h: 4 },
      status: data.length ? 'ready' : 'no_data'
    };
    setChartsV2((prev) => [newChart, ...prev]);
  };

  const handleV2Remove = (chartId: string) => {
    setChartsV2((prev) => prev.filter((c) => c.id !== chartId));
  };

  const handleV2Layout = () => {
    // no-op simple layout placeholder
  };

  const handleV2Filters = () => {
    // filters handled inside components for now
  };

  return (
    <div className="h-full flex flex-col bg-graphite-900 text-text-main font-sans">
      {/* Header */}
      <div className="border-b border-graphite-700 bg-graphite-900/90 backdrop-blur-xl p-4 z-10 shadow-[0_6px_24px_rgba(0,0,0,0.35)]">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-lg font-bold text-white tracking-tight">Visualization Studio</h2>
          </div>

          <div className="flex items-center gap-4">
            <div className="hidden md:flex items-center gap-3 bg-graphite-900/70 p-1.5 rounded-xl border border-graphite-700">
              <label className="text-[11px] font-semibold text-text-secondary uppercase tracking-[0.35em] pl-2">Dataset</label>
              <div className="h-4 w-px bg-white/10"></div>
              <select
                aria-label="Dataset selector"
                className="bg-graphite-900 border border-graphite-700 rounded-lg px-3 py-1.5 text-xs text-white focus:outline-none focus:ring-2 focus:ring-primary/60 focus:border-primary transition-all min-w-[200px] hover:border-graphite-500 cursor-pointer"
                value={selectedId || ''}
                onChange={(e) => select(e.target.value || null)}
                disabled={isLoading || datasets.length === 0}
              >
                <option value="" disabled>{isLoading ? 'Loading…' : 'Select dataset'}</option>
                {datasets.map((d) => (
                  <option key={d.id} value={d.id}>{d.name}</option>
                ))}
              </select>
            </div>

            <div className="flex items-center gap-1 bg-graphite-900/70 rounded-xl p-1 border border-graphite-700">
              {(['studio', 'v2'] as const).map((mode) => (
                <button
                  key={mode}
                  onClick={() => setDashboardMode(mode)}
                  className={`px-4 py-1.5 text-xs font-bold uppercase tracking-wide rounded-lg transition-all ${
                    dashboardMode === mode
                      ? 'bg-primary text-white shadow-lg shadow-primary/20'
                      : 'text-text-secondary hover:text-white hover:bg-white/5'
                  }`}
                >
                  {mode === 'studio' ? 'Studio' : 'Professional'}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Dashboard Content */}
      <div className="flex-1 overflow-hidden relative">
        {dashboardMode === 'studio' && <VisualizationStudio />}
        {dashboardMode === 'v2' && (
          <SimpleDashboardV2
            datasetId={selectedId || ''}
            datasetName={selectedDataset?.name}
            charts={chartsV2}
            onChartUpdate={handleV2Update}
            onChartAdd={handleV2Add}
            onChartRemove={handleV2Remove}
            onLayoutChange={handleV2Layout}
            onFiltersChange={handleV2Filters}
            className="h-full"
          />
        )}
      </div>
    </div>
  );
};