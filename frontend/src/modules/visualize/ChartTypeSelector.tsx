import React, { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { List, type RowComponentProps } from 'react-window';
import { chartCatalog, chartCategoryMeta, chartCategoryOrder, ChartCatalogEntry, ChartCategory, type ChartTypeId } from '../shared/constants/chartCatalog';

interface ChartTypeSelectorProps {
  onSelect: (type: ChartTypeId) => void;
  onClose: () => void;
}

export const ChartTypeSelector: React.FC<ChartTypeSelectorProps> = ({
  onSelect,
  onClose
}) => {

  const groupedCharts = useMemo(() => {
    return chartCatalog.reduce((acc, chart) => {
      if (!acc[chart.category]) {
        acc[chart.category] = [];
      }
      acc[chart.category].push(chart);
      return acc;
    }, {} as Record<ChartCategory, ChartCatalogEntry[]>);
  }, []);

  type ListItem =
    | { kind: 'category'; category: ChartCategory; count: number }
    | { kind: 'chart'; chart: ChartCatalogEntry };

  const listItems: ListItem[] = useMemo(() => {
    const out: ListItem[] = [];
    for (const category of chartCategoryOrder) {
      const charts = groupedCharts[category];
      if (!charts || charts.length === 0) continue;
      out.push({ kind: 'category', category, count: charts.length });
      for (const chart of charts) {
        out.push({ kind: 'chart', chart });
      }
    }
    return out;
  }, [groupedCharts]);

  const scrollAreaRef = useRef<HTMLDivElement | null>(null);
  const [listHeight, setListHeight] = useState<number>(420);

  useLayoutEffect(() => {
    const el = scrollAreaRef.current;
    if (!el) return;

    const update = () => {
      // Guard against 0-height during first paint / hidden transitions.
      const h = el.clientHeight;
      if (h > 0) setListHeight(h);
    };

    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const getRowHeight = useCallback(
    (index: number) => {
      const item = listItems[index];
      // Include a bit of vertical spacing in the row size so we don't rely on margins.
      return item.kind === 'category' ? 84 : 124;
    },
    [listItems]
  );

  const Row = useCallback(
    ({ index, style, ariaAttributes }: RowComponentProps) => {
      const item = listItems[index];

      if (item.kind === 'category') {
        const meta = chartCategoryMeta[item.category];
        return (
          <div style={style} className="px-4 pt-2" {...ariaAttributes}>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-[0.4em] text-text-secondary">
                  {meta.name}
                </p>
                <p className="text-xs text-text-muted mt-1">{meta.description}</p>
              </div>
              <div className="text-[11px] uppercase tracking-[0.3em] text-text-muted">{item.count} options</div>
            </div>
          </div>
        );
      }

      const chart = item.chart;
      return (
        <div style={style} className="px-4" {...ariaAttributes}>
          <button
            key={`${chart.type}-${chart.name}`}
            onClick={() => onSelect(chart.type)}
            className="group relative w-full rounded-xl border border-white/10 bg-graphite-850/70 px-4 py-4 text-left transition-colors duration-200 hover:border-primary/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            <div className="flex items-start gap-3">
              <div
                className={`w-11 h-11 rounded-lg border flex items-center justify-center text-base transition-colors duration-200 ${
                  chart.recommended
                    ? 'border-primary/40 bg-primary/10 text-primary'
                    : 'border-white/10 text-text-secondary'
                }`}
              >
                {chart.icon}
              </div>
              <div className="flex-1">
                <div className="flex items-center gap-2">
                  <h4 className="text-base font-semibold text-white">{chart.name}</h4>
                  {chart.recommended && (
                    <span className="rounded-full bg-primary/15 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.3em] text-primary">
                      Recommended
                    </span>
                  )}
                </div>
                <p className="text-sm text-text-secondary mt-1">{chart.description}</p>
              </div>
            </div>
            <div className="mt-3 flex items-center justify-between text-[10px] uppercase tracking-[0.25em] text-text-muted">
              <span>{chartCategoryMeta[chart.category].name}</span>
              <span className="text-white/60">Insert</span>
            </div>
          </button>
        </div>
      );
    },
    [listItems, onSelect]
  );

  const stableRowProps = useMemo(() => ({}), []);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-3">
      <div className="w-full max-w-3xl max-h-[82vh] rounded-2xl border border-white/10 bg-graphite-900/95 shadow-[0_16px_40px_rgba(0,0,0,0.55)] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="border-b border-white/10 px-4 py-4 bg-graphite-900">
          <div className="flex items-start justify-between gap-2">
            <div className="space-y-2">
              <p className="text-[10px] font-semibold uppercase tracking-[0.4em] text-text-muted">Add Chart</p>
              <h2 className="text-xl font-semibold text-white">Choose the best visual for your data</h2>
              <p className="text-xs text-text-secondary">
                Recommended types are highlighted. Hover to preview styling, then click to add.
              </p>
            </div>
            <button
              onClick={onClose}
              className="p-2 text-text-secondary hover:text-white hover:bg-white/10 rounded-full transition-colors"
              aria-label="Close chart selector"
            >
              <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>
          <div className="mt-4 space-y-2 text-[11px] text-text-secondary">
            <div className="rounded-lg border border-white/10 bg-graphite-850/70 px-3 py-3">
              <p className="font-semibold text-white text-sm">Quick guidance</p>
              <p className="mt-1">Browse categories, pick recommended layouts, and adjust positioning later.</p>
            </div>
            <div className="rounded-lg border border-white/10 bg-graphite-850/70 px-3 py-3 flex items-center justify-between">
              <span>Insights surfaced: <span className="text-white">12</span></span>
              <span className="text-white">Confidence: High</span>
            </div>
          </div>
        </div>

        {/* Content */}
        <div ref={scrollAreaRef} className="flex-1 min-h-0">
          <List
            defaultHeight={420}
            rowCount={listItems.length}
            rowHeight={getRowHeight}
            rowComponent={Row}
            rowProps={stableRowProps}
            overscanCount={6}
            style={{ height: listHeight, width: '100%' }}
          >
            {null}
          </List>
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-graphite-800/80 px-4 py-3 text-xs text-text-secondary">
          <span>Pick a recommended chart to move quickly—layouts stay editable.</span>
          <button
            onClick={onClose}
            className="px-4 py-2 rounded-full border border-white/15 text-text-secondary hover:text-white hover:border-primary/40 transition-colors"
          >
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
};

export default ChartTypeSelector;