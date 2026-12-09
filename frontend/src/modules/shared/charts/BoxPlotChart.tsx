import React from 'react';
import {
  ComposedChart,
  Bar,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  ErrorBar
} from 'recharts';
import { ChartDataPoint, getChartColor, formatNumber } from '../chartUtils';

interface BoxPlotData extends ChartDataPoint {
  min: number;
  q1: number;
  median: number;
  q3: number;
  max: number;
  outliers?: number[];
}

interface BoxPlotChartProps {
  data: ChartDataPoint[];
  title?: string;
  subtitle?: string;
  width?: number;
  height?: number;
  showGrid?: boolean;
  colorScheme?: 'default' | 'gradient' | 'categorical' | 'performance' | 'monochrome' | 'pastel' | 'vibrant';
}

export const BoxPlotChart: React.FC<BoxPlotChartProps> = ({
  data,
  title,
  subtitle,
  width,
  height,
  showGrid = true,
  colorScheme = 'default'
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

  // Convert data to box plot format
  const processDataForBoxPlot = (data: ChartDataPoint[]): BoxPlotData[] => {
    // If backend already provided quartiles/min/max (DuckDB series endpoint), use them directly.
    const looksPrecomputed = data.every((d: any) =>
      typeof d?.min === 'number' &&
      typeof d?.q1 === 'number' &&
      typeof d?.median === 'number' &&
      typeof d?.q3 === 'number' &&
      typeof d?.max === 'number'
    );

    if (looksPrecomputed) {
      return (data as any[]).map((d: any) => ({
        category: d.category || 'Data',
        value: d.median,
        min: d.min,
        q1: d.q1,
        median: d.median,
        q3: d.q3,
        max: d.max,
        outliers: Array.isArray(d.outliers) ? d.outliers : undefined,
      }));
    }

    // Otherwise, compute quartiles from raw values grouped by category.
    const grouped = data.reduce((acc, item) => {
      const key = item.category || 'Data';
      if (!acc[key]) acc[key] = [];
      acc[key].push(item.value);
      return acc;
    }, {} as Record<string, number[]>);

    return Object.entries(grouped).map(([category, values]) => {
      const sorted = [...values].sort((a, b) => a - b);
      const n = sorted.length;

      const q1Index = Math.floor(n * 0.25);
      const medianIndex = Math.floor(n * 0.5);
      const q3Index = Math.floor(n * 0.75);

      const q1 = sorted[q1Index];
      const median = sorted[medianIndex];
      const q3 = sorted[q3Index];
      const iqr = q3 - q1;

      // Calculate whiskers (1.5 * IQR rule)
      const lowerWhisker = q1 - 1.5 * iqr;
      const upperWhisker = q3 + 1.5 * iqr;

      const min = Math.max(sorted[0], lowerWhisker);
      const max = Math.min(sorted[n - 1], upperWhisker);

      // Find outliers
      const outliers = sorted.filter(v => v < lowerWhisker || v > upperWhisker);

      return {
        category,
        value: median, // Required by ChartDataPoint
        min,
        q1,
        median,
        q3,
        max,
        outliers
      };
    });
  };

  const boxPlotData = processDataForBoxPlot(data);

  const CustomTooltip = ({ active, payload, label }: any) => {
    if (active && payload && payload.length) {
      const data = boxPlotData.find(d => d.category === label);
      if (data) {
        return (
          <div className="bg-gray-900/95 backdrop-blur-sm border border-gray-700/60 rounded-lg px-3 py-2 shadow-2xl">
            <p className="text-blue-300 font-semibold text-sm mb-2">{label}</p>
            <div className="space-y-1 text-xs">
              <div className="flex justify-between gap-3">
                <span className="text-gray-400">Max:</span>
                <span className="text-green-300">{formatNumber(data.max)}</span>
              </div>
              <div className="flex justify-between gap-3">
                <span className="text-gray-400">Q3:</span>
                <span className="text-purple-300">{formatNumber(data.q3)}</span>
              </div>
              <div className="flex justify-between gap-3">
                <span className="text-gray-400">Median:</span>
                <span className="text-yellow-300 font-medium">{formatNumber(data.median)}</span>
              </div>
              <div className="flex justify-between gap-3">
                <span className="text-gray-400">Q1:</span>
                <span className="text-purple-300">{formatNumber(data.q1)}</span>
              </div>
              <div className="flex justify-between gap-3">
                <span className="text-gray-400">Min:</span>
                <span className="text-green-300">{formatNumber(data.min)}</span>
              </div>
              {data.outliers && data.outliers.length > 0 && (
                <div className="flex justify-between gap-3">
                  <span className="text-gray-400">Outliers:</span>
                  <span className="text-red-300">{data.outliers.length}</span>
                </div>
              )}
            </div>
          </div>
        );
      }
    }
    return null;
  };

  // Create chart data for rendering
  const chartData = boxPlotData.map(item => ({
    category: item.category,
    value: item.median, // Use median as the main value for the bar
    min: item.min,
    q1: item.q1,
    median: item.median,
    q3: item.q3,
    max: item.max,
    outliers: item.outliers
  }));

  return (
    <div className="w-full h-full flex flex-col">
      {(title || subtitle) && (
        <div className="mb-4 px-2">
          {title && <h3 className="text-lg font-bold bg-gradient-to-r from-white via-gray-100 to-gray-300 bg-clip-text text-transparent">{title}</h3>}
          {subtitle && <p className="text-sm text-gray-400 mt-1">{subtitle}</p>}
        </div>
      )}
      
      <div className="text-xs text-gray-400 px-2 mb-2">
        Box plot showing quartiles, median, and outliers
      </div>
      
      <div className="flex-1 transition-all duration-300">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart
            data={chartData}
            margin={{ top: 20, right: 30, left: 20, bottom: 60 }}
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
              tick={{ fill: '#9ca3af', fontSize: 12 }}
              axisLine={{ stroke: '#374151' }}
              tickLine={{ stroke: '#374151' }}
            />
            <YAxis 
              tickFormatter={formatNumber}
              tick={{ fill: '#9ca3af', fontSize: 12 }}
              axisLine={{ stroke: '#374151' }}
              tickLine={{ stroke: '#374151' }}
            />
            <Tooltip content={<CustomTooltip />} />
            
            {/* Render box plot as bars with error bars */}
            <Bar 
              dataKey="median" 
              fill={getChartColor(0)}
              opacity={0.7}
              maxBarSize={40}
              isAnimationActive={false}
            >
              <ErrorBar 
                dataKey="q1" 
                width={4}
                stroke={getChartColor(0)}
                strokeWidth={2}
              />
              <ErrorBar 
                dataKey="q3" 
                width={4}
                stroke={getChartColor(0)}
                strokeWidth={2}
              />
            </Bar>
            
            {/* Add lines for min/max whiskers */}
            <Line 
              type="monotone"
              dataKey="min" 
              stroke={getChartColor(1)}
              strokeWidth={2}
              dot={{ r: 3 }}
              strokeDasharray="2 2"
              isAnimationActive={false}
            />
            <Line 
              type="monotone"
              dataKey="max" 
              stroke={getChartColor(1)}
              strokeWidth={2}
              dot={{ r: 3 }}
              strokeDasharray="2 2"
              isAnimationActive={false}
            />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
};