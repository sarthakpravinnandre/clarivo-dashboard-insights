import { formatNumber } from '../chartUtils';

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

const safeNumber = (value: any): number | null => {
	if (typeof value === 'number' && Number.isFinite(value)) return value;
	const n = Number(value);
	return Number.isFinite(n) ? n : null;
};

const percent = (value: number, decimals = 1) => `${value.toFixed(decimals)}%`;

const pearsonCorrelation = (points: Array<{ x: number; y: number }>): number | null => {
	if (points.length < 5) return null;
	const xs = points.map((p) => p.x);
	const ys = points.map((p) => p.y);
	const n = points.length;
	const meanX = xs.reduce((a, b) => a + b, 0) / n;
	const meanY = ys.reduce((a, b) => a + b, 0) / n;

	let num = 0;
	let denX = 0;
	let denY = 0;
	for (let i = 0; i < n; i++) {
		const dx = xs[i] - meanX;
		const dy = ys[i] - meanY;
		num += dx * dy;
		denX += dx * dx;
		denY += dy * dy;
	}
	const den = Math.sqrt(denX * denY);
	if (!Number.isFinite(den) || den === 0) return null;
	const r = num / den;
	return Number.isFinite(r) ? clamp(r, -1, 1) : null;
};

export type InsightChartType =
	| 'bar'
	| 'line'
	| 'donut'
	| 'pie'
	| 'scatter'
	| 'histogram'
	| 'heatmap'
	| 'area'
	| 'boxplot'
	| 'bubble'
	| 'radar'
	| 'treemap'
	| 'kpi';

export const getChartInsight = (args: {
	type: InsightChartType;
	data: any[];
	xLabel?: string;
	yLabel?: string;
}): string | null => {
	const { type, data, xLabel, yLabel } = args;
	if (!Array.isArray(data) || data.length === 0) return null;

	try {
		if (type === 'kpi') {
			// KPI: show available metrics count.
			const metricCount = new Set(data.map((d) => String(d?.metric ?? ''))).size;
			return metricCount ? `Includes ${metricCount} KPI metrics.` : null;
		}

		if (type === 'boxplot') {
			const row = data[0] || {};
			const q1 = safeNumber(row.q1);
			const q3 = safeNumber(row.q3);
			const median = safeNumber(row.median ?? row.value);
			if (q1 == null || q3 == null || median == null) return null;
			return `Median ${formatNumber(median)}; IQR ${formatNumber(q3 - q1)}.`;
		}

		if (type === 'scatter' || type === 'bubble') {
			const pts = data
				.map((d) => ({ x: safeNumber(d?.x ?? d?.category), y: safeNumber(d?.y ?? d?.value) }))
				.filter((p): p is { x: number; y: number } => p.x != null && p.y != null);
			const r = pearsonCorrelation(pts);
			if (r == null) return `Showing ${pts.length.toLocaleString()} points.`;
			const dir = r > 0.15 ? 'positive' : r < -0.15 ? 'negative' : 'weak';
			return `Correlation r=${r.toFixed(2)} (${dir}).`;
		}

		if (type === 'line' || type === 'area') {
			const ys = data
				.map((d) => safeNumber(d?.value))
				.filter((v): v is number => v != null);
			if (ys.length < 2) return `Showing ${ys.length.toLocaleString()} points.`;
			const first = ys[0];
			const last = ys[ys.length - 1];
			const min = Math.min(...ys);
			const max = Math.max(...ys);
			const delta = last - first;
			const pct = first !== 0 ? (delta / Math.abs(first)) * 100 : null;
			const trend = delta > 0 ? 'Up' : delta < 0 ? 'Down' : 'Flat';
			return pct == null
				? `${trend} from ${formatNumber(first)} to ${formatNumber(last)} (min ${formatNumber(min)}, max ${formatNumber(max)}).`
				: `${trend} ${percent(Math.abs(pct))} from ${formatNumber(first)} to ${formatNumber(last)} (min ${formatNumber(min)}, max ${formatNumber(max)}).`;
		}

		// Default category/value charts (bar/pie/donut/treemap/radar/heatmap/histogram)
		const rows = data
			.map((d) => ({ category: String(d?.category ?? d?.label ?? d?.name ?? ''), value: safeNumber(d?.value) }))
			.filter((r) => r.category && r.value != null);
		if (rows.length === 0) return null;

		const total = rows.reduce((sum, r) => sum + (r.value ?? 0), 0);
		const top = rows.reduce((best, r) => (best == null || (r.value ?? 0) > (best.value ?? 0) ? r : best), null as any);
		if (!top) return null;

		const pctTop = total > 0 ? (top.value / total) * 100 : null;
		const labelBits = [xLabel, yLabel].filter(Boolean).join(' → ');
		const context = labelBits ? `${labelBits}: ` : '';
		return pctTop == null
			? `${context}Top “${top.category}” at ${formatNumber(top.value)}.`
			: `${context}Top “${top.category}” at ${formatNumber(top.value)} (${percent(pctTop)} of total).`;
	} catch {
		return null;
	}
};
