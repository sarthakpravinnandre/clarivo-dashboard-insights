import { useQuery, useQueryClient, UseQueryResult } from '@tanstack/react-query';
import { useCallback } from 'react';
import { API_BASE } from '../modules/services/api';

/**
 * Optimized hook for fetching dataset insights
 * Features:
 * - Automatic caching (5 min staleTime, 10 min gcTime)
 * - Background refetching
 * - Request deduplication
 * - Error handling and retry logic
 */
export const useDatasetInsights = (
	datasetId: string,
	options?: {
		useRag?: boolean;
		useOllama?: boolean;
		enabled?: boolean;
	}
): UseQueryResult<any, Error> => {
	return useQuery({
		queryKey: ['insights', datasetId, options?.useRag, options?.useOllama],
		queryFn: async () => {
			const params = new URLSearchParams({
				use_rag: String(options?.useRag ?? true),
				use_ollama: String(options?.useOllama ?? true)
			});


			const response = await fetch(
				`${API_BASE}/ai-insights/${datasetId}/generate_insights?${params}`,
				{ method: 'POST' }
			);

			if (!response.ok) {
				throw new Error(`Insights fetch failed: ${response.statusText}`);
			}

			return response.json();
		},
		enabled: options?.enabled !== false,
		staleTime: 5 * 60 * 1000, // 5 minutes
		gcTime: 10 * 60 * 1000, // Keep in cache for 10 minutes
		retry: 1,
		retryDelay: 1000
	});
};

/**
 * Hook for asking questions about datasets with RAG
 */
export const useDatasetQuestion = () => {
	const queryClient = useQueryClient();

	return useCallback(
		async (datasetId: string, question: string) => {
			try {
				const response = await fetch(
					`${API_BASE}/ai-insights/${datasetId}/ask_question`,
					{
						method: 'POST',
						headers: { 'Content-Type': 'application/json' },
						body: JSON.stringify({ question })
					}
				);

				if (!response.ok) throw new Error('Question fetch failed');

				const data = await response.json();

				// Update cache with new question/answer
				queryClient.setQueryData(['question', datasetId, question], data);

				return data;
			} catch (error) {
				console.error('Error asking question:', error);
				throw error;
			}
		},
		[queryClient]
	);
};

/**
 * Hook for streaming insights with real-time updates
 */
export const useStreamingInsights = (
	datasetId: string,
	question?: string,
	onEvent?: (event: any) => void
) => {
	const queryClient = useQueryClient();

	return useCallback(async () => {
		try {
			const params = new URLSearchParams();
			if (question) params.append('question', question);

			const response = await fetch(
				`${API_BASE}/ai-insights/${datasetId}/generate_insights_streaming?${params}`,
				{ method: 'POST' }
			);

			if (!response.ok) throw new Error('Streaming failed');

			const reader = response.body?.getReader();
			if (!reader) throw new Error('No response body');

			const decoder = new TextDecoder();
			let buffer = '';
			const events: any[] = [];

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
							onEvent?.(event);

							// Update cache with partial results
							if (event.type === 'ai_insights') {
								queryClient.setQueryData(['insights', datasetId], {
									insights: event.data,
									rag_context_used: true,
									streaming: true
								});
							}
						} catch (e) {
							console.error('Parse error:', e);
						}
					}
				}

				buffer = lines[lines.length - 1];
			}

			return events;
		} catch (error) {
			console.error('Streaming error:', error);
			throw error;
		}
	}, [datasetId, question, onEvent, queryClient]);
};

/**
 * Hook for prefetching insights (for performance optimization)
 */
export const usePrefetchInsights = (datasetId: string) => {
	const queryClient = useQueryClient();

	return useCallback(() => {
		queryClient.prefetchQuery({
			queryKey: ['insights', datasetId],
			queryFn: async () => {
				const response = await fetch(
					`${API_BASE}/ai-insights/${datasetId}/generate_insights`,
					{ method: 'POST' }
				);
				if (!response.ok) throw new Error('Prefetch failed');
				return response.json();
			},
			staleTime: 5 * 60 * 1000
		});
	}, [queryClient, datasetId]);
};

/**
 * Hook to manage insights cache
 */
export const useInsightsCache = () => {
	const queryClient = useQueryClient();

	return {
		invalidate: useCallback(
			(datasetId: string) => {
				queryClient.invalidateQueries({ queryKey: ['insights', datasetId] });
			},
			[queryClient]
		),
		clear: useCallback(() => {
			queryClient.removeQueries({ queryKey: ['insights'] });
		}, [queryClient]),
		getCached: useCallback(
			(datasetId: string) => {
				return queryClient.getQueryData(['insights', datasetId]);
			},
			[queryClient]
		)
	};
};
