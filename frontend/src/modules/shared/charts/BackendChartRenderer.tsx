import React from 'react';
import { ChartContainer } from '../ChartContainer';
import { BarChart } from './index';
import { LineChart } from './LineChart';
import { DonutChart } from './DonutChart';
import { KpiChart } from './KpiChart';

export type ChartType = 'bar' | 'line' | 'donut' | 'pie' | 'scatter' | 'histogram' | 'boxplot' | 'heatmap' | 'kpi';

interface BackendChartRendererProps {
	type: ChartType;
	chartData: any; // Chart data from backend
	title?: string;
	subtitle?: string;
	width?: number;
	height?: number;
	showLegend?: boolean;
	showGrid?: boolean;
	horizontal?: boolean;
	smooth?: boolean;
	showDots?: boolean;
	status?: 'loading' | 'ready' | 'error' | 'no_data';
	message?: string;
}

export const BackendChartRenderer: React.FC<BackendChartRendererProps> = React.memo(({
	type,
	chartData,
	title,
	subtitle,
	width,
	height,
	showLegend = true,
	showGrid = true,
	horizontal = false,
	smooth = true,
	showDots = true,
	status = 'ready',
	message
}) => {
	// Convert backend chart data to format expected by our chart components
	const convertBackendData = (data: any) => {
		if (!data) {
			return [];
		}
		
		// Handle the specific format returned by our backend: { data: [...], type: "bar" }
		if (data.data && Array.isArray(data.data)) {
			// Prefer preserving backend-provided keys (x/y/size/series), but ensure category/value exist.
			return data.data.map((item: any, index: number) => {
				const category = item?.category ?? item?.label ?? item?.name ?? item?.x ?? `Item ${index + 1}`;
				const value = item?.value ?? item?.y ?? item?.count ?? item?.data ?? 0;
				return {
					...item,
					category: String(category),
					value: Number(value) || 0,
				};
			});
		}
		
		// Handle direct array format from backend
		if (Array.isArray(data) && data.length > 0) {
			// Preserve row fields; ensure category/value exist when possible.
			return data.map((item: any, index: number) => {
				if (item && typeof item === 'object') {
					const category = item?.category ?? item?.label ?? item?.name ?? item?.x ?? `Item ${index + 1}`;
					const value = item?.value ?? item?.y ?? item?.count ?? item?.data;
					return {
						...item,
						category: String(category),
						value: typeof value === 'number' ? value : Number(value ?? 0) || 0,
					};
				}
				return { category: `Item ${index + 1}`, value: 0 };
			});
		}
		
		// If it's plotly data, try to convert it
		if (data.x && data.y && Array.isArray(data.x) && Array.isArray(data.y)) {
			return data.x.map((category: any, index: number) => ({
				category: String(category),
				value: Number(data.y[index]) || 0
			}));
		}
		
		// Handle object with x/y arrays (Plotly-style) or other formats
		if (typeof data === 'object' && !Array.isArray(data)) {
			// Try to find arrays in the object
			const keys = Object.keys(data);
			const possibleXKeys = ['x', 'categories', 'labels', 'names'];
			const possibleYKeys = ['y', 'values', 'data', 'counts'];
			
			let xArray: any[] | null = null;
			let yArray: any[] | null = null;
			
			// Find x and y arrays
			for (const key of possibleXKeys) {
				if (data[key] && Array.isArray(data[key])) {
					xArray = data[key];
					break;
				}
			}
			
			for (const key of possibleYKeys) {
				if (data[key] && Array.isArray(data[key])) {
					yArray = data[key];
					break;
				}
			}
			
			if (xArray && yArray && xArray.length === yArray.length) {
				return xArray.map((category: any, index: number) => ({
					category: String(category),
					value: Number(yArray![index]) || 0
				}));
			}
			
			// If no x/y arrays found, try to convert the object directly
			if (keys.length > 0) {
				return keys.map(key => ({
					category: String(key),
					value: Number(data[key]) || 0
				})).filter(item => !isNaN(item.value));
			}
		}
		return [];
	};

	const convertedData = convertBackendData(chartData);
	// Use converted data directly
	const finalData = convertedData;

	// Show loading state
	if (status === 'loading') {
		return (
			<ChartContainer title={title} subtitle={subtitle}>
				{() => (
					<div className="flex items-center justify-center h-full">
						<div className="text-center">
							<div className="w-8 h-8 border-2 border-blue-400 border-t-transparent rounded-full animate-spin mx-auto mb-4"></div>
							<p className="text-gray-400">Generating chart...</p>
						</div>
					</div>
				)}
			</ChartContainer>
		);
	}

	// Show error state
	if (status === 'error') {
		return (
			<ChartContainer title={title} subtitle={subtitle}>
				{() => (
					<div className="flex items-center justify-center h-full text-red-400">
						<div className="text-center">
							<div className="w-16 h-16 bg-red-900/30 rounded-full flex items-center justify-center mx-auto mb-4">
								<svg className="w-8 h-8" fill="none" stroke="currentColor" viewBox="0 0 24 24">
									<path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
								</svg>
							</div>
							<p className="text-sm">Chart Error</p>
							{message && <p className="text-xs text-gray-500 mt-1">{message}</p>}
						</div>
					</div>
				)}
			</ChartContainer>
		);
	}

	// Show no data state
	const shouldShowNoData = status === 'no_data' || !chartData || (finalData.length === 0);
	
	if (shouldShowNoData) {
		return (
			<ChartContainer title={title} subtitle={subtitle}>
				{() => (
					<div className="flex items-center justify-center h-full text-gray-400">
						<div className="text-center">
							<div className="w-16 h-16 bg-gray-700 rounded-full flex items-center justify-center mx-auto mb-4">
								<svg className="w-8 h-8 text-gray-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
									<path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2zm0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" />
								</svg>
							</div>
							<p className="text-sm">No data available</p>
							{message && <p className="text-xs text-gray-500 mt-1">{message}</p>}
						</div>
					</div>
				)}
			</ChartContainer>
		);
	}

	// Memoize the render function to prevent unnecessary re-renders
	const renderChart = React.useCallback((size: { width: number; height: number }) => {
		const commonProps = {
			data: finalData,
			title: '',
			subtitle: '',
			width: size.width,
			height: size.height,
			showLegend,
			showGrid
		};

		switch (type) {
			case 'bar':
				return (
					<BarChart
						{...commonProps}
						horizontal={horizontal}
					/>
				);
			case 'kpi':
				return (
					<KpiChart
						data={finalData as any}
						compact={true}
					/>
				);
			case 'line':
				return (
					<LineChart
						{...commonProps}
						smooth={smooth}
						showDots={showDots}
					/>
				);
			case 'donut':
			case 'pie':
				return (
					<DonutChart
						{...commonProps}
						innerRadius={type === 'donut' ? '55%' : 0}
					/>
				);
			case 'scatter':
			case 'histogram':
			case 'boxplot':
			case 'heatmap':
				// For now, fall back to bar chart for unsupported types
				return (
					<BarChart
						{...commonProps}
						horizontal={horizontal}
					/>
				);
			default:
				return (
					<div className="flex items-center justify-center h-full text-gray-400">
						Unsupported chart type: {type}
					</div>
				);
		}
	}, [finalData, showLegend, showGrid, type, horizontal, smooth, showDots]);

	return (
		<ChartContainer title={title} subtitle={subtitle}>
			{renderChart}
		</ChartContainer>
	);
});

BackendChartRenderer.displayName = 'BackendChartRenderer';