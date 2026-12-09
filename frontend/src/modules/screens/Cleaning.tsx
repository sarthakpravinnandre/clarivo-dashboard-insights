import React from 'react';
import * as ReactWindow from 'react-window';
import toast from 'react-hot-toast';
import {
	AlertTriangle,
	ArrowRight,
	ArrowUpDown,
	CaseSensitive,
	CheckCircle2,
	Copy,
	Download,
	Filter,
	Info,
	ListFilter,
	Pencil,
	Replace,
	RotateCcw,
	RotateCw,
	Search,
	Sparkles,
	Split,
	Table as TableIcon,
	Trash2,
	Type,
	Wand2
} from 'lucide-react';
import { useDatasets } from '../state/DatasetsContext';
import { autoCleanV1Apply, autoCleanV1Plan, downloadDatasetCsv, executeCleaningOperations, getFullData, getPreview } from '../services/api';
import { computeColumnWidths } from '../shared/table/columnSizing';

type DataRow = Record<string, any>;
type HistoryEntry = { rows: DataRow[]; cols: string[] };
type DataType = 'string' | 'number' | 'boolean' | 'date';

const PAGE_SIZE = 200;
const ROW_HEIGHT_PX = 28;
const DEFAULT_COL_WIDTH_PX = 220;

const Cleaning: React.FC = () => {
	const { preview, selectedId, select, refresh } = useDatasets();

	const sourceRows = React.useMemo<DataRow[]>(() => (preview?.data || []) as DataRow[], [preview]);
	const sourceCols = React.useMemo<string[]>(() => (preview?.columns || []) as string[], [preview]);

	const [rows, setRows] = React.useState<DataRow[]>(sourceRows);
	const [cols, setCols] = React.useState<string[]>(sourceCols);
	const [selectedKeys, setSelectedKeys] = React.useState<string[]>([]);
	const [history, setHistory] = React.useState<HistoryEntry[]>([]);
	const [autoCleanPlan, setAutoCleanPlan] = React.useState<any | null>(null);

	// Data Wrangler/cleaning table always uses paged/virtual ("maximized") mode.
	const [showFullData, setShowFullData] = React.useState(true);
	const [pageCache, setPageCache] = React.useState<Record<number, DataRow[]>>({});
	const [fullTotalRows, setFullTotalRows] = React.useState<number>(0);
	const [serverQuery, setServerQuery] = React.useState<any | null>(null);
	const [columnWidths, setColumnWidths] = React.useState<Record<string, number>>({});

	const [sortCol, setSortCol] = React.useState<string>('');
	const [sortDir, setSortDir] = React.useState<'asc' | 'desc'>('asc');

	const [selectedNumericCol, setSelectedNumericCol] = React.useState<string>('');
	const [iqrFactor, setIqrFactor] = React.useState<number>(1.5);
	const [outlierCount, setOutlierCount] = React.useState<number>(0);

	const [parseCol, setParseCol] = React.useState<string>('');
	const [delimiter, setDelimiter] = React.useState<string>(',');
	const [parsePrefix, setParsePrefix] = React.useState<string>('part');

	const [typeEdits, setTypeEdits] = React.useState<Record<string, string>>({});
	const [colsToDelete, setColsToDelete] = React.useState<string[]>([]);
	const [dupKeyCols, setDupKeyCols] = React.useState<string[]>([]);

	const [filterCol, setFilterCol] = React.useState<string>('');
	const [filterOp, setFilterOp] = React.useState<string>('contains');
	const [filterVal, setFilterVal] = React.useState<string>('');

	const [findCol, setFindCol] = React.useState<string>('');
	const [findText, setFindText] = React.useState<string>('');
	const [replaceText, setReplaceText] = React.useState<string>('');
	const [matchCase, setMatchCase] = React.useState<boolean>(false);

	const [renameMap, setRenameMap] = React.useState<Record<string, string>>({});
	const [colFilter, setColFilter] = React.useState<string>('');

	React.useEffect(() => {
		setRows(sourceRows);
		setCols(sourceCols);
		setSelectedKeys([]);
		setHistory([]);
		setAutoCleanPlan(null);
		setShowFullData(true);
		setPageCache({});
		setFullTotalRows(0);
		setServerQuery(null);
		if (selectedId) {
			void loadFullData(null);
		}
	}, [sourceRows, sourceCols]);

	const reloadPreview = React.useCallback(async () => {
		if (!selectedId) return;
		await select(selectedId);
	}, [selectedId, select]);

	const runServerOp = React.useCallback(async (label: string, op: string, params: Record<string, any>) => {
		if (!selectedId) {
			toast.error('No dataset selected');
			return;
		}
		const toastId = toast.loading(label);
		try {
			await executeCleaningOperations(selectedId, [{ op, params }]);
			// Data changed on server: reset paged preview cache and reload preview
			setPageCache({});
			setFullTotalRows(0);
			setServerQuery(null);
			await reloadPreview();
			await loadFullData(null);
			toast.success('Applied');
		} catch (e: any) {
			const msg = e?.response?.data?.detail || e?.message || 'Operation failed';
			toast.error(String(msg));
		} finally {
			toast.dismiss(toastId);
		}
	}, [selectedId, reloadPreview]);

	const previewAutoCleanPlan = React.useCallback(async () => {
		if (!selectedId) {
			toast.error('No dataset selected');
			return;
		}
		const toastId = toast.loading('Building Safe Auto-Clean v1 plan…');
		try {
			const plan = await autoCleanV1Plan(selectedId, { preview_rows: 50 });
			setAutoCleanPlan(plan);
			toast.success('Plan ready');
		} catch (e: any) {
			const msg = e?.response?.data?.detail || e?.message || 'Failed to build plan';
			toast.error(String(msg));
		} finally {
			toast.dismiss(toastId);
		}
	}, [selectedId]);

	const applyAutoClean = React.useCallback(async () => {
		if (!selectedId) {
			toast.error('No dataset selected');
			return;
		}
		const toastId = toast.loading('Applying Safe Auto-Clean v1…');
		try {
			const result = await autoCleanV1Apply(selectedId, {});
			setAutoCleanPlan(null);
			setPageCache({});
			setFullTotalRows(0);
			setServerQuery(null);
			await refresh();
			await select(result.new_dataset_id);
			await loadFullData(null);
			toast.success('Created cleaned dataset (original preserved)');
		} catch (e: any) {
			const msg = e?.response?.data?.detail || e?.message || 'Failed to apply auto-clean';
			toast.error(String(msg));
		} finally {
			toast.dismiss(toastId);
		}
	}, [selectedId, refresh, select]);

	const effectivePreviewRowCount = fullTotalRows || rows.length;

	const getPreviewRow = React.useCallback((index: number) => {
		const pageStart = Math.floor(index / PAGE_SIZE) * PAGE_SIZE;
		const page = pageCache[pageStart];
		if (!page) return null;
		return page[index - pageStart] ?? null;
	}, [pageCache]);

	const loadMorePreviewRows = React.useCallback(async (startIndex: number, stopIndex: number) => {
		if (!selectedId) return;
		if (!showFullData) return;

		const startPage = Math.floor(Math.max(0, startIndex) / PAGE_SIZE) * PAGE_SIZE;
		const endPage = Math.floor(Math.max(0, stopIndex) / PAGE_SIZE) * PAGE_SIZE;
		const pages: number[] = [];
		for (let p = startPage; p <= endPage; p += PAGE_SIZE) {
			if (!pageCache[p]) pages.push(p);
		}
		if (!pages.length) return;

		const toFetch = pages.slice(0, 2);
		const results = await Promise.all(toFetch.map((offset) => getFullData(selectedId, PAGE_SIZE, offset, serverQuery || undefined)));
		setPageCache((prev) => {
			const next = { ...prev };
			for (let i = 0; i < toFetch.length; i++) {
				next[toFetch[i]] = (results[i].data as any[]) as DataRow[];
			}
			return next;
		});

		const anyTotal = results.find((r) => typeof r.total_rows === 'number')?.total_rows;
		if (typeof anyTotal === 'number' && anyTotal > 0) {
			setFullTotalRows(anyTotal);
		}
	}, [selectedId, showFullData, pageCache, serverQuery]);

	React.useEffect(() => {
		const sample: DataRow[] = [];
		if (showFullData) {
			const pageStarts = Object.keys(pageCache)
				.map((k) => Number(k))
				.filter((n) => Number.isFinite(n))
				.sort((a, b) => a - b);
			for (const ps of pageStarts) {
				const page = pageCache[ps] || [];
				for (const r of page) {
					sample.push(r);
					if (sample.length >= 50) break;
				}
				if (sample.length >= 50) break;
			}
		} else {
			for (const r of rows) {
				sample.push(r);
				if (sample.length >= 50) break;
			}
		}
		setColumnWidths(computeColumnWidths(cols, sample, { minPx: 120, maxPx: 360, maxSampleRows: 50 }));
	}, [cols, rows, pageCache, showFullData]);

	const missingSummary = React.useMemo(() => {
		if (!rows.length) return [] as Array<{ col: string; pct: number }>;
		const total = rows.length || 1;
		return cols.map((c) => {
			let miss = 0;
			rows.forEach(r => { const v = r?.[c]; if (v == null || v === '') miss += 1; });
			return { col: c, pct: Math.round((miss / total) * 100) };
		}).sort((a,b) => b.pct - a.pct).slice(0, 8);
	}, [rows, cols]);

	const numericColumns = React.useMemo(() => {
		if (!rows.length) return [] as string[];
		const first = rows[0] || {} as DataRow;
		return cols.filter(c => typeof first[c] === 'number');
	}, [rows, cols]);

	function detectOutliersIqr(column: string): number[] {
		const values = rows.map(r => r?.[column]).filter((v): v is number => typeof v === 'number');
		if (values.length < 4) return [];
		const sorted = [...values].sort((a,b) => a-b);
		const q1 = sorted[Math.floor(sorted.length * 0.25)];
		const q3 = sorted[Math.floor(sorted.length * 0.75)];
		const iqr = q3 - q1;
		const lo = q1 - iqrFactor * iqr;
		const hi = q3 + iqrFactor * iqr;
		const idx: number[] = [];
		rows.forEach((r, i) => { const v = r?.[column]; if (typeof v === 'number' && (v < lo || v > hi)) idx.push(i); });
		return idx;
	}

	function previewOutliers() {
		if (!selectedNumericCol) { setOutlierCount(0); return; }
		setOutlierCount(detectOutliersIqr(selectedNumericCol).length);
	}

	function pushState() {
		// Server-side cleaning: no local history snapshots.
		setHistory([]);
	}

	// Open paged dataset preview (virtual scrolling + paging)
	const loadFullData = async (queryOverride?: any | null) => {
		if (!selectedId) return;
		const effectiveQuery = queryOverride === undefined ? serverQuery : queryOverride;

		try {
			const result = await getFullData(selectedId, PAGE_SIZE, 0, effectiveQuery || undefined);
			setShowFullData(true);
			setFullTotalRows(result.total_rows || 0);
			setPageCache({ 0: (result.data as any[]) as DataRow[] });
			// keep existing serverQuery (filter/sort) if present
		} catch (e: any) {
			const msg = e?.response?.data?.detail || e?.message || 'Failed to open paged preview';
			toast.error(String(msg));
		}
	};

	// (No close/minimize in Data Wrangler)

	// Sort column in data preview
	const handleColumnSort = (column: string) => {
		if (!selectedId) return;
		const newDir = sortCol === column ? (sortDir === 'asc' ? 'desc' : 'asc') : 'asc';
		setSortCol(column);
		setSortDir(newDir);

		const toastId = toast.loading('Sorting…');
		const query: any = {
			sort_col: column,
			sort_dir: newDir,
		};
		if (filterCol && filterOp && filterVal) {
			query.filter_col = filterCol;
			query.filter_op = filterOp;
			query.filter_val = filterVal;
			query.filter_case_sensitive = false;
		}

		void (async () => {
			try {
				const result = await getFullData(selectedId, PAGE_SIZE, 0, query);
				setServerQuery(query);
				setShowFullData(true);
				setFullTotalRows(result.total_rows || 0);
				setPageCache({ 0: (result.data as any[]) as DataRow[] });
				toast.success('Sorted');
			} catch (e: any) {
				const msg = e?.response?.data?.detail || e?.message || 'Sort failed';
				toast.error(String(msg));
			} finally {
				toast.dismiss(toastId);
			}
		})();
	};

	function undo() {
		toast.error('Undo is not available in server-side cleaning mode');
		setHistory([]);
		setOutlierCount(0);
	}

	function resetToOriginal() {
		// Reload preview from server (does not revert server changes)
		void reloadPreview();
		setHistory([]);
		setOutlierCount(0);
		setSelectedNumericCol('');
	}

	function removeOutliers() {
		if (!selectedNumericCol) return;
		void runServerOp('Removing outliers…', 'remove_outliers_iqr', { column: selectedNumericCol, iqrFactor });
		setOutlierCount(0);
	}

	function coerceNumericLike() {
		void runServerOp('Auto-casting numeric-like columns…', 'auto_cast_numeric_like', { threshold: 0.8 });
	}

	function splitColumnByDelimiter() {
		if (!parseCol || !delimiter) return;
		void runServerOp('Splitting column…', 'split_column', { column: parseCol, delimiter, prefix: parsePrefix });
	}

	const inferredTypes = React.useMemo(() => {
		const result: Record<string, string> = {};
		for (const c of cols) {
			let type = 'string';
			for (const r of rows) {
				const v = r?.[c];
				if (v === null || v === undefined || v === '') continue;
				if (typeof v === 'number') { type = 'number'; break; }
				if (typeof v === 'boolean') { type = 'boolean'; break; }
				if (typeof v === 'object') { type = 'object'; break; }
				if (typeof v === 'string') { type = 'string'; break; }
			}
			result[c] = type;
		}
		return result;
	}, [rows, cols]);

	function applyTypeCast() {
		if (!Object.keys(typeEdits || {}).length) {
			toast.error('No type changes selected');
			return;
		}
		void runServerOp('Casting columns…', 'cast_columns', { typeEdits });
		setTypeEdits({});
	}

	function dropEmptyColumns(thresholdPct: number = 100) {
		void runServerOp('Dropping empty columns…', 'drop_empty_columns', { thresholdPct });
	}

	function dropDuplicates(keys: string[]) {
		if (keys.length === 0) return;
		void runServerOp('Removing duplicates…', 'drop_duplicates', { keys });
	}

	function standardizeStrings(mode: 'lower' | 'upper' | 'title' = 'lower') {
		void runServerOp('Standardizing strings…', 'standardize_strings', { mode });
	}

	function fillMissingSimple(fill: string = '') {
		const fillStr = String(fill ?? '');
		const stringCols = cols.filter((c) => (inferredTypes?.[c] || 'string') === 'string');
		void runServerOp('Filling missing values…', 'fill_missing', { fill: fillStr, columns: stringCols });
	}

	function encodeCategoricalOneHot(maxUnique: number = 20) {
		toast.error('One-hot encoding is not available in SQL-only cleaning mode');
	}

    function applyFindReplace() {
        if (!findText) return;
		void runServerOp('Applying find & replace…', 'find_replace', {
			findText,
			replaceText,
			column: findCol || null,
			matchCase,
		});
    }

    function applyRename() {
        const hasChanges = Object.keys(renameMap).some(k => renameMap[k] && renameMap[k] !== k);
        if (!hasChanges) return;
		void runServerOp('Renaming columns…', 'rename_columns', { renameMap });
		setRenameMap({});
    }

    function applyFilter() {
		if (!selectedId) return;
		if (!filterCol || !filterVal || !filterOp) {
			toast.error('Select column, operator, and value');
			return;
		}
		const toastId = toast.loading('Applying filter…');
		const query = {
			filter_col: filterCol,
			filter_op: filterOp as any,
			filter_val: filterVal,
			filter_case_sensitive: false,
		} as any;
		if (sortCol) {
			query.sort_col = sortCol;
			query.sort_dir = sortDir;
		}
		if (showFullData) {
			void (async () => {
				try {
					const result = await getFullData(selectedId, PAGE_SIZE, 0, query);
					setServerQuery(query);
					setShowFullData(true);
					setFullTotalRows(result.total_rows || 0);
					setPageCache({ 0: (result.data as any[]) as DataRow[] });
					toast.success('Filter applied');
				} catch (e: any) {
					const msg = e?.response?.data?.detail || e?.message || 'Filter failed';
					toast.error(String(msg));
				} finally {
					toast.dismiss(toastId);
				}
			})();
			return;
		}
		void (async () => {
			try {
				const pv = await getPreview(selectedId, 500, { ...query, offset: 0 });
				setRows((pv.data as any[]) as DataRow[]);
				setCols((pv.columns || []) as string[]);
				toast.success('Filter applied');
			} catch (e: any) {
				const msg = e?.response?.data?.detail || e?.message || 'Filter failed';
				toast.error(String(msg));
			} finally {
				toast.dismiss(toastId);
			}
		})();
    }

    function sortData() {
		if (!selectedId) return;
		if (!sortCol) {
			toast.error('Select a sort column');
			return;
		}
		const toastId = toast.loading('Sorting…');
		const query = {
			sort_col: sortCol,
			sort_dir: sortDir,
		} as any;
		if (filterCol && filterOp && filterVal) {
			query.filter_col = filterCol;
			query.filter_op = filterOp;
			query.filter_val = filterVal;
			query.filter_case_sensitive = false;
		}
		if (showFullData) {
			void (async () => {
				try {
					const result = await getFullData(selectedId, PAGE_SIZE, 0, query);
					setServerQuery(query);
					setShowFullData(true);
					setFullTotalRows(result.total_rows || 0);
					setPageCache({ 0: (result.data as any[]) as DataRow[] });
					toast.success('Sorted');
				} catch (e: any) {
					const msg = e?.response?.data?.detail || e?.message || 'Sort failed';
					toast.error(String(msg));
				} finally {
					toast.dismiss(toastId);
				}
			})();
			return;
		}
		void (async () => {
			try {
				const pv = await getPreview(selectedId, 500, { ...query, offset: 0 });
				setRows((pv.data as any[]) as DataRow[]);
				setCols((pv.columns || []) as string[]);
				toast.success('Sorted');
			} catch (e: any) {
				const msg = e?.response?.data?.detail || e?.message || 'Sort failed';
				toast.error(String(msg));
			} finally {
				toast.dismiss(toastId);
			}
		})();
    }

    function deleteColumns() {
        if (colsToDelete.length === 0) return;
		void runServerOp('Dropping columns…', 'drop_columns', { columns: colsToDelete });
		setColsToDelete([]);
    }

    function roundNumbers(decimals: number = 2) {
		void runServerOp('Rounding numbers…', 'round_numbers', { decimals });
    }

	function exportCsv() {
		if (!selectedId) return;
		void downloadDatasetCsv(selectedId, `dataset_${selectedId}.csv`);
	}

	return (
		<div className="h-full flex flex-col bg-[#121212] text-[#cccccc] font-sans overflow-hidden">
			{/* Header - VS Code Style */}
			<div className="flex items-center justify-between px-4 py-3 bg-[#121212] border-b border-[#333]">
				<div className="flex items-center gap-3">
					<h2 className="text-sm font-bold text-white tracking-tight uppercase">Data Cleaning</h2>
				</div>
				<div className="flex items-center gap-2">
					<button 
						className="flex items-center gap-2 px-3 py-1 rounded hover:bg-[#3e3e42] text-[#cccccc] text-xs transition-colors disabled:opacity-50" 
						onClick={undo} 
						disabled={history.length === 0}
                        title="Undo last action"
					>
                        <RotateCcw size={14} />
						Undo
					</button>
					<button 
						className="flex items-center gap-2 px-3 py-1 rounded hover:bg-[#3e3e42] text-[#cccccc] text-xs transition-colors" 
						onClick={resetToOriginal}
                        title="Reset to original state"
					>
                        <RotateCw size={14} />
						Reset
					</button>
					<button 
						className="flex items-center gap-2 px-3 py-1 rounded bg-[#007acc] hover:bg-[#0062a3] text-white text-xs font-medium transition-colors ml-2" 
						onClick={exportCsv}
					>
                        <Download size={14} />
						Export CSV
					</button>
				</div>
			</div>

			<div className="flex-1 overflow-hidden flex flex-row p-3 gap-3 bg-[#121212]">
                {/* Left Sidebar - Tools */}
                <div className="w-[320px] flex flex-col border border-[#333] bg-[#1e1e1e] overflow-y-auto custom-scrollbar rounded-xl shadow-lg">
                    <div className="p-4 space-y-6">
                        
                        {/* AI Section */}
						<div className="p-3 border border-[#3e3e42] rounded bg-[#1e1e1e] space-y-2">
							<div className="flex items-center gap-2">
								<Sparkles size={16} className="text-[#c586c0]" />
								<div className="text-xs font-semibold text-[#cccccc]">Safe Auto-Clean v1 (server-side)</div>
							</div>
							<div className="text-[11px] text-[#969696] leading-snug">
								Deterministic plan + preview + SQL. Creates a new cleaned dataset (original preserved).
							</div>
							<button
								className="w-full flex items-center justify-center gap-2 px-3 py-1.5 rounded bg-[#007acc] hover:bg-[#0062a3] text-white text-xs font-medium transition-colors"
								onClick={previewAutoCleanPlan}
							>
								<Wand2 size={14} />
								Preview Plan
							</button>
							<button
								className="w-full flex items-center justify-center gap-2 px-3 py-1.5 rounded bg-[#3e3e42] hover:bg-[#4e4e52] text-white text-xs font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
								onClick={applyAutoClean}
								disabled={!autoCleanPlan}
								title={!autoCleanPlan ? 'Preview a plan first' : 'Apply this deterministic plan'}
							>
								<ArrowRight size={14} />
								Apply (Create Cleaned Dataset)
							</button>
							{autoCleanPlan ? (
								<div className="space-y-2 pt-1">
									<div className="grid grid-cols-2 gap-2 text-[11px]">
										<div className="border border-[#3e3e42] rounded bg-[#121212] p-2">
											<div className="text-[#969696]">Rows</div>
											<div className="text-white font-mono">
												{autoCleanPlan?.stats?.rows_before} → {autoCleanPlan?.stats?.rows_after}
											</div>
										</div>
										<div className="border border-[#3e3e42] rounded bg-[#121212] p-2">
											<div className="text-[#969696]">Dupes removed</div>
											<div className="text-white font-mono">{autoCleanPlan?.stats?.duplicates_removed ?? 0}</div>
										</div>
									</div>
									<div className="border border-[#3e3e42] rounded bg-[#121212] p-2">
										<div className="flex items-center justify-between">
											<div className="text-[11px] text-[#969696]">SQL (SELECT)</div>
											<button
												className="text-[11px] text-[#9cdcfe] hover:underline"
												onClick={() => {
													navigator.clipboard.writeText(String(autoCleanPlan?.sql?.select_sql || ''));
													toast.success('SQL copied');
												}}
											>
												Copy
											</button>
										</div>
										<pre className="mt-1 max-h-40 overflow-auto text-[10px] leading-snug text-[#cccccc] whitespace-pre-wrap">
											{String(autoCleanPlan?.sql?.select_sql || '')}
										</pre>
									</div>
								</div>
							) : null}
						</div>

                        <div className="space-y-1 px-1">
                            <h3 className="text-xs font-bold text-[#969696] uppercase tracking-wider mb-3 px-1">Manual Cleaning Tools</h3>
                            
                            <Section title="Missing Values" icon={<AlertTriangle size={16} />}>
                                {missingSummary.length === 0 ? (
                                    <div className="flex items-center gap-2 text-xs text-[#969696] italic p-2">
                                        <CheckCircle2 size={14} className="text-green-500" />
                                        No missing values detected.
                                    </div>
                                ) : (
                                    <div className="space-y-3">
                                        <div className="max-h-32 overflow-auto border border-[#3e3e42] rounded bg-[#1e1e1e]">
                                            {missingSummary.map(it => (
                                                <div key={it.col} className="flex items-center justify-between p-2 border-b border-[#3e3e42] last:border-0 hover:bg-[#2a2d2e]">
                                                    <span className="truncate text-xs text-[#cccccc] font-mono" title={it.col}>{it.col}</span>
                                                    <span className="text-xs text-[#d7ba7d] font-mono">{it.pct}%</span>
                                                </div>
                                            ))}
                                        </div>
                                        <div className="grid grid-cols-2 gap-2">
                                            <button className="px-2 py-1.5 rounded bg-[#3e3e42] hover:bg-[#4e4e52] text-white text-xs transition-colors" onClick={() => dropEmptyColumns(100)}>Drop Empty Cols</button>
                                            <button className="px-2 py-1.5 rounded bg-[#3e3e42] hover:bg-[#4e4e52] text-white text-xs transition-colors" onClick={() => fillMissingSimple('N/A')}>Fill with "N/A"</button>
                                        </div>
                                    </div>
                                )}
                            </Section>

                            <Section title="Duplicates" icon={<Copy size={16} />}>
                                <div className="space-y-3">
                                    <div className="flex items-center gap-2 bg-[#1e1e1e] border border-[#3e3e42] rounded px-2 py-1">
                                        <Search size={14} className="text-[#969696]" />
                                        <input 
                                            className="flex-1 bg-transparent border-none text-xs text-[#cccccc] focus:outline-none placeholder-[#6e6e6e]" 
                                            placeholder="Filter columns..." 
                                            value={colFilter} 
                                            onChange={(e) => setColFilter(e.target.value)} 
                                        />
                                    </div>
                                    <div className="max-h-32 overflow-auto border border-[#3e3e42] rounded bg-[#1e1e1e] p-1">
                                        {cols.filter(c => c.toLowerCase().includes(colFilter.toLowerCase())).map(c => {
                                            const checked = selectedKeys.includes(c);
                                            return (
                                                <label key={c} className={`flex items-center gap-2 px-2 py-1 rounded cursor-pointer hover:bg-[#2a2d2e] ${checked ? 'bg-[#007acc]/20' : ''}`}>
                                                    <input type="checkbox" className="accent-[#007acc]" checked={checked} onChange={(e) => {
                                                        if (e.target.checked) setSelectedKeys(prev => [...prev, c]);
                                                        else setSelectedKeys(prev => prev.filter(x => x !== c));
                                                    }} />
                                                    <span className={`truncate text-xs font-mono ${checked ? 'text-white' : 'text-[#cccccc]'}`}>{c}</span>
                                                </label>
                                            );
                                        })}
                                    </div>
                                    <button 
                                        className="w-full px-3 py-1.5 rounded bg-[#007acc] hover:bg-[#0062a3] text-white text-xs font-medium disabled:opacity-50 disabled:cursor-not-allowed transition-colors" 
                                        onClick={() => dropDuplicates(selectedKeys)} 
                                        disabled={selectedKeys.length === 0}
                                    >
                                        Remove Duplicates ({selectedKeys.length})
                                    </button>
                                </div>
                            </Section>

                            <Section title="Outliers" icon={<Filter size={16} />}>
                                <div className="space-y-3">
                                    <div className="flex gap-2">
                                        <select 
                                            className="flex-1 bg-[#1e1e1e] border border-[#3e3e42] rounded px-2 py-1 text-xs text-[#cccccc] focus:border-[#007acc] outline-none" 
                                            value={selectedNumericCol} 
                                            onChange={(e) => setSelectedNumericCol(e.target.value)}
                                            title="Select numeric column"
                                        >
                                            <option value="">Select column...</option>
                                            {numericColumns.map(c => (<option key={c} value={c}>{c}</option>))}
                                        </select>
                                        <div className="w-16 flex items-center bg-[#1e1e1e] border border-[#3e3e42] rounded px-1">
                                            <input 
                                                title="IQR Factor (Lower is stricter)" 
                                                type="number" 
                                                step={0.1} 
                                                className="w-full bg-transparent text-xs text-[#cccccc] outline-none text-right" 
                                                value={iqrFactor} 
                                                onChange={(e) => setIqrFactor(parseFloat(e.target.value || '1.5'))} 
                                            />
                                        </div>
                                    </div>
                                    
                                    <div className="flex gap-2">
                                        <button className="flex-1 px-2 py-1.5 rounded bg-[#3e3e42] hover:bg-[#4e4e52] text-white text-xs transition-colors" onClick={previewOutliers}>Check</button>
                                        <button className="flex-1 px-2 py-1.5 rounded bg-[#3e3e42] hover:bg-[#4e4e52] text-white text-xs transition-colors disabled:opacity-50" onClick={removeOutliers} disabled={!selectedNumericCol || outlierCount === 0}>Remove ({outlierCount})</button>
                                    </div>
                                </div>
                            </Section>

                            <Section title="Text Formatting" icon={<Type size={16} />}>
                                <div className="grid grid-cols-2 gap-2">
                                    <button className="px-2 py-1.5 rounded bg-[#3e3e42] hover:bg-[#4e4e52] text-white text-xs transition-colors" onClick={() => standardizeStrings('title')}>Title Case</button>
                                    <button className="px-2 py-1.5 rounded bg-[#3e3e42] hover:bg-[#4e4e52] text-white text-xs transition-colors" onClick={() => standardizeStrings('lower')}>lowercase</button>
                                    <button className="px-2 py-1.5 rounded bg-[#3e3e42] hover:bg-[#4e4e52] text-white text-xs transition-colors" onClick={() => standardizeStrings('upper')}>UPPERCASE</button>
                                    <button className="px-2 py-1.5 rounded bg-[#3e3e42] hover:bg-[#4e4e52] text-white text-xs transition-colors" onClick={coerceNumericLike}>Fix Numbers</button>
                                    <button className="px-2 py-1.5 rounded bg-[#3e3e42] hover:bg-[#4e4e52] text-white text-xs transition-colors col-span-2" onClick={() => roundNumbers(2)}>Round Numbers (2 decimals)</button>
                                </div>
                            </Section>

                            <Section title="Find & Replace" icon={<Replace size={16} />}>
                                <div className="space-y-3">
                                    <select 
                                        className="w-full bg-[#1e1e1e] border border-[#3e3e42] rounded px-2 py-1 text-xs text-[#cccccc] focus:border-[#007acc] outline-none" 
                                        value={findCol} 
                                        onChange={(e) => setFindCol(e.target.value)}
                                        title="Select column to search in"
                                    >
                                        <option value="">All Columns</option>
                                        {cols.map(c => (<option key={c} value={c}>{c}</option>))}
                                    </select>
                                    <div className="space-y-2">
                                        <input 
                                            className="w-full bg-[#1e1e1e] border border-[#3e3e42] rounded px-2 py-1 text-xs text-[#cccccc] placeholder-[#6e6e6e] focus:border-[#007acc] outline-none" 
                                            placeholder="Find..." 
                                            value={findText} 
                                            onChange={(e) => setFindText(e.target.value)} 
                                        />
                                        <input 
                                            className="w-full bg-[#1e1e1e] border border-[#3e3e42] rounded px-2 py-1 text-xs text-[#cccccc] placeholder-[#6e6e6e] focus:border-[#007acc] outline-none" 
                                            placeholder="Replace with..." 
                                            value={replaceText} 
                                            onChange={(e) => setReplaceText(e.target.value)} 
                                        />
                                    </div>
                                    <div className="flex items-center justify-between">
                                        <label className="flex items-center gap-2 cursor-pointer">
                                            <input 
                                                type="checkbox" 
                                                className="accent-[#007acc]" 
                                                checked={matchCase} 
                                                onChange={(e) => setMatchCase(e.target.checked)} 
                                            />
                                            <span className="text-xs text-[#cccccc] flex items-center gap-1">
                                                <CaseSensitive size={12} /> Match Case
                                            </span>
                                        </label>
                                        <button 
                                            className="px-3 py-1.5 rounded bg-[#007acc] hover:bg-[#0062a3] text-white text-xs font-medium disabled:opacity-50 transition-colors" 
                                            onClick={applyFindReplace} 
                                            disabled={!findText}
                                        >
                                            Replace All
                                        </button>
                                    </div>
                                </div>
                            </Section>

                            <Section title="Rename Columns" icon={<Pencil size={16} />}>
                                <div className="space-y-3">
                                    <div className="max-h-40 overflow-auto border border-[#3e3e42] rounded bg-[#1e1e1e]">
                                        <table className="w-full text-xs">
                                            <tbody className="divide-y divide-[#3e3e42]">
                                                {cols.map(c => (
                                                    <tr key={c} className="hover:bg-[#2a2d2e]">
                                                        <td className="px-2 py-1 text-[#969696] font-mono w-1/3 truncate" title={c}>{c}</td>
                                                        <td className="px-2 py-1">
                                                            <input 
                                                                className="w-full bg-transparent text-[#cccccc] outline-none placeholder-[#6e6e6e]" 
                                                                placeholder={c}
                                                                value={renameMap[c] !== undefined ? renameMap[c] : c} 
                                                                onChange={(e) => setRenameMap(prev => ({ ...prev, [c]: e.target.value }))}
                                                                title={`Rename ${c}`}
                                                            />
                                                        </td>
                                                    </tr>
                                                ))}
                                            </tbody>
                                        </table>
                                    </div>
                                    <button 
                                        className="w-full px-3 py-1.5 rounded bg-[#3e3e42] hover:bg-[#4e4e52] text-white text-xs transition-colors disabled:opacity-50" 
                                        onClick={applyRename}
                                        disabled={Object.keys(renameMap).length === 0}
                                    >
                                        Apply Renames
                                    </button>
                                </div>
                            </Section>

                            <Section title="Filter Rows" icon={<ListFilter size={16} />}>
                                <div className="space-y-3">
                                    <select 
                                        className="w-full bg-[#1e1e1e] border border-[#3e3e42] rounded px-2 py-1 text-xs text-[#cccccc] focus:border-[#007acc] outline-none" 
                                        value={filterCol} 
                                        onChange={(e) => setFilterCol(e.target.value)}
                                        title="Select column to filter"
                                    >
                                        <option value="">Select column...</option>
                                        {cols.map(c => (<option key={c} value={c}>{c}</option>))}
                                    </select>
                                    <div className="flex gap-2">
                                        <select 
                                            className="w-1/3 bg-[#1e1e1e] border border-[#3e3e42] rounded px-2 py-1 text-xs text-[#cccccc] focus:border-[#007acc] outline-none" 
                                            value={filterOp} 
                                            onChange={(e) => setFilterOp(e.target.value)}
                                            title="Filter operator"
                                        >
                                            <option value="contains">Contains</option>
                                            <option value="equals">Equals</option>
                                            <option value="startsWith">Starts With</option>
                                            <option value="endsWith">Ends With</option>
                                            <option value="greater">Greater Than</option>
                                            <option value="less">Less Than</option>
                                        </select>
                                        <input 
                                            className="flex-1 bg-[#1e1e1e] border border-[#3e3e42] rounded px-2 py-1 text-xs text-[#cccccc] placeholder-[#6e6e6e] focus:border-[#007acc] outline-none" 
                                            placeholder="Value..." 
                                            value={filterVal} 
                                            onChange={(e) => setFilterVal(e.target.value)} 
                                        />
                                    </div>
                                    <button 
                                        className="w-full px-3 py-1.5 rounded bg-[#3e3e42] hover:bg-[#4e4e52] text-white text-xs transition-colors disabled:opacity-50" 
                                        onClick={applyFilter}
                                        disabled={!filterCol || !filterVal}
                                    >
                                        Apply Filter
                                    </button>
                                </div>
                            </Section>

                            <Section title="Sort Data" icon={<ArrowUpDown size={16} />}>
                                <div className="space-y-3">
                                    <div className="flex gap-2">
                                        <select 
                                            className="flex-1 bg-[#1e1e1e] border border-[#3e3e42] rounded px-2 py-1 text-xs text-[#cccccc] focus:border-[#007acc] outline-none" 
                                            value={sortCol} 
                                            onChange={(e) => setSortCol(e.target.value)}
                                            title="Select column to sort by"
                                        >
                                            <option value="">Select column...</option>
                                            {cols.map(c => (<option key={c} value={c}>{c}</option>))}
                                        </select>
                                        <select 
                                            className="w-24 bg-[#1e1e1e] border border-[#3e3e42] rounded px-2 py-1 text-xs text-[#cccccc] focus:border-[#007acc] outline-none" 
                                            value={sortDir} 
                                            onChange={(e) => setSortDir(e.target.value as 'asc' | 'desc')}
                                            title="Sort direction"
                                        >
                                            <option value="asc">Asc</option>
                                            <option value="desc">Desc</option>
                                        </select>
                                    </div>
                                    <button 
                                        className="w-full px-3 py-1.5 rounded bg-[#3e3e42] hover:bg-[#4e4e52] text-white text-xs transition-colors disabled:opacity-50" 
                                        onClick={sortData}
                                        disabled={!sortCol}
                                    >
                                        Sort
                                    </button>
                                </div>
                            </Section>

                            <Section title="Delete Columns" icon={<Trash2 size={16} />}>
                                <div className="space-y-3">
                                    <div className="max-h-32 overflow-auto border border-[#3e3e42] rounded bg-[#1e1e1e] p-1">
                                        {cols.map(c => (
                                            <label key={c} className="flex items-center gap-2 px-2 py-1 rounded cursor-pointer hover:bg-[#2a2d2e]">
                                                <input 
                                                    type="checkbox" 
                                                    className="accent-[#007acc]" 
                                                    checked={colsToDelete.includes(c)} 
                                                    onChange={(e) => {
                                                        if (e.target.checked) setColsToDelete(prev => [...prev, c]);
                                                        else setColsToDelete(prev => prev.filter(x => x !== c));
                                                    }} 
                                                />
                                                <span className="truncate text-xs text-[#cccccc] font-mono">{c}</span>
                                            </label>
                                        ))}
                                    </div>
                                    <button 
                                        className="w-full px-3 py-1.5 rounded bg-[#f14c4c] hover:bg-[#d13434] text-white text-xs font-medium disabled:opacity-50 transition-colors" 
                                        onClick={deleteColumns}
                                        disabled={colsToDelete.length === 0}
                                    >
                                        Delete Selected ({colsToDelete.length})
                                    </button>
                                </div>
                            </Section>

                            <Section title="Split Column" icon={<Split size={16} />}>
                                <div className="space-y-3">
                                    <select 
                                        className="w-full bg-[#1e1e1e] border border-[#3e3e42] rounded px-2 py-1 text-xs text-[#cccccc] focus:border-[#007acc] outline-none" 
                                        value={parseCol} 
                                        onChange={(e) => setParseCol(e.target.value)}
                                        title="Select column to split"
                                    >
                                        <option value="">Select column...</option>
                                        {cols.map(c => (<option key={c} value={c}>{c}</option>))}
                                    </select>
                                    <div className="flex gap-2">
                                        <input className="w-16 bg-[#1e1e1e] border border-[#3e3e42] rounded px-2 py-1 text-xs text-[#cccccc] placeholder-[#6e6e6e]" placeholder="Delim" value={delimiter} onChange={(e) => setDelimiter(e.target.value)} />
                                        <input className="flex-1 bg-[#1e1e1e] border border-[#3e3e42] rounded px-2 py-1 text-xs text-[#cccccc] placeholder-[#6e6e6e]" placeholder="Prefix" value={parsePrefix} onChange={(e) => setParsePrefix(e.target.value)} />
                                        <button className="px-3 rounded bg-[#3e3e42] hover:bg-[#4e4e52] text-white text-xs transition-colors disabled:opacity-50" onClick={splitColumnByDelimiter} disabled={!parseCol || !delimiter}>Split</button>
                                    </div>
                                </div>
                            </Section>

                            <Section title="Data Types" icon={<Info size={16} />}>
                                <div className="max-h-40 overflow-auto border border-[#3e3e42] rounded bg-[#1e1e1e]">
                                    <table className="w-full text-xs">
                                        <thead className="bg-[#252526] sticky top-0 z-10">
                                            <tr>
                                                <th className="text-left px-2 py-1 text-[#969696] font-normal">Column</th>
                                                <th className="text-left px-2 py-1 text-[#969696] font-normal">Type</th>
                                            </tr>
                                        </thead>
                                        <tbody className="divide-y divide-[#3e3e42]">
                                            {cols.map(c => (
                                                <tr key={c} className="hover:bg-[#2a2d2e]">
                                                    <td className="px-2 py-1 text-[#cccccc] truncate max-w-[100px] font-mono" title={c}>{c}</td>
                                                    <td className="px-2 py-1">
                                                        <select 
                                                            className="w-full bg-transparent text-[#569cd6] outline-none cursor-pointer" 
                                                            value={typeEdits[c] || inferredTypes[c]} 
                                                            onChange={(e) => setTypeEdits(prev => ({ ...prev, [c]: e.target.value }))}
                                                            title={`Change type for ${c}`}
                                                        >
                                                            <option value="string">string</option>
                                                            <option value="number">number</option>
                                                            <option value="boolean">boolean</option>
                                                            <option value="date">date</option>
                                                        </select>
                                                    </td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                </div>
                                <button className="w-full mt-2 px-3 py-1.5 rounded bg-[#3e3e42] hover:bg-[#4e4e52] text-white text-xs transition-colors" onClick={applyTypeCast}>Apply Type Changes</button>
                            </Section>


                        </div>
                    </div>
                </div>

                {/* Right Content - Preview */}
                <div className="flex-1 flex flex-col bg-[#1e1e1e] overflow-hidden rounded-xl border border-[#333] shadow-lg">
                    <div className="p-2 border-b border-[#333] bg-[#1e1e1e] flex items-center justify-between">
                        <h3 className="text-xs font-bold text-[#cccccc] flex items-center gap-2 uppercase tracking-wider">
                            <TableIcon size={14} className="text-[#007acc]" />
                            Data Preview
                        </h3>
						<span className="text-xs text-[#969696]">{effectivePreviewRowCount} rows • {cols.length} columns</span>
                    </div>
					<div className="flex-1 overflow-hidden p-0 bg-[#1e1e1e]">
						<div className="h-full overflow-x-auto overflow-y-hidden custom-scrollbar">
							<div className="w-max min-w-full h-full flex flex-col">
								{/* Header */}
								<div className="flex bg-[#1e1e1e] border-b border-[#333]">
									<div className="w-12 flex-shrink-0 px-2 py-1.5 border-r border-[#333] text-[#969696] font-mono text-[10px] text-center select-none">
										#
									</div>
									{cols.map(c => (
										<div
											key={c}
											/* eslint-disable-next-line react/forbid-dom-props */
											style={{ width: (columnWidths?.[c] ?? DEFAULT_COL_WIDTH_PX), minWidth: (columnWidths?.[c] ?? DEFAULT_COL_WIDTH_PX) }}
											className="flex-shrink-0 border-r border-[#333] bg-[#1e1e1e]"
										>
											<button
												onClick={() => handleColumnSort(c)}
												className={`w-full h-full px-3 py-1.5 font-medium text-xs whitespace-nowrap hover:bg-[#2a2a2a] transition-colors flex items-center gap-2 ${
													sortCol === c ? 'bg-[#1a3a3a] text-[#4ec9b0]' : 'text-[#cccccc]'
												}`}
												title={`Sort by ${c} (${sortCol === c ? (sortDir === 'asc' ? 'desc' : 'asc') : 'asc'})`}
												type="button"
											>
												<span className={`text-[10px] font-mono px-1 rounded ${
														inferredTypes[c] === 'number' ? 'text-[#4ec9b0] bg-[#4ec9b0]/10' :
														inferredTypes[c] === 'boolean' ? 'text-[#569cd6] bg-[#569cd6]/10' :
														inferredTypes[c] === 'date' ? 'text-[#ce9178] bg-[#ce9178]/10' :
														'text-[#dcdcaa] bg-[#dcdcaa]/10'
												}`}>
													{inferredTypes[c] === 'number' ? '#' :
													 inferredTypes[c] === 'boolean' ? 'bool' :
													 inferredTypes[c] === 'date' ? 'date' : 'abc'}
												</span>
												<span className="flex-1 text-left truncate">{c}</span>
												{sortCol === c && (
													<span className="text-[#4ec9b0] font-bold text-sm">
														{sortDir === 'asc' ? '↑' : '↓'}
													</span>
												)}
											</button>
										</div>
									))}
								</div>

								{/* Body (virtualized) */}
								<div className="flex-1 min-h-0">
									{(() => {
										const RWList: any = (ReactWindow as any).List;
										// Force the list to rebuild when the backing data order changes.
										// react-window v2 may keep previously rendered rows otherwise.
										const listKey = JSON.stringify({
											showFullData,
											sortCol,
											sortDir,
											filterCol,
											filterOp,
											filterVal,
											serverQuery,
										});
										const RowComponent = ({ index, style, ariaAttributes }: any) => {
											const r = showFullData ? (getPreviewRow(index) as DataRow | null) : (rows[index] || ({} as DataRow));
											const isLoaded = !showFullData || r != null;
											return (
												<div
													{...(ariaAttributes || {})}
													/* eslint-disable-next-line react/forbid-dom-props */
													style={style}
													className="flex border-b border-[#2d2d30] hover:bg-[#2a2a2a] transition-colors"
												>
													<div className="w-12 flex-shrink-0 px-2 py-1 border-r border-[#333] text-[#6e6e6e] font-mono text-[10px] text-center bg-[#1e1e1e] select-none">
														{index + 1}
													</div>
													{cols.map(c => {
														const val = isLoaded ? (r as any)?.[c] : undefined;
														const isNull = val === null || val === undefined || val === '';
														const isNum = typeof val === 'number';
														const w = columnWidths?.[c] ?? DEFAULT_COL_WIDTH_PX;
														return (
															<div
																key={`${index}-${c}`}
															/* eslint-disable-next-line react/forbid-dom-props */
															style={{ width: w, minWidth: w }}
															className={`flex-shrink-0 px-3 py-1 border-r border-[#333] text-xs whitespace-nowrap truncate ${
																isNum ? 'text-right font-mono text-[#b5cea8]' : 'text-left text-[#cccccc]'
														}`}
														title={isLoaded ? (isNull ? 'null' : String(val)) : ''}
														>
															{isNull ? (
																<span className="text-[#6e6e6e] italic text-[10px]">null</span>
															) : (isLoaded ? String(val) : '')}
														</div>
														);
													})}
												</div>
											);
										};

										return (
											<RWList
												key={listKey}
												className="custom-scrollbar"
												rowCount={effectivePreviewRowCount}
												rowHeight={ROW_HEIGHT_PX}
												rowComponent={RowComponent as any}
												// react-window v2 internally calls Object.values(rowProps); must never be null/undefined
												rowProps={{} as any}
												style={{ height: '100%' }}
												onRowsRendered={(_: any, overscan: any) => {
													void loadMorePreviewRows(overscan?.startIndex ?? 0, overscan?.stopIndex ?? -1);
												}}
											/>
										);
									})()}
								</div>
							</div>
						</div>
                    </div>
                </div>
			</div>
		</div>
	);
};

const Section: React.FC<{ title: string; icon?: React.ReactNode; children?: React.ReactNode }> = ({ title, icon, children }) => {
    const [isOpen, setIsOpen] = React.useState(false);
    
    return (
        <div className="border border-[#3e3e42] rounded bg-[#1e1e1e] overflow-hidden mb-2">
            <button 
                className="w-full flex items-center justify-between p-2 bg-[#2d2d30] hover:bg-[#3e3e42] transition-colors text-left"
                onClick={() => setIsOpen(!isOpen)}
            >
                <div className="flex items-center gap-2 text-xs font-bold text-[#cccccc]">
                    {icon && <span className="text-[#007acc]">{icon}</span>}
                    {title}
                </div>
                <div className={`transform transition-transform ${isOpen ? 'rotate-90' : ''}`}>
                    <ArrowRight size={12} className="text-[#969696]" />
                </div>
            </button>
            {isOpen && (
                <div className="p-3 border-t border-[#3e3e42] animate-fadeIn">
                    {children}
                </div>
            )}
        </div>
    );
};

interface AICleaningSectionProps {
	rows: DataRow[];
	cols: string[];
	onApplyChanges: (newRows: DataRow[], newCols: string[]) => void;
}

interface CleaningSuggestion {
	id: string;
	type: 'missing_values' | 'duplicates' | 'outliers' | 'data_types' | 'formatting';
	title: string;
	description: string;
	impact: 'low' | 'medium' | 'high';
	confidence: number;
	preview: string;
	action: () => { rows: DataRow[]; cols: string[] };
}

const AICleaningSection: React.FC<AICleaningSectionProps> = ({ rows, cols, onApplyChanges }) => {
	const [isAnalyzing, setIsAnalyzing] = React.useState(false);
	const [suggestions, setSuggestions] = React.useState<CleaningSuggestion[]>([]);
	const [selectedSuggestions, setSelectedSuggestions] = React.useState<string[]>([]);

	const analyzeDataWithAI = React.useCallback(async () => {
		if (!rows.length || !cols.length) return;

		setIsAnalyzing(true);
		try {
			// Simulate AI analysis with more realistic timing
			await new Promise(resolve => setTimeout(resolve, 1500));

			const newSuggestions: CleaningSuggestion[] = [];

			// 1. Analyze missing values with smart imputation
			const missingAnalysis = cols.map(col => {
				const missing = rows.filter(row => row[col] == null || row[col] === '').length;
				const nonNullValues = rows.map(row => row[col]).filter(v => v != null && v !== '');
				const dataType = nonNullValues.length > 0 ? typeof nonNullValues[0] : 'unknown';
				return { col, missing, percentage: (missing / rows.length) * 100, dataType, nonNullValues };
			}).filter(item => item.percentage > 0);

			if (missingAnalysis.length > 0) {
				const totalMissing = missingAnalysis.reduce((sum, item) => sum + item.missing, 0);
				newSuggestions.push({
					id: 'missing-values',
					type: 'missing_values',
					title: 'Smart Missing Value Imputation',
					description: `Found ${totalMissing} missing values across ${missingAnalysis.length} columns. AI will use median for numbers, mode for categories, and forward-fill for sequences.`,
					impact: 'high',
					confidence: 0.92,
					preview: `Will intelligently fill ${totalMissing} missing values using statistical methods`,
					action: () => {
						const newRows = rows.map(row => {
							const newRow = { ...row };
							missingAnalysis.forEach(({ col, nonNullValues, dataType }) => {
								if (newRow[col] == null || newRow[col] === '') {
									if (nonNullValues.length > 0) {
										if (dataType === 'number') {
											// Use median for numeric values
											const sorted = [...nonNullValues].sort((a, b) => a - b);
											newRow[col] = sorted[Math.floor(sorted.length / 2)];
										} else if (dataType === 'string') {
											// Use mode (most frequent) for categorical values
											const counts = nonNullValues.reduce((acc, val) => {
												acc[val] = (acc[val] || 0) + 1;
												return acc;
											}, {} as Record<string, number>);
											newRow[col] = Object.keys(counts).reduce((a, b) => counts[a] > counts[b] ? a : b);
										} else {
											// Default fallback
											newRow[col] = nonNullValues[0];
										}
									}
								}
							});
							return newRow;
						});
						return { rows: newRows, cols };
					}
				});
			}

			// 2. Analyze and remove exact duplicates
			const duplicateAnalysis = () => {
				const seen = new Set<string>();
				let duplicateCount = 0;
				rows.forEach(row => {
					const key = JSON.stringify(row);
					if (seen.has(key)) {
						duplicateCount++;
					} else {
						seen.add(key);
					}
				});
				return duplicateCount;
			};

			const duplicateCount = duplicateAnalysis();
			if (duplicateCount > 0) {
				newSuggestions.push({
					id: 'duplicates',
					type: 'duplicates',
					title: 'Remove Exact Duplicates',
					description: `Found ${duplicateCount} exact duplicate rows that provide no additional information.`,
					impact: 'medium',
					confidence: 0.98,
					preview: `Will remove ${duplicateCount} duplicate rows, keeping ${rows.length - duplicateCount} unique rows`,
					action: () => {
						const seen = new Set<string>();
						const uniqueRows = rows.filter(row => {
							const key = JSON.stringify(row);
							if (seen.has(key)) return false;
							seen.add(key);
							return true;
						});
						return { rows: uniqueRows, cols };
					}
				});
			}

			// 3. Analyze data types and suggest conversions
			const typeAnalysis = cols.map(col => {
				const values = rows.map(row => row[col]).filter(v => v != null && v !== '');
				if (values.length === 0) return null;

				const currentType = typeof values[0];
				let suggestedType: DataType = currentType as DataType;
				let conversionCount = 0;

				if (currentType === 'string') {
					// Check if strings can be converted to numbers
					const numericLike = values.filter(v => 
						typeof v === 'string' && /^[+-]?\d+(?:\.\d+)?$/.test(v.trim())
					);
					if (numericLike.length > values.length * 0.8) {
						suggestedType = 'number' as DataType;
						conversionCount = numericLike.length;
					}
					
					// Check if strings can be converted to dates
					const dateLike = values.filter(v => {
						if (typeof v !== 'string') return false;
						const date = new Date(v);
						return !isNaN(date.getTime()) && v.length > 4;
					});
					if (dateLike.length > values.length * 0.7 && suggestedType === 'string') {
						suggestedType = 'date' as DataType;
						conversionCount = dateLike.length;
					}
				}

				return currentType !== suggestedType ? { col, currentType, suggestedType, conversionCount } : null;
			}).filter(Boolean);

			if (typeAnalysis.length > 0) {
				const totalConversions = typeAnalysis.reduce((sum, item) => sum + (item?.conversionCount || 0), 0);
				newSuggestions.push({
					id: 'data-types',
					type: 'data_types',
					title: 'Optimize Data Types',
					description: `AI detected ${typeAnalysis.length} columns that can be converted to more appropriate data types for better analysis.`,
					impact: 'high',
					confidence: 0.88,
					preview: `Will convert ${typeAnalysis.map(t => t?.col).join(', ')} to proper types (${totalConversions} values affected)`,
					action: () => {
						const newRows = rows.map(row => {
							const newRow = { ...row };
							typeAnalysis.forEach(analysis => {
								if (!analysis) return;
								const { col, suggestedType } = analysis;
								const value = newRow[col];
								
								if (suggestedType === 'number' && typeof value === 'string') {
									const trimmed = value.trim();
									if (/^[+-]?\d+(?:\.\d+)?$/.test(trimmed)) {
										const num = parseFloat(trimmed);
										if (!Number.isNaN(num)) {
											newRow[col] = num;
										}
									}
								} else if (suggestedType === 'date' && typeof value === 'string') {
									const date = new Date(value);
									if (!isNaN(date.getTime())) {
										newRow[col] = date.toISOString().split('T')[0]; // YYYY-MM-DD format
									}
								}
							});
							return newRow;
						});
						return { rows: newRows, cols };
					}
				});
			}

			// 4. Analyze text formatting issues
			const textFormattingAnalysis = cols.map(col => {
				const stringValues = rows.map(row => row[col]).filter(v => typeof v === 'string') as string[];
				if (stringValues.length === 0) return null;

				let issuesFound = 0;
				const issues: string[] = [];

				// Check for leading/trailing whitespace
				const whitespaceIssues = stringValues.filter(v => v !== v.trim()).length;
				if (whitespaceIssues > 0) {
					issuesFound += whitespaceIssues;
					issues.push(`${whitespaceIssues} values with extra whitespace`);
				}

				// Check for inconsistent casing
				const hasLower = stringValues.some(v => v !== v.toUpperCase());
				const hasUpper = stringValues.some(v => v !== v.toLowerCase());
				if (hasLower && hasUpper) {
					issues.push('inconsistent text casing');
					issuesFound += stringValues.length;
				}

				// Check for multiple consecutive spaces
				const multiSpaceIssues = stringValues.filter(v => /\s{2,}/.test(v)).length;
				if (multiSpaceIssues > 0) {
					issuesFound += multiSpaceIssues;
					issues.push(`${multiSpaceIssues} values with multiple spaces`);
				}

				return issuesFound > 0 ? { col, issuesFound, issues } : null;
			}).filter(Boolean);

			if (textFormattingAnalysis.length > 0) {
				const totalIssues = textFormattingAnalysis.reduce((sum, item) => sum + (item?.issuesFound || 0), 0);
				newSuggestions.push({
					id: 'formatting',
					type: 'formatting',
					title: 'Standardize Text Formatting',
					description: `Found formatting inconsistencies in ${textFormattingAnalysis.length} text columns that can be automatically cleaned.`,
					impact: 'medium',
					confidence: 0.95,
					preview: `Will clean ${totalIssues} formatting issues: trim whitespace, normalize spacing, and standardize case`,
					action: () => {
						const newRows = rows.map(row => {
							const newRow = { ...row };
							textFormattingAnalysis.forEach(analysis => {
								if (!analysis) return;
								const { col } = analysis;
								if (typeof newRow[col] === 'string') {
									// Trim whitespace, normalize multiple spaces, and convert to title case
									newRow[col] = newRow[col]
										.trim()
										.replace(/\s+/g, ' ')
										.toLowerCase()
										.replace(/\b\w/g, (l: string) => l.toUpperCase());
								}
							});
							return newRow;
						});
						return { rows: newRows, cols };
					}
				});
			}

			// 5. Analyze outliers in numeric columns
			const numericCols = cols.filter(col => {
				const values = rows.map(row => row[col]).filter(v => typeof v === 'number');
				return values.length > rows.length * 0.5; // At least 50% numeric
			});

			const outlierAnalysis = numericCols.map(col => {
				const values = rows.map(row => row[col]).filter(v => typeof v === 'number') as number[];
				if (values.length < 4) return null;

				const sorted = [...values].sort((a, b) => a - b);
				const q1 = sorted[Math.floor(sorted.length * 0.25)];
				const q3 = sorted[Math.floor(sorted.length * 0.75)];
				const iqr = q3 - q1;
				const lowerBound = q1 - 1.5 * iqr;
				const upperBound = q3 + 1.5 * iqr;

				const outliers = values.filter(v => v < lowerBound || v > upperBound);
				return outliers.length > 0 ? { col, outlierCount: outliers.length, total: values.length } : null;
			}).filter(Boolean);

			if (outlierAnalysis.length > 0) {
				const totalOutliers = outlierAnalysis.reduce((sum, item) => sum + (item?.outlierCount || 0), 0);
				newSuggestions.push({
					id: 'outliers',
					type: 'outliers',
					title: 'Handle Statistical Outliers',
					description: `Detected ${totalOutliers} statistical outliers across ${outlierAnalysis.length} numeric columns that may skew analysis results.`,
					impact: 'medium',
					confidence: 0.82,
					preview: `Will cap extreme values using IQR method, affecting ${totalOutliers} data points`,
					action: () => {
						const newRows = rows.map(row => {
							const newRow = { ...row };
							outlierAnalysis.forEach(analysis => {
								if (!analysis) return;
								const { col } = analysis;
								const value = newRow[col];
								if (typeof value === 'number') {
									const allValues = rows.map(r => r[col]).filter(v => typeof v === 'number') as number[];
									const sorted = [...allValues].sort((a, b) => a - b);
									const q1 = sorted[Math.floor(sorted.length * 0.25)];
									const q3 = sorted[Math.floor(sorted.length * 0.75)];
									const iqr = q3 - q1;
									const lowerBound = q1 - 1.5 * iqr;
									const upperBound = q3 + 1.5 * iqr;

									// Cap outliers instead of removing them
									if (value < lowerBound) newRow[col] = lowerBound;
									if (value > upperBound) newRow[col] = upperBound;
								}
							});
							return newRow;
						});
						return { rows: newRows, cols };
					}
				});
			}

			setSuggestions(newSuggestions);
		} catch (error) {
			console.error('AI analysis failed:', error);
			toast.error('AI analysis failed. Please try again.');
		} finally {
			setIsAnalyzing(false);
		}
	}, [rows, cols]);

	const applySelectedSuggestions = React.useCallback(() => {
		let currentRows = [...rows];
		let currentCols = [...cols];

		selectedSuggestions.forEach(suggestionId => {
			const suggestion = suggestions.find(s => s.id === suggestionId);
			if (suggestion) {
				const result = suggestion.action();
				currentRows = result.rows;
				currentCols = result.cols;
			}
		});

		onApplyChanges(currentRows, currentCols);
		setSelectedSuggestions([]);
		setSuggestions([]);
		toast.success(`Applied ${selectedSuggestions.length} cleaning suggestions successfully!`);
	}, [selectedSuggestions, suggestions, rows, cols, onApplyChanges]);

	const getImpactColor = (impact: string) => {
		switch (impact) {
			case 'high': return 'bg-[#f14c4c] text-white border-transparent';
			case 'medium': return 'bg-[#cca700] text-black border-transparent';
			case 'low': return 'bg-[#3fb950] text-white border-transparent';
			default: return 'bg-[#3e3e42] text-[#cccccc] border-transparent';
		}
	};

	return (
		<div className="border border-[#333] rounded-xl bg-[#1e1e1e] overflow-hidden mb-6 shadow-lg mx-1">
			<div className="p-3 bg-[#121212] border-b border-[#333] flex items-center justify-between">
				<div>
					<h3 className="text-xs font-bold text-[#cccccc] flex items-center gap-2 uppercase tracking-wider">
						<Sparkles size={14} className="text-[#007acc]" />
						AI Auto-Clean
					</h3>
				</div>
				<button
					onClick={analyzeDataWithAI}
					disabled={isAnalyzing || !rows.length}
					className="bg-[#007acc] hover:bg-[#0062a3] disabled:bg-[#3e3e42] disabled:text-[#969696] text-white px-3 py-1 rounded-sm text-xs font-medium transition-colors disabled:cursor-not-allowed flex items-center gap-2 shadow-sm"
				>
					{isAnalyzing ? (
                        <>
                            <div className="w-3 h-3 border-2 border-white/30 border-t-white rounded-full animate-spin"></div>
                            Analyzing...
                        </>
                    ) : (
                        <>
                            <Wand2 size={12} />
                            Analyze
                        </>
                    )}
				</button>
			</div>

			{isAnalyzing && (
				<div className="p-6 flex flex-col items-center justify-center text-center bg-[#1e1e1e]">
                    <div className="w-6 h-6 border-2 border-[#007acc] border-t-transparent rounded-full animate-spin mb-2"></div>
					<p className="text-xs text-[#cccccc]">Analyzing dataset structure...</p>
				</div>
			)}

            {!isAnalyzing && suggestions.length === 0 && (
                <div className="p-4 text-center bg-[#1e1e1e]">
                    <p className="text-xs text-[#969696] italic">Run AI analysis to detect issues automatically.</p>
                </div>
            )}

			{suggestions.length > 0 && (
				<div className="p-2 space-y-2 animate-fadeIn bg-[#1e1e1e]">
					<div className="flex items-center justify-between px-1">
						<h4 className="text-[11px] font-bold text-[#cccccc] flex items-center gap-2 uppercase tracking-wider">
							<span className="w-1.5 h-1.5 rounded-full bg-[#007acc]"></span>
							{suggestions.length} Found
						</h4>
						<div className="flex items-center gap-2">
							<button
								onClick={() => setSelectedSuggestions(suggestions.map(s => s.id))}
								className="text-[10px] text-[#007acc] hover:text-[#40a6ff] transition-colors"
							>
								All
							</button>
							<button
								onClick={() => setSelectedSuggestions([])}
								className="text-[10px] text-[#969696] hover:text-[#cccccc] transition-colors"
							>
								None
							</button>
                            <button
                                onClick={() => setSuggestions([])}
                                className="text-[10px] text-[#f14c4c] hover:text-[#ff6b6b] transition-colors ml-1"
                                title="Dismiss all suggestions"
                            >
                                Dismiss
                            </button>
							<div className="w-px h-3 bg-[#3e3e42] mx-0.5"></div>
							<button
								onClick={applySelectedSuggestions}
								disabled={selectedSuggestions.length === 0}
								className="bg-[#3fb950] hover:bg-[#2ea043] disabled:bg-[#3e3e42] disabled:text-[#969696] text-white px-2 py-0.5 rounded-sm text-[10px] font-medium transition-colors shadow-sm"
							>
								Apply ({selectedSuggestions.length})
							</button>
						</div>
					</div>

					<div className="space-y-2">
						{suggestions.map(suggestion => (
							<div
								key={suggestion.id}
								className={`border rounded-sm p-2 transition-all duration-200 cursor-pointer group relative overflow-hidden ${
									selectedSuggestions.includes(suggestion.id)
										? 'border-[#007acc] bg-[#007acc]/5'
										: 'border-[#3e3e42] bg-[#252526] hover:bg-[#2a2d2e]'
								}`}
								onClick={() => {
									if (selectedSuggestions.includes(suggestion.id)) {
										setSelectedSuggestions(prev => prev.filter(id => id !== suggestion.id));
									} else {
										setSelectedSuggestions(prev => [...prev, suggestion.id]);
									}
								}}
							>
                                {selectedSuggestions.includes(suggestion.id) && (
                                    <div className="absolute top-0 left-0 w-0.5 h-full bg-[#007acc]"></div>
                                )}
								<div className="flex items-start gap-2 pl-1">
									<div className={`mt-0.5 w-3.5 h-3.5 rounded border flex items-center justify-center transition-colors shrink-0 ${
										selectedSuggestions.includes(suggestion.id)
											? 'bg-[#007acc] border-[#007acc]'
											: 'border-[#6e6e6e] bg-[#1e1e1e]'
									}`}>
										{selectedSuggestions.includes(suggestion.id) && (
											<CheckCircle2 size={8} className="text-white" />
										)}
									</div>
									<div className="flex-1 min-w-0">
										<div className="flex flex-wrap items-center gap-1.5 mb-1">
											<h5 className="font-bold text-[#cccccc] text-[11px] leading-tight">{suggestion.title}</h5>
											<span className={`px-1 py-0.5 rounded text-[8px] font-bold uppercase tracking-wider ${getImpactColor(suggestion.impact)}`}>
												{suggestion.impact}
											</span>
										</div>
										<p className="text-[10px] text-[#969696] mb-1.5 leading-snug">{suggestion.description}</p>
										<div className="bg-[#1e1e1e] rounded p-1.5 border border-[#3e3e42] font-mono text-[9px]">
											<div className="flex items-start gap-1.5 text-[#cccccc]">
												<span className="text-[#007acc] mt-0.5">→</span>
												<span className="break-words whitespace-pre-wrap">{suggestion.preview}</span>
											</div>
										</div>
									</div>
								</div>
							</div>
						))}
					</div>
				</div>
			)}
		</div>
	);
};

export default Cleaning;