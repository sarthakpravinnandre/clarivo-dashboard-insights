import React from 'react';
import {
  BarChart as RechartsBarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer
} from 'recharts';
import { ChartDataPoint, getChartColor, formatNumber } from '../chartUtils';

interface HistogramChartProps {
  data: ChartDataPoint[];
  title?: string;
  subtitle?: string;
  bins?: number;
  showGrid?: boolean;
  colorScheme?: 'default' | 'gradient' | 'categorical' | 'performance' | 'monochrome' | 'pastel' | 'vibrant';
  compact?: boolean;
}

export const HistogramChart: React.FC<HistogramChartProps> = ({
  data,
  title,
  subtitle,
  bins = 10,
  showGrid = true,
  colorScheme = 'default',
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

  const looksPreBinned = data.every((d: any) => typeof d?.binStart === 'number' && typeof d?.binEnd === 'number');

  // If server already provided bins, render them directly.
  const histogramData = looksPreBinned
    ? (data as any[]).map((d) => ({
        category: String(d.category ?? `${d.binStart}-${d.binEnd}`),
        value: typeof d.value === 'number' ? d.value : Number(d.value ?? 0),
        binStart: d.binStart,
        binEnd: d.binEnd,
        binCenter: (d.binStart + d.binEnd) / 2,
      }))
    : (() => {
        // Create histogram bins from raw values
        const values = data.map(d => d.value).filter(v => typeof v === 'number');
        if (values.length === 0) return [] as any[];

        const min = Math.min(...values);
        const max = Math.max(...values);
        const binWidth = (max - min) / bins;

        return Array.from({ length: bins }, (_, i) => {
          const binStart = min + i * binWidth;
          const binEnd = binStart + binWidth;
          const binCenter = (binStart + binEnd) / 2;

          const count = values.filter(v => {
            if (i === bins - 1) {
              return v >= binStart && v <= binEnd; // Include max value in last bin
            }
            return v >= binStart && v < binEnd;
          }).length;

          return {
            category: `${binStart.toFixed(1)}-${binEnd.toFixed(1)}`,
            value: count,
            binCenter,
            binStart,
            binEnd
          };
        });
      })();

  if (!histogramData || histogramData.length === 0) {
    return (
      <div className="flex items-center justify-center h-full text-gray-400">
        <p className="text-sm">No numeric data available for histogram</p>
      </div>
    );
  }

  const CustomTooltip = ({ active, payload, label }: any) => {
    if (active && payload && payload.length) {
      const data = payload[0].payload;
      return (
        <div className="bg-gray-900/95 backdrop-blur-sm border border-gray-700/60 rounded-lg p-3 shadow-2xl">
          <p className="text-white font-semibold text-sm mb-1">Range: {data.category}</p>
          <p className="text-sm text-blue-300">
            Frequency: {data.value}
          </p>
        </div>
      );
    }
    return null;
  };

  const isCompact = compact || (!title && !subtitle);
  const containerClass = isCompact ? 'w-full h-full flex flex-col' : 'w-full h-full p-2 flex flex-col';
  const showTitle = !isCompact && !!title;
  const showSubtitle = !isCompact && !!subtitle;
  const contentClass = 'flex-1 w-full';
  const chartMargin = isCompact
    ? { top: 8, right: 12, left: 8, bottom: 48 }
    : { top: 20, right: 30, left: 20, bottom: 60 };
  const axisHeight = isCompact ? 60 : 80;

  return (
    <div className={containerClass}>
      {showTitle && (
        <h3 className="text-lg font-bold bg-gradient-to-r from-white via-gray-100 to-gray-300 bg-clip-text text-transparent mb-3">{title}</h3>
      )}
      {showSubtitle && (
        <p className="text-sm text-gray-400 mb-2">{subtitle}</p>
      )}

      <div className="mb-2 text-xs text-gray-400">
        Distribution • {histogramData.length} bins
      </div>

      <div className={`${contentClass} transition-all duration-300`}>
        <ResponsiveContainer width="100%" height="100%">
          <RechartsBarChart
            data={histogramData}
            margin={chartMargin}
          >
            {showGrid && (
              <CartesianGrid
                strokeDasharray="3 3"
                stroke="#374151"
                opacity={0.3}
                vertical={false}
              />
            )}
            <XAxis
              dataKey="category"
              tick={{ fill: '#9ca3af', fontSize: 10 }}
              axisLine={{ stroke: '#374151' }}
              tickLine={{ stroke: '#374151' }}
              angle={-45}
              textAnchor="end"
              height={axisHeight}
            />
            <YAxis
              tickFormatter={formatNumber}
              tick={{ fill: '#9ca3af', fontSize: 12 }}
              axisLine={{ stroke: '#374151' }}
              tickLine={{ stroke: '#374151' }}
            />
            <Tooltip content={<CustomTooltip />} />
            <Bar
              dataKey="value"
              fill="#3b82f6"
              stroke="#1e40af"
              strokeWidth={1}
              radius={[4, 4, 0, 0]}
              isAnimationActive={false}
            />
          </RechartsBarChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
};