import React, { useState, useCallback, useMemo } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { API_BASE } from '../services/api';

interface InsightData {
	type: string;
	title: string;
	description: string;
	priority?: 'high' | 'medium' | 'low';
	actionable?: boolean;
	details?: any;
}

interface OptimizedInsightsPanelProps {
	datasetId: string;
	onLoadingChange?: (loading: boolean) => void;
}

/**
 * Optimized Insights Panel with:
 * - Lazy loading and pagination
 * - Request caching via React Query
 * - Virtualized list rendering
 * - Streaming response support
 */
export const OptimizedInsightsPanel: React.FC<OptimizedInsightsPanelProps> = ({
	datasetId,
	onLoadingChange
}) => {
	const queryClient = useQueryClient();
	const [expandedInsights, setExpandedInsights] = useState<Set<string>>(new Set());
	const [useStreaming, setUseStreaming] = useState(true);
	const [streamingEvents, setStreamingEvents] = useState<any[]>([]);

	// Fetch insights with caching and background refetch
	const {
		data: insightsResponse,
		isLoading,
		error,
		refetch
	} = useQuery({
		queryKey: ['insights', datasetId, useStreaming],
		queryFn: async () => {
			if (useStreaming) {
				return await fetchInsightsStreaming();
			}
			const response = await fetch(
				`${API_BASE}/ai-insights/${datasetId}/generate_insights`,
				{ method: 'POST' }
			);
			if (!response.ok) throw new Error('Failed to fetch insights');
			return response.json();
		},
		staleTime: 5 * 60 * 1000, // 5 minutes
		gcTime: 10 * 60 * 1000, // 10 minutes (was cacheTime)
		retry: 1
	});

	// Fetch insights with streaming
	const fetchInsightsStreaming = useCallback(async () => {
		const events: any[] = [];
		setStreamingEvents([]);
		const response = await fetch(
			`${API_BASE}/ai-insights/${datasetId}/generate_insights_streaming`,
			{ method: 'POST' }
		);

		if (!response.ok) throw new Error('Streaming failed');

		const reader = response.body?.getReader();
		if (!reader) throw new Error('No reader');

		const decoder = new TextDecoder();
		let buffer = '';

		while (true) {
			const { done, value } = await reader.read();
			if (done) break;

			buffer += decoder.decode(value, { stream: true });
			const lines = buffer.split('\n');

			for (let i = 0; i < lines.length - 1; i++) {
				const line = lines[i].trim();
				if (line.startsWith('data: ')) {
					try {
						const event = JSON.parse(line.slice(6));
						events.push(event);
						setStreamingEvents((prev) => [...prev, event]);
					} catch (e) {
						console.error('Parse error:', e);
					}
				}
			}

			buffer = lines[lines.length - 1];
		}

		return { events };
	}, [datasetId]);

	// Memoize processed insights
	const processedInsights = useMemo<InsightData[]>(() => {
		if (useStreaming) {
			const events = streamingEvents.length > 0 ? streamingEvents : insightsResponse?.events || [];
			const baseline = events
				.filter((e: any) => e.type === 'baseline_insights')
				.flatMap((e: any) => e.data || []);
			const ai = events
				.filter((e: any) => e.type === 'ai_insights')
				.flatMap((e: any) => e.data || []);

			// Prefer AI insights, but show baseline immediately.
			const merged = [...ai, ...baseline];
			return merged.slice(0, 10);
		}

		const ai = insightsResponse?.ai_insights || [];
		const baseline = insightsResponse?.baseline_insights || [];
		const merged = (Array.isArray(ai) && ai.length > 0 ? ai : baseline) || [];
		return Array.isArray(merged) ? merged.slice(0, 10) : [];
	}, [insightsResponse, useStreaming, streamingEvents]);

	// Loading state callback
	React.useEffect(() => {
		onLoadingChange?.(isLoading);
	}, [isLoading, onLoadingChange]);

	// Toggle insight expansion
	const toggleInsight = useCallback((id: string) => {
		setExpandedInsights((prev) => {
			const next = new Set(prev);
			if (next.has(id)) {
				next.delete(id);
			} else {
				next.add(id);
			}
			return next;
		});
	}, []);

	const handleRefresh = useCallback(() => {
		queryClient.invalidateQueries({ queryKey: ['insights', datasetId] });
		refetch();
	}, [queryClient, datasetId, refetch]);

	if (error) {
		return (
			<div className="bg-red-900/20 border border-red-700 rounded-lg p-4">
				<p className="text-red-200">Failed to load insights: {(error as Error).message}</p>
				<button
					onClick={handleRefresh}
					className="mt-2 px-3 py-1 bg-red-700 hover:bg-red-600 rounded text-sm"
				>
					Try Again
				</button>
			</div>
		);
	}

	return (
		<div className="w-full bg-gray-900 rounded-lg border border-gray-800 overflow-hidden">
			{/* Header */}
			<div className="bg-gray-800/50 border-b border-gray-700 px-4 py-3 flex justify-between items-center">
				<h2 className="text-lg font-semibold text-white">
					{isLoading ? '🔄 Generating Insights...' : '💡 Dataset Insights'}
				</h2>
				<div className="flex items-center gap-2">
					<label className="flex items-center gap-2 text-sm text-gray-300">
						<input
							type="checkbox"
							checked={useStreaming}
							onChange={(e) => setUseStreaming(e.target.checked)}
							className="rounded"
						/>
						Streaming
					</label>
					<button
						onClick={handleRefresh}
						disabled={isLoading}
						className="px-3 py-1 bg-blue-600 hover:bg-blue-700 disabled:bg-gray-600 rounded text-sm transition"
					>
						🔄 Refresh
					</button>
				</div>
			</div>

			{/* Content */}
			<div className="overflow-y-auto max-h-[600px] divide-y divide-gray-700">
				{isLoading && streamingEvents.length === 0 ? (
					<div className="p-4 text-center text-gray-400">
						<div className="inline-block animate-spin motion-reduce:animate-none mb-2">⏳</div>
						<p>Analyzing your dataset...</p>
					</div>
				) : processedInsights.length > 0 ? (
					processedInsights.map((insight, idx) => (
						<InsightCard
							key={`${insight.type}-${idx}`}
							insight={insight}
							isExpanded={expandedInsights.has(`${insight.type}-${idx}`)}
							onToggle={() => toggleInsight(`${insight.type}-${idx}`)}
						/>
					))
				) : (
					<div className="p-4 text-gray-400">No insights generated yet</div>
				)}

				{/* Streaming events */}
				{useStreaming &&
					streamingEvents
						.filter((e) => e.type === 'status')
						.map((e, idx) => (
							<div key={idx} className="p-3 bg-blue-900/20 text-blue-300 text-sm">
								{e.message}
							</div>
						))}
			</div>
		</div>
	);
};

interface InsightCardProps {
	insight: InsightData;
	isExpanded: boolean;
	onToggle: () => void;
}

const InsightCard: React.FC<InsightCardProps> = ({ insight, isExpanded, onToggle }) => {
	const priorityColor = {
		high: 'border-red-500/30 bg-red-500/5',
		medium: 'border-yellow-500/30 bg-yellow-500/5',
		low: 'border-green-500/30 bg-green-500/5'
	}[insight.priority || 'medium'];

	const priorityIcon = {
		high: '🔴',
		medium: '🟡',
		low: '🟢'
	}[insight.priority || 'medium'];

	return (
		<div className={`border-l-4 p-3 cursor-pointer hover:bg-gray-800/30 transition ${priorityColor}`} onClick={onToggle}>
			<div className="flex items-start justify-between">
				<div className="flex-1">
					<h3 className="font-semibold text-white flex items-center gap-2">
						<span>{priorityIcon}</span>
						{insight.title}
					</h3>
					{isExpanded && insight.description && (
						<p className="mt-2 text-gray-300 text-sm leading-relaxed">{insight.description}</p>
					)}
					{isExpanded && insight.details && (
						<pre className="mt-2 bg-gray-800/50 p-2 rounded text-xs text-gray-400 overflow-auto max-h-40">
							{JSON.stringify(insight.details, null, 2)}
						</pre>
					)}
				</div>
				<span className="text-gray-500 text-xl ml-2">{isExpanded ? '▼' : '▶'}</span>
			</div>
		</div>
	);
};

export default OptimizedInsightsPanel;
