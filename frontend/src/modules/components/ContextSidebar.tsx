import React from 'react';
import {
    FiDatabase,
    FiBarChart2,
    FiLayers,
    FiTrendingUp,
    FiMessageCircle,
    FiActivity
} from 'react-icons/fi';
import { useDatasets } from '../state/DatasetsContext';
import type { TabKey } from '../types/tabs';
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer } from 'recharts';

type IconComponent = React.ComponentType<React.SVGProps<SVGSVGElement>>;

const ICONS = {
    database: FiDatabase as IconComponent,
    rows: FiBarChart2 as IconComponent,
    columns: FiLayers as IconComponent,
    status: FiActivity as IconComponent,
    assistant: FiMessageCircle as IconComponent,
    numeric: FiTrendingUp as IconComponent
} as const;

interface ContextSidebarProps {
    onNavigate?: (tab: TabKey) => void;
}

export const ContextSidebar: React.FC<ContextSidebarProps> = ({ onNavigate }) => {
    const { datasets, selectedId, preview, previewFiltered, select } = useDatasets();
    const current = datasets.find(d => d.id === selectedId);

    const [insightsLoading, setInsightsLoading] = React.useState(false);
    const [chartData, setChartData] = React.useState<{
        column: string;
        type: 'numeric' | 'categorical';
        values: Array<{ name: string; value: number }>;
    } | null>(null);
    const [selectedPreviewColumn, setSelectedPreviewColumn] = React.useState<string>('auto');

    const effective = previewFiltered || preview;

    const generatePreview = async (previewData?: typeof effective) => {
        setInsightsLoading(true);
        try {
            const p = previewData || effective;
            if (!p || !p.columns || (p.data || []).length === 0) {
                setChartData(null);
                return;
            }

            const cols = p.columns;
            const sample = (p.data || []).slice(0, 1000);

            // determine which column to preview: use selectedPreviewColumn if set, otherwise find first numeric
            let numericCol: string | undefined = undefined;
            if (selectedPreviewColumn && selectedPreviewColumn !== 'auto') {
                numericCol = selectedPreviewColumn;
            } else {
                for (const c of cols) {
                    if (sample.some((r: any) => typeof r?.[c] === 'number')) { numericCol = c; break; }
                }
            }

            if (numericCol) {
                const colName = numericCol;
                // create histogram bins
                const nums = sample.map((r: any) => r[colName]).filter((v: any) => typeof v === 'number') as number[];
                if (nums.length === 0) { setChartData(null); return; }
                const bins = 8;
                const min = Math.min(...nums);
                const max = Math.max(...nums);
                const width = (max - min) / bins || 1;
                const counts = new Array(bins).fill(0);
                nums.forEach(n => {
                    let idx = Math.floor((n - min) / width);
                    if (idx < 0) idx = 0; if (idx >= bins) idx = bins - 1;
                    counts[idx]++;
                });
                const values = counts.map((c, i) => ({ name: `${(min + i * width).toFixed(0)}`, value: c }));
                setChartData({ column: numericCol, type: 'numeric', values });
                return;
            }

            // categorical: take top categories from selected or first categorical column
            let catCol: string | undefined = undefined;
            if (selectedPreviewColumn && selectedPreviewColumn !== 'auto') {
                catCol = selectedPreviewColumn;
            } else {
                for (const c of cols) {
                    if (sample.some((r: any) => typeof r?.[c] === 'string')) { catCol = c; break; }
                }
            }
            if (catCol) {
                const colName = catCol;
                const map = new Map<string, number>();
                sample.forEach((r: any) => { const v = r?.[colName]; if (v != null) map.set(String(v), (map.get(String(v)) || 0) + 1); });
                const top = Array.from(map.entries()).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([k, v]) => ({ name: k, value: v }));
                setChartData({ column: catCol, type: 'categorical', values: top });
            } else {
                setChartData(null);
            }
        } finally {
            setInsightsLoading(false);
        }
    };
    const columns = effective?.columns || [];
    const sample = (effective?.data || []).slice(0, 500);
    const firstRow = sample[0] || {} as Record<string, any>;
    const categoricalColumns = columns.filter(c => typeof firstRow[c] === 'string');
    const numericColumns = columns.filter(c => typeof firstRow[c] === 'number');

    const valueCounts = React.useMemo(() => {
        const result: Record<string, Array<{ value: string; count: number }>> = {};
        // Use full dataset for accurate category counts, not just sample
        const fullData = effective?.data || [];
        categoricalColumns.forEach((col) => {
            const map = new Map<string, number>();
            fullData.forEach((row) => {
                const v = row?.[col];
                if (v == null) return;
                const key = String(v);
                map.set(key, (map.get(key) || 0) + 1);
            });
            result[col] = Array.from(map.entries())
                .sort((a, b) => b[1] - a[1])
                .slice(0, 3)
                .map(([value, count]) => ({ value, count }));
        });
        return result;
    }, [effective?.data, categoricalColumns]);

    const numericStats = React.useMemo(() => {
        const stats: Record<string, { min: number; max: number; mean: number } | null> = {};
        // Use full dataset for accurate statistics, not just sample
        const fullData = effective?.data || [];
        numericColumns.forEach((col) => {
            const vals = fullData.map(r => r?.[col]).filter((v) => typeof v === 'number') as number[];
            if (vals.length === 0) { stats[col] = null; return; }
            const min = Math.min(...vals);
            const max = Math.max(...vals);
            const mean = vals.reduce((a, b) => a + b, 0) / vals.length;
            stats[col] = { min, max, mean };
        });
        return stats;
    }, [effective?.data, numericColumns]);

    const formatNumber = (value: number | undefined) =>
        typeof value === 'number' ? value.toLocaleString() : '—';

    const pickCount = (...candidates: Array<number | undefined | null>) => {
        for (const c of candidates) {
            if (typeof c === 'number' && Number.isFinite(c) && c > 0) return c;
        }
        for (const c of candidates) {
            if (typeof c === 'number' && Number.isFinite(c)) return c;
        }
        return undefined;
    };

    // Prefer dataset metadata counts (full dataset), then preview totals.
    // Avoid using preview-limited sample sizes (e.g., 500) for the Active Dataset header.
    const rowCount = pickCount(current?.rows, effective?.total_rows, preview?.total_rows, effective?.showing_rows, sample.length);
    const columnCount = pickCount(current?.columns, preview?.columns?.length, columns.length);
    const datasetStatus = (current?.status || 'ready').toUpperCase();
    // quickPrompts removed per user request

    return (
        <div className="h-full flex flex-col overflow-hidden bg-graphite-800 text-text-main">
            <div className="p-3 border-b border-graphite-600 flex items-center justify-between">
                <div>
                    <h3 className="font-bold text-sm text-text-main">Context</h3>
                    <p className="text-[11px] text-text-secondary">Dataset insights & AI tools</p>
                </div>
                <ICONS.database className="h-4 w-4 text-primary" />
            </div>

            <div className="flex-1 overflow-auto p-3 space-y-3 custom-scrollbar">
                <section className="rounded-lg border border-graphite-700 bg-graphite-900/70 p-3 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                            <p className="text-[9px] uppercase tracking-[0.35em] text-text-secondary">Active Dataset</p>
                            <h4 className="mt-0.5 truncate text-sm font-semibold text-white">
                                {current?.name || 'No dataset selected'}
                            </h4>
                        </div>
                        <span className="rounded-full border border-graphite-600 px-2 py-0.5 text-[9px] uppercase tracking-[0.3em] text-text-muted whitespace-nowrap">
                            {datasetStatus}
                        </span>
                    </div>
                    {current && (
                        <>
                            <p className="text-[11px] text-text-muted">{formatNumber(rowCount)} rows · {formatNumber(columnCount)} columns</p>
                            <div className="grid grid-cols-3 gap-1.5 text-[11px]">
                                <DatasetStat icon={ICONS.rows} label="Rows" value={formatNumber(rowCount)} />
                                <DatasetStat icon={ICONS.columns} label="Cols" value={formatNumber(columnCount)} />
                                <DatasetStat icon={ICONS.status} label="Status" value={datasetStatus} highlight />
                            </div>
                        </>
                    )}
                    <div className="pt-2 border-t border-graphite-700/60 space-y-1">
                        <p className="text-[9px] uppercase tracking-[0.35em] text-text-secondary">Switch dataset</p>
                        <select
                            className="w-full rounded-lg border border-graphite-700 bg-graphite-900 px-2 py-1.5 text-xs text-text-main transition-colors focus:border-primary focus:outline-none hover:border-graphite-500"
                            value={selectedId || ''}
                            aria-label="Select active dataset"
                            onChange={(e) => select(e.target.value || null)}
                        >
                            {datasets.length === 0 && <option value="">No datasets</option>}
                            {datasets.map(d => (
                                <option key={d.id} value={d.id}>{d.name}</option>
                            ))}
                        </select>
                        
                    </div>
                </section>

                <section className="rounded-lg border border-primary/30 bg-gradient-to-br from-primary/10 via-graphite-900 to-graphite-900 p-3 space-y-2">
                    <div className="flex items-center gap-2">
                        <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-primary/20 text-primary">
                            <ICONS.assistant className="h-3.5 w-3.5" />
                        </div>
                        <div>
                            <p className="text-[9px] uppercase tracking-[0.35em] text-primary/80">Data Previewer</p>
                            <p className="text-xs text-white">Quickly explore a column snapshot</p>
                        </div>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                        <label className="text-[11px] text-text-muted">Preview column</label>
                        <div className="flex items-center gap-2 w-full">
                            <select
                                value={selectedPreviewColumn}
                                onChange={(e) => setSelectedPreviewColumn(e.target.value)}
                                className="bg-graphite-900 border border-graphite-700 text-xs rounded px-2 py-1 text-white w-full"
                                aria-label="Select preview column"
                            >
                                <option value="auto">Auto (first numeric)</option>
                                {columns.map(c => (
                                    <option key={c} value={c}>{c}</option>
                                ))}
                            </select>
                        </div>
                    </div>

                    <div className="mt-1">
                        <button
                            onClick={() => generatePreview()}
                            className="w-full rounded bg-primary px-2.5 py-1.5 text-xs font-medium text-white hover:bg-primary/80 disabled:opacity-60"
                            aria-label="Generate preview for column"
                            disabled={!current || insightsLoading}
                        >
                            {insightsLoading ? 'Generating preview...' : 'Generate Preview'}
                        </button>
                    </div>
                    {/* Quick prompt examples removed */}

                    {insightsLoading && (
                        <p className="text-[11px] text-text-muted mt-1">Generating preview...</p>
                    )}

                    {chartData && (
                        <div className="mt-1 bg-graphite-900/40 p-1.5 rounded">
                            <div className="flex items-center justify-between mb-1">
                                <p className="text-[9px] uppercase tracking-[0.35em] text-text-secondary">Preview: {chartData.column}</p>
                                <button
                                    onClick={() => setChartData(null)}
                                    className="text-text-secondary hover:text-white text-xs px-1"
                                    aria-label="Dismiss preview"
                                >
                                    ×
                                </button>
                            </div>
                            <div className="w-full h-24">
                                <ResponsiveContainer width="100%" height="100%">
                                    <BarChart data={chartData.values} margin={{ top: 4, right: 4, left: 0, bottom: 4 }}>
                                        <XAxis dataKey="name" tick={{ fontSize: 9 }} />
                                        <YAxis hide />
                                        <Tooltip wrapperStyle={{ fontSize: 11 }} />
                                        <Bar dataKey="value" fill="#60A5FA" radius={[4, 4, 0, 0]} isAnimationActive={false} animationDuration={0} />
                                    </BarChart>
                                </ResponsiveContainer>
                            </div>
                        </div>
                    )}
                </section>

                {current && (
                    <>
                        <section className="space-y-2">
                            <SectionTitle icon={ICONS.numeric} title="Numeric Stats" />
                            {numericColumns.length === 0 && (
                                <p className="text-[11px] text-text-muted italic">No numeric columns found.</p>
                            )}
                            <div className="space-y-1.5">
                                {numericColumns.slice(0, 3).map((col) => {
                                    const st = numericStats[col];
                                    if (!st) return null;
                                    return (
                                        <MetricCard
                                            key={col}
                                            column={col}
                                            mean={st.mean}
                                            max={st.max}
                                        />
                                    );
                                })}
                            </div>
                        </section>

                        <section className="space-y-2">
                            <SectionTitle icon={ICONS.columns} title="Top Categories" />
                            {categoricalColumns.length === 0 && (
                                <p className="text-[11px] text-text-muted italic">No categorical columns found.</p>
                            )}
                            <div className="space-y-1.5">
                                {categoricalColumns.slice(0, 3).map((col) => (
                                    <CategoryCard key={col} column={col} values={valueCounts[col] || []} />
                                ))}
                            </div>
                        </section>
                    </>
                )}
            </div>
        </div>
    );
};

type DatasetStatProps = {
    icon: React.ComponentType<React.SVGProps<SVGSVGElement>>;
    label: string;
    value: React.ReactNode;
    highlight?: boolean;
};

const DatasetStat: React.FC<DatasetStatProps> = ({ icon: Icon, label, value, highlight }) => (
    <div className={`flex items-center gap-1.5 rounded-lg border px-1.5 py-1 ${highlight ? 'border-emerald-400/40 text-emerald-300' : 'border-graphite-700 text-text-main'}`}>
        <Icon className={`h-3 w-3 ${highlight ? 'text-emerald-300' : 'text-text-secondary'}`} />
        <div className="flex flex-col leading-tight">
            <span className="text-[8px] uppercase tracking-[0.35em] text-text-secondary">{label}</span>
            <span className="text-xs font-semibold text-white">{value}</span>
        </div>
    </div>
);

type SectionTitleProps = {
    icon: React.ComponentType<React.SVGProps<SVGSVGElement>>;
    title: string;
};

const SectionTitle: React.FC<SectionTitleProps> = ({ icon: Icon, title }) => (
    <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.35em] text-text-secondary">
        <Icon className="h-3 w-3 text-primary" />
        <span>{title}</span>
    </div>
);

type MetricCardProps = {
    column: string;
    mean: number;
    max: number;
};

const MetricCard: React.FC<MetricCardProps> = ({ column, mean, max }) => (
    <div className="rounded-lg border border-graphite-700 bg-graphite-900/60 p-2">
        <div className="flex items-center justify-between gap-2">
            <p className="truncate text-xs font-semibold text-white" title={column}>{column}</p>
            <span className="rounded-full border border-graphite-600 px-1.5 py-0.5 text-[9px] text-text-muted">AVG {mean.toFixed(1)}</span>
        </div>
        <div className="mt-1 flex items-center justify-between text-[11px] text-text-secondary">
            <span className="uppercase tracking-[0.35em] text-text-muted">Max</span>
            <span className="font-mono text-white">{max.toLocaleString()}</span>
        </div>
    </div>
);

type CategoryCardProps = {
    column: string;
    values: Array<{ value: string; count: number }>;
};

const CategoryCard: React.FC<CategoryCardProps> = ({ column, values }) => (
    <div className="rounded-lg border border-graphite-700 bg-graphite-900/60 p-2 space-y-1.5">
        <p className="truncate text-xs font-semibold text-white" title={column}>{column}</p>
        {values.length === 0 && <p className="text-[11px] text-text-muted italic">No values detected.</p>}
        {values.map((item) => (
            <div key={item.value} className="flex items-center justify-between gap-4 text-[11px] text-text-secondary">
                <span className="truncate" title={item.value}>{item.value}</span>
                <span className="rounded-full border border-graphite-700 px-1.5 py-0.5 text-[9px] text-text-muted">{item.count}</span>
            </div>
        ))}
    </div>
);
