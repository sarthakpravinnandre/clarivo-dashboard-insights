export type ColumnWidthOptions = {
	minPx?: number;
	maxPx?: number;
	charPx?: number;
	paddingPx?: number;
	maxSampleRows?: number;
};

const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n));

export function computeColumnWidths(
	columns: string[],
	sampleRows: Array<Record<string, any>>,
	options: ColumnWidthOptions = {}
): Record<string, number> {
	const minPx = options.minPx ?? 120;
	const maxPx = options.maxPx ?? 320;
	const charPx = options.charPx ?? 8;
	const paddingPx = options.paddingPx ?? 24;
	const maxSampleRows = options.maxSampleRows ?? 50;

	const rows = Array.isArray(sampleRows) ? sampleRows.slice(0, maxSampleRows) : [];
	const widths: Record<string, number> = {};

	for (const col of columns) {
		let maxLen = String(col ?? '').length;
		for (const row of rows) {
			const v = row ? (row as any)[col] : undefined;
			const s = v == null ? '' : String(v);
			if (s.length > maxLen) maxLen = s.length;
		}
		widths[col] = clamp(maxLen * charPx + paddingPx, minPx, maxPx);
	}

	return widths;
}
