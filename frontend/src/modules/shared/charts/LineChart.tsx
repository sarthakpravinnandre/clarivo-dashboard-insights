import React from 'react';
import {
	LineChart as RechartsLineChart,
	Line,
	XAxis,
	YAxis,
	CartesianGrid,
	Tooltip,
	Legend,
	ResponsiveContainer
} from 'recharts';
import { ChartDataPoint, getChartColor, formatNumber, truncateCategory } from '../chartUtils';

interface LineChartProps {
    data: ChartDataPoint[] & Array<{ forecast?: number | null }>;
	title?: string;
	subtitle?: string;
	width?: number;
	height?: number;
	smooth?: boolean;
	showDots?: boolean;
	showLegend?: boolean;
	showGrid?: boolean;
	colorScheme?: 'default' | 'gradient' | 'categorical' | 'performance' | 'monochrome' | 'pastel' | 'vibrant';
	accentColor?: string;
    seriesKeys?: string[];
    seriesLabels?: Record<string, string>;
	rightAxisKeys?: string[];
    compact?: boolean;
}

export const LineChart: React.FC<LineChartProps> = ({
	data,
	title,
	subtitle,
	width,
	height,
	smooth = true,
	showDots = true,
	showLegend = true,
	showGrid = true,
	colorScheme = 'default',
	accentColor,
    seriesKeys,
    seriesLabels,
	rightAxisKeys,
    compact = false
}) => {
	if (!data || data.length === 0) {
		return (
			<div className="flex items-center justify-center h-full text-gray-400">
				<div className="text-center">
					<div className="w-12 h-12 bg-gray-700 rounded-full flex items-center justify-center mx-auto mb-3">
						<svg className="w-6 h-6 text-gray-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
							<path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" />
						</svg>
					</div>
					<p className="text-sm">No data available</p>
				</div>
			</div>
		);
	}

	// Custom tooltip
	const CustomTooltip = ({ active, payload, label }: any) => {
		if (active && payload && payload.length) {
			return (
				<div className="bg-gray-900/95 backdrop-blur-sm border border-gray-700/60 rounded-lg p-3 shadow-2xl">
					<p className="text-white font-semibold text-sm mb-1">{label}</p>
					{payload.map((entry: any, index: number) => (
						<p key={index} className="text-sm text-gray-200">
							<span className="font-semibold">{entry.name}</span>: {formatNumber(entry.value)}
						</p>
					))}
				</div>
			);
		}
		return null;
	};

	// Custom axis tick
	const CustomAxisTick = ({ x, y, payload, ...props }: any) => {
		const text = truncateCategory(payload.value);
		return (
			<g transform={`translate(${x},${y})`}>
				<text
					x={0}
					y={0}
					dy={16}
					textAnchor="middle"
					fill="#9ca3af"
					fontSize={12}
				>
					{text}
				</text>
			</g>
		);
	};

const chartData = data.map((item) => ({ ...item }));
const pointCount = chartData.length;
const hasForecast = chartData.some((d: any) => d.forecast !== undefined && d.forecast !== null);

const rightAxisSet = new Set((rightAxisKeys || []).filter(Boolean));
const hasRightAxis = rightAxisSet.size > 0;

const reservedKeys = ['category', 'forecast'];
const derivedSeries = seriesKeys && seriesKeys.length > 0
	? [...seriesKeys]
	: Array.from(new Set(
			chartData.flatMap((point) =>
				Object.keys(point).filter((key) => {
					if (reservedKeys.includes(key)) return false;
					const value = (point as Record<string, any>)[key];
					return typeof value === 'number';
				})
			)
		));

if (derivedSeries.length === 0) {
	derivedSeries.push('value');
}

const primaryColor = accentColor || getChartColor(0);
const forecastColor = getChartColor(derivedSeries.length + 1);

const resolvedShowDots = showDots && pointCount <= 160;
const resolvedSmooth = pointCount > 60 ? true : smooth;
const tickInterval = pointCount > 24 ? Math.ceil(pointCount / 12) : 0;

const formatSeriesLabel = (key: string) => {
	if (seriesLabels?.[key]) return seriesLabels[key];
	return key
		.replace(/([a-z0-9])([A-Z])/g, '$1 $2')
		.replace(/_/g, ' ')
		.replace(/\s+/g, ' ')
		.replace(/^\w/, (c) => c.toUpperCase());
};

const getLineColor = (key: string, index: number) => {
	if (index === 0 && accentColor) return accentColor;
	return getChartColor(index);
};

const getLineStyle = (key: string) => {
	if (/average|trend|baseline|benchmark/i.test(key)) {
		return { strokeDasharray: '5 4' };
	}
	return {};
};

	const isCompact = compact || (!title && !subtitle);
	const containerClass = isCompact ? 'w-full h-full flex flex-col' : 'w-full h-full p-2 flex flex-col';
	const showTitle = !isCompact && !!title;
	const showSubtitle = !isCompact && !!subtitle;
	const contentClass = 'flex-1 w-full';
	const chartMargin = isCompact
		? { top: 4, right: 12, bottom: 32, left: 8 }
		: { top: 20, right: 30, left: 20, bottom: 60 };
	const axisHeight = isCompact ? 42 : 60;

	return (
		<div className={containerClass}>
			{showTitle && (
				<h3 className="text-lg font-bold bg-gradient-to-r from-white via-gray-100 to-gray-300 bg-clip-text text-transparent mb-3">{title}</h3>
			)}
			{showSubtitle && (
				<p className="text-sm text-gray-400 mb-2">{subtitle}</p>
			)}
			
			<div className={`${contentClass} transition-all duration-300`}>
				<ResponsiveContainer width="100%" height="100%">
					<RechartsLineChart
						data={chartData}
						margin={chartMargin}
					>
						{showGrid && (
							<CartesianGrid 
								strokeDasharray="3 3" 
								stroke="#374151" 
								opacity={0.3}
							/>
						)}
						<XAxis 
							dataKey="category"
							tick={<CustomAxisTick />}
							axisLine={{ stroke: '#374151' }}
							tickLine={{ stroke: '#374151' }}
							height={axisHeight}
							interval={tickInterval}
						/>
						<YAxis 
							yAxisId="left"
							tickFormatter={formatNumber}
							tick={{ fill: '#9ca3af', fontSize: 12 }}
							axisLine={{ stroke: '#374151' }}
							tickLine={{ stroke: '#374151' }}
							domain={['dataMin', 'dataMax']}
							allowDataOverflow={false}
						/>
						{hasRightAxis && (
							<YAxis
								yAxisId="right"
								orientation="right"
								tickFormatter={formatNumber}
								tick={{ fill: '#9ca3af', fontSize: 12 }}
								axisLine={{ stroke: '#374151' }}
								tickLine={{ stroke: '#374151' }}
								domain={['dataMin', 'dataMax']}
								allowDataOverflow={false}
							/>
						)}
						<Tooltip content={<CustomTooltip />} />
						{showLegend && (
							<Legend 
								verticalAlign="top" 
								height={36}
							/>
						)}
						{derivedSeries.map((key, index) => (
							<Line 
								key={key}
								type={resolvedSmooth ? "monotone" : "linear"}
								dataKey={key}
								name={formatSeriesLabel(key)}
								stroke={getLineColor(key, index)}
								strokeWidth={2.5}
								dot={resolvedShowDots ? { r: 4, fill: getLineColor(key, index), fillOpacity: 0.8 } : false}
								activeDot={{ r: 7, fillOpacity: 1 }}
								isAnimationActive={false}
								yAxisId={hasRightAxis && rightAxisSet.has(key) ? 'right' : 'left'}
								{...getLineStyle(key)}
							/>
						))}
			                        {hasForecast && (
			                            <Line
			                                type={resolvedSmooth ? "monotone" : "linear"}
			                                dataKey="forecast"
			                                name="Forecast"
			                                stroke={forecastColor}
			                                strokeDasharray="6 4"
			                                strokeWidth={2}
			                                dot={false}
							                isAnimationActive={false}
									yAxisId="left"
			                            />
			                        )}
					</RechartsLineChart>
				</ResponsiveContainer>
			</div>
		</div>
	);
};

