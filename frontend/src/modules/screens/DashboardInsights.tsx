import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  Download,
  Filter,
  Layers,
  Play,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell as RechartsCell,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import toast from 'react-hot-toast';
import {
  analyzeDashboardFilter,
  batchAnalyzeDashboard,
  BatchDashboardInsightsResponse,
  DashboardFilterCombo,
  DashboardFiltersMetadata,
  DashboardInsightResult,
  getDashboardFilters,
  MetricComparison,
} from '../services/api';
import { useDatasets } from '../state/DatasetsContext';

const METRIC_ORDER = [
  'Total Production',
  'Total Revenue',
  'Defect Rate',
  'Production Efficiency',
  'Supplier Performance',
];

const HEALTH_BADGE_STYLES: Record<string, string> = {
  healthy: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
  watch: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
  critical: 'bg-rose-500/15 text-rose-300 border-rose-500/30',
  incomplete: 'bg-sky-500/15 text-sky-300 border-sky-500/30',
  missing: 'bg-gray-500/15 text-gray-300 border-gray-500/30',
};

const OUTCOME_BADGE_STYLES: Record<string, string> = {
  improvement: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
  concern: 'bg-rose-500/15 text-rose-300 border-rose-500/30',
  stable: 'bg-slate-500/15 text-slate-300 border-slate-500/30',
  incomplete: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
};

const PRESET_SCENARIOS: Array<{ label: string; combo: DashboardFilterCombo }> = [
  {
    label: 'Strong Growth (Summer · Cell A · India · Supplier 1)',
    combo: { Season: 'Summer', Cell: 'Cell A', Country: 'India', Supplier: 'Supplier 1' },
  },
  {
    label: 'Defect Spike Alert (Summer · Cell A · India · Supplier 2)',
    combo: { Season: 'Summer', Cell: 'Cell A', Country: 'India', Supplier: 'Supplier 2' },
  },
  {
    label: 'Invalid/Dirty Data Demo (Summer · Cell A · USA · Supplier 2)',
    combo: { Season: 'Summer', Cell: 'Cell A', Country: 'USA', Supplier: 'Supplier 2' },
  },
  {
    label: 'Missing Historical Demo (Summer · Cell B · India · Supplier 1)',
    combo: { Season: 'Summer', Cell: 'Cell B', Country: 'India', Supplier: 'Supplier 1' },
  },
];

export const DashboardInsights: React.FC = () => {
  const { datasets } = useDatasets();
  const [selectedDatasetId, setSelectedDatasetId] = useState<string>('');
  const [mode, setMode] = useState<'single' | 'batch'>('single');
  const [useLlm, setUseLlm] = useState<boolean>(true);

  const [metadata, setMetadata] = useState<DashboardFiltersMetadata | null>(null);
  const [season, setSeason] = useState<string>('Summer');
  const [cell, setCell] = useState<string>('Cell A');
  const [country, setCountry] = useState<string>('India');
  const [supplier, setSupplier] = useState<string>('Supplier 1');

  const [singleResult, setSingleResult] = useState<DashboardInsightResult | null>(null);
  const [loadingSingle, setLoadingSingle] = useState<boolean>(false);

  const [selectedBatchKeys, setSelectedBatchKeys] = useState<Set<string>>(new Set());
  const [batchResult, setBatchResult] = useState<BatchDashboardInsightsResponse | null>(null);
  const [loadingBatch, setLoadingBatch] = useState<boolean>(false);
  const [expandedBatchKey, setExpandedBatchKey] = useState<string | null>(null);

  const comboKey = (c: DashboardFilterCombo) =>
    `${c.Season} | ${c.Cell} | ${c.Country} | ${c.Supplier}`;

  // Load filter metadata when dataset changes
  useEffect(() => {
    let active = true;
    const loadMeta = async () => {
      try {
        const meta = await getDashboardFilters(selectedDatasetId || undefined);
        if (!active) return;
        setMetadata(meta);
        if (meta.combinations.length > 0) {
          const defaultCombo =
            meta.combinations.find(
              (c) =>
                c.Season === 'Summer' &&
                c.Cell === 'Cell A' &&
                c.Country === 'India' &&
                c.Supplier === 'Supplier 1'
            ) || meta.combinations[0];
          setSeason(defaultCombo.Season);
          setCell(defaultCombo.Cell);
          setCountry(defaultCombo.Country);
          setSupplier(defaultCombo.Supplier);
          setSelectedBatchKeys(new Set(meta.combinations.map(comboKey)));
        }
      } catch (err: any) {
        if (!active) return;
        const msg = err?.response?.data?.detail || err?.message || 'Failed to load dashboard filters';
        toast.error(msg);
      }
    };
    loadMeta();
    return () => {
      active = false;
    };
  }, [selectedDatasetId]);

  const runSingleAnalysis = async (override?: DashboardFilterCombo) => {
    const s = override?.Season ?? season;
    const cl = override?.Cell ?? cell;
    const co = override?.Country ?? country;
    const sup = override?.Supplier ?? supplier;

    if (override) {
      setSeason(s);
      setCell(cl);
      setCountry(co);
      setSupplier(sup);
    }

    setLoadingSingle(true);
    try {
      const res = await analyzeDashboardFilter({
        season: s,
        cell: cl,
        country: co,
        supplier: sup,
        dataset_id: selectedDatasetId || undefined,
        use_llm: useLlm,
      });
      setSingleResult(res);
    } catch (err: any) {
      toast.error(err?.response?.data?.detail || 'Failed to generate dashboard insights');
    } finally {
      setLoadingSingle(false);
    }
  };

  // Auto-run initial analysis once metadata loads
  useEffect(() => {
    if (metadata && metadata.combinations.length > 0 && !singleResult) {
      runSingleAnalysis();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [metadata]);

  const runBatchAnalysis = async () => {
    if (!metadata) return;
    const chosen = metadata.combinations.filter((c) => selectedBatchKeys.has(comboKey(c)));
    if (chosen.length === 0) {
      toast.error('Select at least one filter combination for batch processing.');
      return;
    }

    setLoadingBatch(true);
    try {
      const res = await batchAnalyzeDashboard({
        filter_combinations: chosen,
        dataset_id: selectedDatasetId || undefined,
        use_llm: false,
        export_outputs: true,
      });
      setBatchResult(res);
      if (res.results.length > 0) {
        setExpandedBatchKey(res.results[0].filter_key);
      }
      toast.success(`Processed ${res.batch_metadata.total_processed} filter combinations`);
    } catch (err: any) {
      toast.error(err?.response?.data?.detail || 'Batch processing failed');
    } finally {
      setLoadingBatch(false);
    }
  };

  const chartData = useMemo(() => {
    if (!singleResult?.comparisons) return [];
    return METRIC_ORDER.map((metricName) => {
      const comp = singleResult.comparisons[metricName];
      return {
        metric: metricName.replace('Production ', '').replace('Supplier ', 'Supp. '),
        fullMetric: metricName,
        pctChange: comp?.percent_change ?? 0,
        outcome: comp?.outcome ?? 'incomplete',
        currentFormatted: comp?.current_formatted ?? 'N/A',
        previousFormatted: comp?.previous_formatted ?? 'N/A',
      };
    });
  }, [singleResult]);

  const downloadBatchJson = () => {
    if (!batchResult) return;
    const blob = new Blob([JSON.stringify(batchResult, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'dashboard_batch_insights.json';
    a.click();
    URL.revokeObjectURL(url);
  };

  const downloadBatchCsv = () => {
    if (!batchResult) return;
    const headers = [
      'Filter Key',
      'Season',
      'Cell',
      'Country',
      'Supplier',
      'Health Status',
      'Health Score',
      'Total Production Delta %',
      'Total Revenue Delta %',
      'Defect Rate Delta %',
      'Efficiency Delta %',
      'Supplier Perf Delta %',
      'Data Quality Issues',
      'Executive Summary',
    ];
    const escapeCsv = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const rows = batchResult.results.map((r) => [
      r.filter_key,
      r.filters.Season,
      r.filters.Cell,
      r.filters.Country,
      r.filters.Supplier,
      r.health_status,
      r.health_score,
      r.comparisons['Total Production']?.percent_change ?? '',
      r.comparisons['Total Revenue']?.percent_change ?? '',
      r.comparisons['Defect Rate']?.percent_change ?? '',
      r.comparisons['Production Efficiency']?.percent_change ?? '',
      r.comparisons['Supplier Performance']?.percent_change ?? '',
      r.data_quality_issues.length,
      r.insights.executive_summary,
    ]);
    const csv = [headers.map(escapeCsv).join(','), ...rows.map((row) => row.map(escapeCsv).join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'dashboard_batch_insights.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  const toggleBatchKey = (key: string) => {
    setSelectedBatchKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  return (
    <div className="h-full overflow-y-auto bg-[#121212] text-gray-100 p-6 space-y-6">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 border-b border-white/10 pb-5">
        <div>
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-cyan-500/15 border border-cyan-500/30 flex items-center justify-center text-cyan-300">
              <Sparkles className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-xl font-bold text-white tracking-tight">
                AI Dashboard Insights & Historical Comparison
              </h1>
              <p className="text-xs text-gray-400">
                Compare Current vs. Previous metrics across Season, Cell, Country & Supplier filters with data quality checks & hallucination verification.
              </p>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={selectedDatasetId}
            onChange={(e) => {
              setSelectedDatasetId(e.target.value);
              setSingleResult(null);
              setBatchResult(null);
            }}
            className="bg-[#1E1E1E] border border-white/15 rounded-lg px-3 py-1.5 text-xs text-gray-200 focus:outline-none focus:border-cyan-400"
            title="Select dataset source"
          >
            <option value="">Bundled Sample (dashboard_data.csv)</option>
            {datasets.map((ds) => (
              <option key={ds.id} value={ds.id}>
                {ds.name} ({ds.rows} rows)
              </option>
            ))}
          </select>

          <div className="inline-flex rounded-lg bg-[#1E1E1E] border border-white/10 p-0.5">
            <button
              onClick={() => setMode('single')}
              className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors flex items-center gap-1.5 ${
                mode === 'single' ? 'bg-white text-black' : 'text-gray-400 hover:text-white'
              }`}
            >
              <Filter className="w-3.5 h-3.5" />
              Single Filter
            </button>
            <button
              onClick={() => setMode('batch')}
              className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors flex items-center gap-1.5 ${
                mode === 'batch' ? 'bg-white text-black' : 'text-gray-400 hover:text-white'
              }`}
            >
              <Layers className="w-3.5 h-3.5" />
              Batch Processor ({metadata?.total_combinations ?? 0})
            </button>
          </div>
        </div>
      </div>

      {mode === 'single' ? (
        <div className="space-y-6">
          {/* Filter Controls + Presets */}
          <div className="rounded-xl bg-[#1A1A1A] border border-white/10 p-4 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 items-end">
              <div>
                <label className="block text-[11px] uppercase tracking-wider text-gray-400 mb-1">
                  Season
                </label>
                <select
                  value={season}
                  onChange={(e) => setSeason(e.target.value)}
                  className="w-full bg-[#121212] border border-white/15 rounded-lg px-3 py-2 text-sm text-white"
                >
                  {(metadata?.filter_options.Season || ['Summer', 'Winter']).map((v) => (
                    <option key={v} value={v}>
                      {v}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] uppercase tracking-wider text-gray-400 mb-1">
                  Cell
                </label>
                <select
                  value={cell}
                  onChange={(e) => setCell(e.target.value)}
                  className="w-full bg-[#121212] border border-white/15 rounded-lg px-3 py-2 text-sm text-white"
                >
                  {(metadata?.filter_options.Cell || ['Cell A', 'Cell B']).map((v) => (
                    <option key={v} value={v}>
                      {v}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] uppercase tracking-wider text-gray-400 mb-1">
                  Country
                </label>
                <select
                  value={country}
                  onChange={(e) => setCountry(e.target.value)}
                  className="w-full bg-[#121212] border border-white/15 rounded-lg px-3 py-2 text-sm text-white"
                >
                  {(metadata?.filter_options.Country || ['India', 'USA']).map((v) => (
                    <option key={v} value={v}>
                      {v}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] uppercase tracking-wider text-gray-400 mb-1">
                  Supplier
                </label>
                <select
                  value={supplier}
                  onChange={(e) => setSupplier(e.target.value)}
                  className="w-full bg-[#121212] border border-white/15 rounded-lg px-3 py-2 text-sm text-white"
                >
                  {(metadata?.filter_options.Supplier || ['Supplier 1', 'Supplier 2']).map((v) => (
                    <option key={v} value={v}>
                      {v}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => runSingleAnalysis()}
                  disabled={loadingSingle}
                  className="flex-1 bg-cyan-500 hover:bg-cyan-400 disabled:opacity-50 text-black font-semibold text-sm py-2 px-4 rounded-lg flex items-center justify-center gap-2 transition-colors"
                >
                  {loadingSingle ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Play className="w-4 h-4" />}
                  Generate Insights
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-white/5">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] text-gray-400 mr-1">Quick Scenarios:</span>
                {PRESET_SCENARIOS.map((preset) => (
                  <button
                    key={preset.label}
                    onClick={() => runSingleAnalysis(preset.combo)}
                    className="text-[11px] px-2.5 py-1 rounded-md bg-[#252525] hover:bg-[#303030] border border-white/10 text-gray-300 transition-colors"
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
              <label className="inline-flex items-center gap-2 text-xs text-gray-400 cursor-pointer">
                <input
                  type="checkbox"
                  checked={useLlm}
                  onChange={(e) => setUseLlm(e.target.checked)}
                  className="rounded border-white/20 bg-[#121212]"
                />
                Use LLM narrative (with factuality guardrails)
              </label>
            </div>
          </div>

          {singleResult && (
            <>
              {/* Filter Binding & Verification Banner */}
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-[#1A1A1A] border border-white/10 px-4 py-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs text-gray-400">Active Filter Key:</span>
                  <span className="px-2.5 py-1 rounded-md bg-cyan-500/15 border border-cyan-500/30 text-cyan-200 text-xs font-mono">
                    {singleResult.filter_key}
                  </span>
                  <span
                    className={`px-2.5 py-1 rounded-md border text-xs font-semibold uppercase ${
                      HEALTH_BADGE_STYLES[singleResult.health_status] || HEALTH_BADGE_STYLES.missing
                    }`}
                  >
                    {singleResult.health_status} ({singleResult.health_score}/100)
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-xs">
                    <ShieldCheck className="w-3.5 h-3.5" />
                    {singleResult.verification.mode}
                  </span>
                </div>
              </div>

              {/* 5 KPI Cards */}
              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-5 gap-3">
                {METRIC_ORDER.map((metricName) => {
                  const comp: MetricComparison | undefined = singleResult.comparisons[metricName];
                  if (!comp) return null;
                  return (
                    <div
                      key={metricName}
                      className="rounded-xl bg-[#1A1A1A] border border-white/10 p-4 flex flex-col justify-between space-y-3"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <span className="text-xs font-medium text-gray-300">{metricName}</span>
                        <span
                          className={`text-[10px] px-2 py-0.5 rounded border uppercase font-semibold ${
                            OUTCOME_BADGE_STYLES[comp.outcome]
                          }`}
                        >
                          {comp.outcome}
                        </span>
                      </div>
                      <div>
                        <div className="text-xl font-bold text-white">{comp.current_formatted}</div>
                        <div className="text-[11px] text-gray-400 mt-0.5">
                          Previous: <span className="text-gray-300">{comp.previous_formatted}</span>
                        </div>
                      </div>
                      <div className="pt-2 border-t border-white/5 flex items-center justify-between text-xs">
                        <span
                          className={`font-medium flex items-center gap-1 ${
                            comp.outcome === 'improvement'
                              ? 'text-emerald-300'
                              : comp.outcome === 'concern'
                              ? 'text-rose-300'
                              : 'text-gray-400'
                          }`}
                        >
                          {comp.direction === 'increased' && <TrendingUp className="w-3.5 h-3.5" />}
                          {comp.direction === 'decreased' && <TrendingDown className="w-3.5 h-3.5" />}
                          {comp.delta_formatted}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Main Insights + Chart Grid */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                {/* Insights Column */}
                <div className="lg:col-span-7 space-y-4">
                  <div className="rounded-xl bg-[#1A1A1A] border border-white/10 p-5 space-y-4">
                    <div className="flex items-center justify-between">
                      <h2 className="text-sm font-semibold text-white flex items-center gap-2">
                        <Sparkles className="w-4 h-4 text-cyan-400" />
                        AI-Powered Executive Insights
                      </h2>
                      <span className="text-[11px] text-gray-400">Provider: {singleResult.provider}</span>
                    </div>

                    <div className="p-3.5 rounded-lg bg-[#121212] border border-cyan-500/20 text-sm text-gray-100 leading-relaxed">
                      {singleResult.insights.ai_narrative}
                    </div>

                    {singleResult.patterns.length > 0 && (
                      <div className="space-y-2">
                        <h3 className="text-xs font-semibold uppercase tracking-wider text-gray-400">
                          Detected Cross-Metric Patterns
                        </h3>
                        {singleResult.patterns.map((p, i) => (
                          <div
                            key={i}
                            className={`p-3 rounded-lg border text-xs ${
                              p.severity === 'critical'
                                ? 'bg-rose-500/10 border-rose-500/30 text-rose-200'
                                : p.severity === 'warning'
                                ? 'bg-amber-500/10 border-amber-500/30 text-amber-200'
                                : 'bg-emerald-500/10 border-emerald-500/30 text-emerald-200'
                            }`}
                          >
                            <div className="font-semibold mb-0.5">{p.pattern}</div>
                            <div className="opacity-90">{p.detail}</div>
                          </div>
                        ))}
                      </div>
                    )}

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      <div className="p-3.5 rounded-lg bg-[#121212] border border-white/10">
                        <h3 className="text-xs font-semibold text-emerald-300 mb-2 flex items-center gap-1.5">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Improvements
                        </h3>
                        {singleResult.insights.improvements.length > 0 ? (
                          <ul className="space-y-1.5 text-xs text-gray-300 list-disc list-inside">
                            {singleResult.insights.improvements.map((item, idx) => (
                              <li key={idx}>{item}</li>
                            ))}
                          </ul>
                        ) : (
                          <p className="text-xs text-gray-500">No significant metric improvements detected.</p>
                        )}
                      </div>

                      <div className="p-3.5 rounded-lg bg-[#121212] border border-white/10">
                        <h3 className="text-xs font-semibold text-rose-300 mb-2 flex items-center gap-1.5">
                          <AlertTriangle className="w-3.5 h-3.5" />
                          Operational Concerns
                        </h3>
                        {singleResult.insights.concerns.length > 0 ? (
                          <ul className="space-y-1.5 text-xs text-gray-300 list-disc list-inside">
                            {singleResult.insights.concerns.map((item, idx) => (
                              <li key={idx}>{item}</li>
                            ))}
                          </ul>
                        ) : (
                          <p className="text-xs text-gray-500">No operational regressions detected.</p>
                        )}
                      </div>
                    </div>

                    {singleResult.insights.recommended_actions.length > 0 && (
                      <div className="p-3.5 rounded-lg bg-[#121212] border border-white/10">
                        <h3 className="text-xs font-semibold text-cyan-300 mb-2">
                          Recommended Business Actions
                        </h3>
                        <ul className="space-y-1.5 text-xs text-gray-300 list-disc list-inside">
                          {singleResult.insights.recommended_actions.map((act, idx) => (
                            <li key={idx}>{act}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                </div>

                {/* Chart + Data Quality + Verification Column */}
                <div className="lg:col-span-5 space-y-4">
                  <div className="rounded-xl bg-[#1A1A1A] border border-white/10 p-4">
                    <h2 className="text-sm font-semibold text-white mb-3 flex items-center gap-2">
                      <BarChart3 className="w-4 h-4 text-cyan-400" />
                      Relative Change vs. Previous Period (%)
                    </h2>
                    <div className="h-56 w-full">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={chartData} margin={{ top: 10, right: 12, left: -12, bottom: 10 }}>
                          <CartesianGrid strokeDasharray="3 3" stroke="#2c2c2c" />
                          <XAxis dataKey="metric" tick={{ fill: '#9ca3af', fontSize: 11 }} />
                          <YAxis tick={{ fill: '#9ca3af', fontSize: 11 }} unit="%" />
                          <ReferenceLine y={0} stroke="#6b7280" />
                          <Tooltip
                            contentStyle={{
                              backgroundColor: '#18181b',
                              border: '1px solid rgba(255,255,255,0.12)',
                              borderRadius: '8px',
                              fontSize: '12px',
                            }}
                            formatter={(val: any, _name: any, props: any) => [
                              `${Number(val).toFixed(1)}% (${props.payload.previousFormatted} → ${props.payload.currentFormatted})`,
                              props.payload.fullMetric,
                            ]}
                          />
                          <Bar dataKey="pctChange" radius={[4, 4, 0, 0]}>
                            {chartData.map((entry, idx) => (
                              <RechartsCell
                                key={idx}
                                fill={
                                  entry.outcome === 'improvement'
                                    ? '#10b981'
                                    : entry.outcome === 'concern'
                                    ? '#f43f5e'
                                    : '#64748b'
                                }
                              />
                            ))}
                          </Bar>
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  </div>

                  {/* Data Quality Alerts */}
                  <div className="rounded-xl bg-[#1A1A1A] border border-white/10 p-4 space-y-2.5">
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-gray-300 flex items-center gap-1.5">
                      <Activity className="w-3.5 h-3.5 text-amber-400" />
                      Data Quality & Validation Log ({singleResult.data_quality_issues.length})
                    </h3>
                    {singleResult.data_quality_issues.length > 0 ? (
                      <div className="space-y-1.5 max-h-40 overflow-y-auto pr-1">
                        {singleResult.data_quality_issues.map((issue, idx) => (
                          <div
                            key={idx}
                            className="p-2 rounded bg-amber-500/10 border border-amber-500/20 text-[11px] text-amber-200"
                          >
                            <span className="font-mono uppercase text-[10px] mr-1.5 text-amber-300">
                              [{issue.type}]
                            </span>
                            {issue.message}
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="text-xs text-emerald-300/90">
                        All Current and Previous metrics passed range and type validation.
                      </p>
                    )}
                  </div>

                  {/* Verification Guardrails */}
                  <div className="rounded-xl bg-[#1A1A1A] border border-white/10 p-4 space-y-2">
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-gray-300 flex items-center gap-1.5">
                      <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
                      AI Factuality Verification Checks
                    </h3>
                    <div className="space-y-1.5">
                      {singleResult.verification.checks.map((chk, idx) => (
                        <div
                          key={idx}
                          className="flex items-start gap-2 text-[11px] p-2 rounded bg-[#121212] border border-white/5"
                        >
                          <CheckCircle2
                            className={`w-3.5 h-3.5 shrink-0 mt-0.5 ${
                              chk.passed ? 'text-emerald-400' : 'text-rose-400'
                            }`}
                          />
                          <div>
                            <div className="font-semibold text-gray-200">{chk.check}</div>
                            <div className="text-gray-400">{chk.detail}</div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            </>
          )}
        </div>
      ) : (
        /* Batch Processing Mode */
        <div className="space-y-5">
          <div className="rounded-xl bg-[#1A1A1A] border border-white/10 p-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-white">
                  Select Filter Combinations for Batch Processing
                </h2>
                <p className="text-xs text-gray-400">
                  Selected {selectedBatchKeys.size} of {metadata?.combinations.length ?? 0} combinations
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  onClick={() =>
                    metadata && setSelectedBatchKeys(new Set(metadata.combinations.map(comboKey)))
                  }
                  className="px-2.5 py-1.5 rounded-lg bg-[#252525] hover:bg-[#303030] border border-white/10 text-xs text-gray-200"
                >
                  Select All
                </button>
                <button
                  onClick={() =>
                    metadata &&
                    setSelectedBatchKeys(new Set(metadata.combinations.slice(0, 3).map(comboKey)))
                  }
                  className="px-2.5 py-1.5 rounded-lg bg-[#252525] hover:bg-[#303030] border border-white/10 text-xs text-gray-200"
                >
                  Select 3 Sample Combos
                </button>
                <button
                  onClick={() => setSelectedBatchKeys(new Set())}
                  className="px-2.5 py-1.5 rounded-lg bg-[#252525] hover:bg-[#303030] border border-white/10 text-xs text-gray-400"
                >
                  Clear
                </button>
                <button
                  onClick={runBatchAnalysis}
                  disabled={loadingBatch}
                  className="px-4 py-1.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 disabled:opacity-50 text-black font-semibold text-xs flex items-center gap-1.5"
                >
                  {loadingBatch ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5" />}
                  Run Batch Insights
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 max-h-48 overflow-y-auto pr-1">
              {metadata?.combinations.map((c) => {
                const k = comboKey(c);
                const checked = selectedBatchKeys.has(k);
                return (
                  <label
                    key={k}
                    className={`flex items-center gap-2 p-2 rounded-lg border text-xs cursor-pointer transition-colors ${
                      checked
                        ? 'bg-cyan-500/10 border-cyan-500/30 text-white'
                        : 'bg-[#121212] border-white/10 text-gray-400'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleBatchKey(k)}
                      className="rounded border-white/20 bg-[#121212]"
                    />
                    <span className="truncate font-mono text-[11px]">{k}</span>
                  </label>
                );
              })}
            </div>
          </div>

          {batchResult && (
            <div className="space-y-4">
              {/* Batch Summary Strip */}
              <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
                <div className="rounded-xl bg-[#1A1A1A] border border-white/10 p-3.5">
                  <div className="text-[11px] text-gray-400">Processed</div>
                  <div className="text-xl font-bold text-white">
                    {batchResult.batch_metadata.total_processed}
                  </div>
                </div>
                <div className="rounded-xl bg-[#1A1A1A] border border-emerald-500/20 p-3.5">
                  <div className="text-[11px] text-emerald-300">Healthy</div>
                  <div className="text-xl font-bold text-emerald-300">
                    {batchResult.batch_summary.status_counts.healthy || 0}
                  </div>
                </div>
                <div className="rounded-xl bg-[#1A1A1A] border border-amber-500/20 p-3.5">
                  <div className="text-[11px] text-amber-300">Watch</div>
                  <div className="text-xl font-bold text-amber-300">
                    {batchResult.batch_summary.status_counts.watch || 0}
                  </div>
                </div>
                <div className="rounded-xl bg-[#1A1A1A] border border-rose-500/20 p-3.5">
                  <div className="text-[11px] text-rose-300">Critical</div>
                  <div className="text-xl font-bold text-rose-300">
                    {batchResult.batch_summary.status_counts.critical || 0}
                  </div>
                </div>
                <div className="rounded-xl bg-[#1A1A1A] border border-sky-500/20 p-3.5">
                  <div className="text-[11px] text-sky-300">Data Quality Alerts</div>
                  <div className="text-xl font-bold text-sky-300">
                    {batchResult.batch_summary.total_data_quality_issues}
                  </div>
                </div>
              </div>

              {/* Export Actions */}
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-white">
                  Filter-Associated Batch Results ({batchResult.results.length})
                </h3>
                <div className="flex items-center gap-2">
                  <button
                    onClick={downloadBatchCsv}
                    className="px-3 py-1.5 rounded-lg bg-[#1E1E1E] hover:bg-[#2A2A2A] border border-white/10 text-xs text-gray-200 flex items-center gap-1.5"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Export CSV
                  </button>
                  <button
                    onClick={downloadBatchJson}
                    className="px-3 py-1.5 rounded-lg bg-[#1E1E1E] hover:bg-[#2A2A2A] border border-white/10 text-xs text-gray-200 flex items-center gap-1.5"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Export JSON
                  </button>
                </div>
              </div>

              {/* Batch Cards */}
              <div className="space-y-2.5">
                {batchResult.results.map((item) => {
                  const isExpanded = expandedBatchKey === item.filter_key;
                  return (
                    <div
                      key={item.filter_key}
                      className="rounded-xl bg-[#1A1A1A] border border-white/10 overflow-hidden"
                    >
                      <button
                        onClick={() => setExpandedBatchKey(isExpanded ? null : item.filter_key)}
                        className="w-full px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-left hover:bg-white/5 transition-colors"
                      >
                        <div className="flex flex-wrap items-center gap-2.5">
                          <span className="font-mono text-xs text-cyan-200 bg-cyan-500/10 border border-cyan-500/20 px-2 py-0.5 rounded">
                            {item.filter_key}
                          </span>
                          <span
                            className={`text-[10px] px-2 py-0.5 rounded border uppercase font-semibold ${
                              HEALTH_BADGE_STYLES[item.health_status] || HEALTH_BADGE_STYLES.missing
                            }`}
                          >
                            {item.health_status} ({item.health_score})
                          </span>
                          {item.data_quality_issues.length > 0 && (
                            <span className="text-[10px] px-2 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30">
                              {item.data_quality_issues.length} data alert(s)
                            </span>
                          )}
                        </div>
                        <span className="text-xs text-gray-400 truncate max-w-xl">
                          {item.insights.executive_summary}
                        </span>
                      </button>

                      {isExpanded && (
                        <div className="px-4 pb-4 pt-2 border-t border-white/10 space-y-3 bg-[#141414]">
                          <div className="grid grid-cols-1 sm:grid-cols-5 gap-2">
                            {METRIC_ORDER.map((m) => {
                              const c = item.comparisons[m];
                              if (!c) return null;
                              return (
                                <div key={m} className="p-2.5 rounded-lg bg-[#1B1B1B] border border-white/5 text-xs">
                                  <div className="text-gray-400 text-[11px]">{m}</div>
                                  <div className="font-semibold text-white mt-0.5">{c.current_formatted}</div>
                                  <div className="text-[11px] text-gray-500">Prev: {c.previous_formatted}</div>
                                  <div
                                    className={`text-[11px] mt-1 ${
                                      c.outcome === 'improvement'
                                        ? 'text-emerald-300'
                                        : c.outcome === 'concern'
                                        ? 'text-rose-300'
                                        : 'text-gray-400'
                                    }`}
                                  >
                                    {c.delta_formatted}
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                          <div className="text-xs text-gray-200 space-y-1">
                            {item.insights.key_insights.map((line, i) => (
                              <div key={i}>• {line}</div>
                            ))}
                          </div>
                          {item.insights.recommended_actions.length > 0 && (
                            <div className="text-xs text-cyan-200">
                              <span className="font-semibold">Actions: </span>
                              {item.insights.recommended_actions.join(' | ')}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export default DashboardInsights;
