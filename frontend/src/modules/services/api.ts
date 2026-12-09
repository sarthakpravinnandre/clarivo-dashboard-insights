import axios from 'axios';

// De-dupe identical GETs fired back-to-back (e.g., React 18 StrictMode double-invoking effects)
type InFlight<T> = { startedAt: number; promise: Promise<T> };
const inFlightGets = new Map<string, InFlight<any>>();
const DEDUPE_WINDOW_MS = 800;

const stableStringify = (value: any): string => {
	if (value === null || value === undefined) return String(value);
	if (typeof value !== 'object') return JSON.stringify(value);
	if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
	const keys = Object.keys(value).sort();
	return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify((value as any)[k])}`).join(',')}}`;
};

async function dedupedAxiosGet<T>(url: string, params?: any): Promise<T> {
	const key = `${url}::${stableStringify(params || {})}`;
	const now = Date.now();
	const existing = inFlightGets.get(key);
	if (existing && now - existing.startedAt < DEDUPE_WINDOW_MS) {
		return existing.promise;
	}

	let promise!: Promise<T>;
	promise = (async () => {
		try {
			const resp = await axios.get(url, { params });
			return resp.data as T;
		} finally {
			// Only clear if we're still the latest stored promise
			const current = inFlightGets.get(key);
			if (current?.promise === promise) inFlightGets.delete(key);
		}
	})();

	inFlightGets.set(key, { startedAt: now, promise });
	return promise;
}

// Production FastAPI backend (Vercel project: clarivo-dashboard-insights-6tm7)
export const PRODUCTION_API_ORIGIN = 'https://clarivo-dashboard-insights-6tm7.vercel.app';

// Resolve API base in this priority:
// 1) Electron preload: window.clarivo.apiBase (production desktop)
// 2) REACT_APP_API_BASE or REACT_APP_API_BASE_URL (dev/custom overrides)
// 3) On localhost/Electron -> http://127.0.0.1:8000; on hosted web -> production FastAPI origin
const isLocalHost =
	typeof window !== 'undefined' &&
	(window.location.hostname === 'localhost' ||
		window.location.hostname === '127.0.0.1' ||
		window.location.protocol === 'file:');

const runtimeBase = (
    typeof window !== 'undefined' && (window as any)?.clarivo?.apiBase
) || process.env.REACT_APP_API_BASE
 || process.env.REACT_APP_API_BASE_URL
 || (isLocalHost ? 'http://127.0.0.1:8000' : PRODUCTION_API_ORIGIN);

// Normalize so `/api/v1` is appended exactly once, even if the override already includes it.
const stripTrailingSlashes = (value: string) => value.replace(/\/+$/, '');
const originBase = stripTrailingSlashes(runtimeBase || '').replace(/\/api\/v1$/, '');

export const API_BASE = originBase ? `${originBase}/api/v1` : '/api/v1';

// WebSocket origin derived from the same backend (used by Real-Time Data).
export const WS_BASE = originBase
	? `${originBase.replace(/^http:/i, 'ws:').replace(/^https:/i, 'wss:')}/ws/realtime`
	: '/ws/realtime';

// Helpful debug so we can see where the frontend is calling
try { console.info('[Clarivo] API_BASE ->', API_BASE); } catch {}

export type DatasetItem = { 
	id: string; 
	name: string; 
	rows: number;
	columns: number;
	size: number;
	uploaded_at: string;
	status: string;
};

export type PreviewResponse = {
	data: Array<Record<string, any>>;
	columns: string[];
	total_rows: number;
	showing_rows: number;
	offset?: number;
	row_ids?: Array<number | null>;
};

export type DatasetCellPatch = { dataset_id: string; row_id: number; column: string; value: any };
export type ChatResponse = { response: string; timestamp: string; charts?: any[] };
export type PreprocessingStep = { action?: string; details?: any; rows_removed?: number };
export type PreprocessingHistoryItem = {
	executed_at: string;
	plan: Record<string, any>;
	steps: PreprocessingStep[];
	rows_before?: number;
	rows_after?: number;
	columns?: string[];
	ai_plan_applied?: boolean;
	data_quality?: Record<string, any>;
	summary?: Record<string, any>;
};
export type DatasetMetadata = DatasetItem & {
	column_info?: any[];
	summary?: Record<string, any>;
	data_quality?: Record<string, any>;
	preprocessing_history?: PreprocessingHistoryItem[];
};

export type PreprocessPlanPayload = {
	nulls?: {
		strategy?: string;
		fill_value?: number | null;
		per_column?: Record<string, string>;
	};
	outliers?: {
		enabled?: boolean;
		method?: string;
		threshold?: number;
		columns?: string[];
	};
	type_coercion?: {
		overrides?: Record<string, string>;
	};
};

export type PreprocessOptions = {
	plan?: PreprocessPlanPayload;
	ai_instructions?: string;
	dry_run?: boolean;
	preview_rows?: number;
};

export type PreprocessReport = {
	steps: PreprocessingStep[];
	rows_before: number;
	rows_after: number;
	columns: string[];
	analysis?: Record<string, any>;
	preview?: Array<Record<string, any>>;
	plan?: Record<string, any>;
	dry_run: boolean;
	ai_plan_applied?: boolean;
};

// Chart types and interfaces
export async function listDatasets(): Promise<DatasetItem[]> {
	const resp = await axios.get(`${API_BASE}/datasets`);
	const data = Array.isArray(resp.data) ? resp.data : [];
	return data.map((d: any) => ({ 
		id: d.id, 
		name: d.name,
		rows: d.rows || 0,
		columns: d.columns || 0,
		size: d.size || 0,
		uploaded_at: d.uploaded_at || '',
		status: d.status || 'unknown'
	}));
}

export type PreviewQueryParams = {
	limit?: number;
	offset?: number;
	sort_col?: string;
	sort_dir?: 'asc' | 'desc';
	filter_col?: string;
	filter_op?: 'contains' | 'equals' | 'startsWith' | 'endsWith' | 'greater' | 'less';
	filter_val?: string;
	filter_case_sensitive?: boolean;
};

export async function getPreview(datasetId: string, limit: number = 500, query?: PreviewQueryParams): Promise<PreviewResponse> {
	const params = { limit, ...(query || {}) };
	const pv = await dedupedAxiosGet<any>(`${API_BASE}/datasets/${datasetId}/preview`, params);
	return normalizePreviewResponse(pv);
}

export async function getFullData(datasetId: string, limit: number = 10000, offset: number = 0, query?: PreviewQueryParams): Promise<PreviewResponse> {
	const params = { limit, offset, ...(query || {}) };
	const pv = await dedupedAxiosGet<any>(`${API_BASE}/datasets/${datasetId}/full-data`, params);
	return normalizePreviewResponse(pv);
}

const normalizeColumns = (columns: any): string[] => {
	if (!Array.isArray(columns)) return [];
	return columns
		.map((c) => {
			if (typeof c === 'string') return c;
			if (c && typeof c === 'object') {
				return String((c as any).name ?? (c as any).column ?? (c as any).label ?? '');
			}
			return String(c ?? '');
		})
		.map((c) => c.trim())
		.filter(Boolean);
};

const normalizePreviewResponse = (pv: any): PreviewResponse => {
	const data = Array.isArray(pv?.data) ? pv.data : [];
	const columns = normalizeColumns(pv?.columns);
	const total_rows = typeof pv?.total_rows === 'number' ? pv.total_rows : data.length;
	const showing_rows = typeof pv?.showing_rows === 'number' ? pv.showing_rows : data.length;
	const offset = typeof pv?.offset === 'number' ? pv.offset : undefined;
	// IMPORTANT: preserve index alignment with `data`.
	// Do NOT filter, otherwise ids shift and edits can target the wrong row.
	const row_ids = Array.isArray(pv?.row_ids)
		? (pv.row_ids as any[]).map((x) => {
			const n = Number(x);
			return Number.isFinite(n) ? n : null;
		})
		: undefined;
	return { data, columns, total_rows, showing_rows, offset, row_ids };
};

export async function uploadFile(file: File): Promise<DatasetItem> {
	const formData = new FormData();
	formData.append('file', file);
	
	console.log(`[API] Uploading file: ${file.name} (${file.size} bytes) to ${API_BASE}/datasets/upload`);
	
	try {
        const resp = await axios.post(`${API_BASE}/datasets/upload`, formData, {
            // Increase timeout to allow very large files over slower disks/IO
            timeout: 10 * 60 * 1000, // 10 minutes
			headers: {
				'Content-Type': 'multipart/form-data',
			},
			onUploadProgress: (progressEvent) => {
				const percentCompleted = Math.round((progressEvent.loaded * 100) / (progressEvent.total || 1));
				console.log(`[API] Upload progress: ${percentCompleted}%`);
			}
		});
		
		console.log(`[API] Upload response:`, resp.data);
		const d = resp.data || {};
		return {
			id: d.id,
			name: d.name,
			rows: d.rows || 0,
			columns: d.columns || 0,
			size: d.size || 0,
			uploaded_at: d.uploaded_at || '',
			status: d.status || 'unknown',
		};
	} catch (error: any) {
		console.error(`[API] Upload error:`, error);
		
		// Enhance error with more specific information
		if (error.code === 'ECONNABORTED') {
			throw new Error('Upload timeout - file may be too large or connection is slow');
		} else if (error.code === 'NETWORK_ERROR' || !error.response) {
			throw new Error('Network error - please check your connection and ensure the backend is running');
		} else {
			throw error; // Re-throw with original error details
		}
	}
}

export async function testConnection(): Promise<boolean> {
	try {
		console.log(`[API] Testing connection to ${API_BASE}/datasets`);
		const resp = await axios.get(`${API_BASE}/datasets`, { timeout: 5000 });
		console.log(`[API] Connection test successful:`, resp.status);
		return true;
	} catch (error: any) {
		console.error(`[API] Connection test failed:`, error);
		return false;
	}
}

export async function chatWithDataset(datasetId: string, query: string): Promise<ChatResponse> {
	const payload: any = { query, dataset_id: datasetId };
	const resp = await axios.post(`${API_BASE}/datasets/${datasetId}/chat`, payload);
	return resp.data as ChatResponse;
}

export async function getDatasetMetadata(datasetId: string): Promise<DatasetMetadata> {
	const resp = await axios.get(`${API_BASE}/datasets/${datasetId}`);
	return resp.data as DatasetMetadata;
}

// --- AI chart generation (NL → chart suggestions) ---

export type AIGeneratedChartSuggestion = {
	chart_type: string;
	title?: string;
	x_column?: string;
	y_column?: string;
	reason?: string;
	confidence?: number;
};

export type AIGenerateChartsResponse = {
	suggestions: AIGeneratedChartSuggestion[];
	generated_at: string;
};

export async function aiGenerateCharts(datasetId: string, prompt: string, action: 'auto-generate' | 'customize' = 'auto-generate'): Promise<AIGenerateChartsResponse> {
	const resp = await axios.post(`${API_BASE}/datasets/${datasetId}/ai_generate`, {
		dataset_id: datasetId,
		prompt,
		action,
	});
	return resp.data as AIGenerateChartsResponse;
}

export async function preprocessDataset(datasetId: string, payload: PreprocessOptions): Promise<PreprocessReport> {
	const resp = await axios.post(`${API_BASE}/datasets/${datasetId}/preprocess`, payload);
	return resp.data as PreprocessReport;
}

// --- Safe Auto-Clean v1 (deterministic, reversible) ---

export type AutoCleanV1PlanRequest = {
	preview_rows?: number;
	case_mode?: 'lower' | 'upper';
	iqr_factor?: number;
	null_likes?: string[];
};

export type AutoCleanV1PlanResponse = {
	profile: string;
	operations: Array<{ op: string; notes?: string }>;
	stats: {
		rows_before: number;
		rows_after: number;
		duplicates_removed: number;
		null_like_cells_to_null: number;
		outliers_flagged_rows: number;
	};
	sql: { select_sql: string };
	preview: Array<Record<string, any>>;
	meta?: Record<string, any>;
};

export type AutoCleanV1ApplyRequest = {
	case_mode?: 'lower' | 'upper';
	iqr_factor?: number;
	null_likes?: string[];
};

export type AutoCleanV1ApplyResponse = {
	status: 'success';
	source_dataset_id: string;
	new_dataset_id: string;
	new_dataset_name?: string;
	new_table_name?: string;
	rows_after: number;
	outliers_flagged_rows: number;
	sql?: { create_table_sql?: string };
	meta?: Record<string, any>;
};

export async function autoCleanV1Plan(datasetId: string, payload: AutoCleanV1PlanRequest): Promise<AutoCleanV1PlanResponse> {
	const resp = await axios.post(`${API_BASE}/datasets/${datasetId}/auto-clean/v1/plan`, payload);
	return resp.data as AutoCleanV1PlanResponse;
}

export async function autoCleanV1Apply(datasetId: string, payload: AutoCleanV1ApplyRequest): Promise<AutoCleanV1ApplyResponse> {
	const resp = await axios.post(`${API_BASE}/datasets/${datasetId}/auto-clean/v1/apply`, payload);
	return resp.data as AutoCleanV1ApplyResponse;
}

// --- Visualization (server-side full-dataset series) ---

export type VisualizationSeriesRequest = {
	chart_type: string;
	x_column: string;
	y_column?: string | null;
	z_column?: string | null;
	aggregation?: 'avg' | 'sum' | 'min' | 'max';
	top_n?: number;
	max_points?: number;
	bins?: number;
};

export type VisualizationSeriesResponse = {
	chart_type: string;
	x_column: string;
	y_column?: string | null;
	z_column?: string | null;
	meta?: Record<string, any>;
	data: Array<Record<string, any>>;
};

export async function getVisualizationSeries(
	datasetId: string,
	payload: VisualizationSeriesRequest
): Promise<VisualizationSeriesResponse> {
	const resp = await axios.post(`${API_BASE}/datasets/${datasetId}/visualization/series`, payload);
	return resp.data as VisualizationSeriesResponse;
}

export async function patchDatasetData(
	datasetId: string,
	patches: DatasetCellPatch[]
): Promise<{ status: string; applied_rows: number }> {
	const resp = await axios.patch(`${API_BASE}/datasets/${datasetId}/data/patch`, { dataset_id: datasetId, patches });
	return resp.data as { status: string; applied_rows: number };
}

export async function addDatasetRow(
	datasetId: string,
	rowData: Record<string, any>
): Promise<{ status: string; row_id: number }> {
	const resp = await axios.post(`${API_BASE}/datasets/${datasetId}/data/add-row`, { dataset_id: datasetId, row_data: rowData });
	return resp.data as { status: string; row_id: number };
}

export async function deleteDatasetRow(
	datasetId: string,
	rowId: number
): Promise<{ status: string }> {
	const resp = await axios.delete(`${API_BASE}/datasets/${datasetId}/data/delete-row/${rowId}`);
	return resp.data as { status: string };
}

export async function addDatasetColumn(
	datasetId: string,
	columnName: string,
	columnType?: string
): Promise<{ status: string }> {
	const resp = await axios.post(`${API_BASE}/datasets/${datasetId}/data/add-column`, { 
		dataset_id: datasetId, 
		column_name: columnName, 
		column_type: columnType || "VARCHAR" 
	});
	return resp.data as { status: string };
}

export async function deleteDatasetColumn(
	datasetId: string,
	columnName: string
): Promise<{ status: string }> {
	const resp = await axios.delete(`${API_BASE}/datasets/${datasetId}/data/delete-column/${columnName}`);
	return resp.data as { status: string };
}

export type CleaningOperation = { op: string; params?: Record<string, any> };

export async function executeCleaningOperations(
	datasetId: string,
	operations: CleaningOperation[]
): Promise<{ status: string; applied_ops: number }> {
	const resp = await axios.post(`${API_BASE}/datasets/${datasetId}/clean/execute`, {
		dataset_id: datasetId,
		operations,
	});
	return resp.data as { status: string; applied_ops: number };
}

export async function downloadDatasetCsv(datasetId: string, filename?: string): Promise<void> {
	const resp = await axios.get(`${API_BASE}/datasets/${datasetId}/export`, {
		params: { format: 'csv' },
		responseType: 'blob'
	});
	const blob = resp.data;
	const url = window.URL.createObjectURL(blob);
	const link = document.createElement('a');
	link.href = url;
	link.download = filename || `dataset_${datasetId}.csv`;
	document.body.appendChild(link);
	link.click();
	document.body.removeChild(link);
	window.URL.revokeObjectURL(url);
}

// --- Dataset Discovery API ---

export type DiscoveredDataset = {
	id: string;
	name: string;
	file_path: string;
	file_name: string;
	extension: string;
	size: number;
	rows: number;
	columns: number;
	column_info: Array<{ name: string; type: string }>;
	created_at: string;
	modified_at: string;
	uploaded_at: string;
	status: string;
	error_message?: string;
	discovered: boolean;
	source_path: string;
};

export type DiscoverDatasetsResponse = {
	status: string;
	discovered_count: number;
	datasets: DiscoveredDataset[];
};

export async function discoverDatasets(scanDepth: number = 3): Promise<DiscoverDatasetsResponse> {
	console.log(`[API] Discovering datasets with scanDepth=${scanDepth}`);
	const resp = await axios.get(`${API_BASE}/datasets/discover/scan`, {
		params: { scan_depth: scanDepth }
	});
	return resp.data as DiscoverDatasetsResponse;
}

export async function importDiscoveredDataset(filePath: string): Promise<DatasetItem> {
	console.log(`[API] Importing discovered dataset from: ${filePath}`);
	const resp = await axios.post(`${API_BASE}/datasets/discover/import`, undefined, {
		params: { file_path: filePath }
	});
	return resp.data as DatasetItem;
}

export async function listDiscoveredDatasets(): Promise<{ status: string; discovered_datasets: Record<string, any> }> {
	console.log(`[API] Listing discovered datasets`);
	const resp = await axios.get(`${API_BASE}/datasets/discover/list`);
	return resp.data;
}

// --- Dashboard Insights (Filter & Historical Comparison) API ---

export type DashboardFilterCombo = {
	Season: string;
	Cell: string;
	Country: string;
	Supplier: string;
};

export type DashboardFiltersMetadata = {
	source: string;
	total_rows: number;
	total_combinations: number;
	filter_options: {
		Season: string[];
		Cell: string[];
		Country: string[];
		Supplier: string[];
	};
	combinations: DashboardFilterCombo[];
	metrics: string[];
};

export type MetricComparison = {
	metric: string;
	unit: string;
	polarity: string;
	current: number | null;
	previous: number | null;
	current_formatted: string;
	previous_formatted: string;
	absolute_change: number | null;
	percent_change: number | null;
	delta_formatted: string;
	direction: string;
	outcome: 'improvement' | 'concern' | 'stable' | 'incomplete';
	significance: 'critical' | 'significant' | 'moderate' | 'minor' | 'unavailable';
	missing_periods: string[];
};

export type DashboardInsightResult = {
	filter_key: string;
	filters: DashboardFilterCombo;
	found: boolean;
	has_current: boolean;
	has_previous: boolean;
	health_status: 'healthy' | 'watch' | 'critical' | 'incomplete' | 'missing';
	health_score: number;
	comparisons: Record<string, MetricComparison>;
	patterns: Array<{ pattern: string; severity: string; detail: string }>;
	data_quality_issues: Array<{ type: string; column?: string; period?: string; message: string }>;
	insights: {
		executive_summary: string;
		ai_narrative: string;
		key_insights: string[];
		improvements: string[];
		concerns: string[];
		stable_metrics: string[];
		incomplete_metrics: string[];
		recommended_actions: string[];
	};
	verification: {
		passed: boolean;
		mode: string;
		provider: string;
		llm_attempted?: boolean;
		checks: Array<{ check: string; passed: boolean; detail: string }>;
	};
	provider: string;
	generated_at: string;
};

export type BatchDashboardInsightsResponse = {
	batch_metadata: {
		total_requested: number;
		total_processed: number;
		dataset_rows: number;
		generated_at: string;
		use_llm: boolean;
	};
	batch_summary: {
		status_counts: Record<string, number>;
		total_data_quality_issues: number;
		top_performing: Array<{ filter_key: string; filters: DashboardFilterCombo; health_score: number; summary: string }>;
		highest_risk: Array<{ filter_key: string; filters: DashboardFilterCombo; health_score: number; summary: string }>;
	};
	results: DashboardInsightResult[];
	results_by_filter_key: Record<string, DashboardInsightResult>;
	export_path?: string;
};

export async function getDashboardFilters(datasetId?: string): Promise<DashboardFiltersMetadata> {
	return dedupedAxiosGet<DashboardFiltersMetadata>(`${API_BASE}/dashboard-insights/filters`, datasetId ? { dataset_id: datasetId } : undefined);
}

export async function analyzeDashboardFilter(payload: {
	season: string;
	cell: string;
	country: string;
	supplier: string;
	dataset_id?: string;
	use_llm?: boolean;
}): Promise<DashboardInsightResult> {
	const resp = await axios.post(`${API_BASE}/dashboard-insights/analyze`, payload);
	return resp.data as DashboardInsightResult;
}

export async function batchAnalyzeDashboard(payload: {
	filter_combinations?: DashboardFilterCombo[];
	dataset_id?: string;
	use_llm?: boolean;
	export_outputs?: boolean;
}): Promise<BatchDashboardInsightsResponse> {
	const resp = await axios.post(`${API_BASE}/dashboard-insights/batch`, payload);
	return resp.data as BatchDashboardInsightsResponse;
}

export async function seedDashboardSampleDataset(): Promise<{ status: string; dataset_id: string; name: string }> {
	const resp = await axios.post(`${API_BASE}/dashboard-insights/seed-sample-dataset`);
	return resp.data;
}


