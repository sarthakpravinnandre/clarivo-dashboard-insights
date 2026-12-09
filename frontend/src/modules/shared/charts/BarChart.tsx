import React, { useMemo } from 'react';
import {
  BarChart as RechartsBarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Cell,
  Legend
} from 'recharts';
import { ChartDataPoint, formatNumber, getChartColor, truncateCategory, shouldUseHorizontalBars } from '../chartUtils';
import { getColorScheme } from '../chartThemes';
import { NoDataIcon, ErrorIcon } from '../icons/ChartIcons';

interface BarChartProps {
  data: ChartDataPoint[];
  title?: string;
  subtitle?: string;
  showValues?: boolean;
  showGrid?: boolean;
  showLegend?: boolean;
  colorScheme?: 'default' | 'gradient' | 'categorical' | 'performance';
  sortBy?: 'none' | 'ascending' | 'descending' | 'alphabetical';
  showAverage?: boolean;
  horizontal?: boolean;
  compact?: boolean;
  seriesKeys?: string[];
  seriesLabels?: Record<string, string>;
  stacked?: boolean;
}

export const BarChart: React.FC<BarChartProps> = ({
  data,
  title,
  subtitle,
  showValues = false,
  showGrid = true,
  showLegend = true,
  colorScheme = 'default',
  sortBy = 'none',
  showAverage = false,
  horizontal = false,
  compact = false,
  seriesKeys,
  seriesLabels,
  stacked = false
}) => {
  // Validate data
  if (!data || !Array.isArray(data) || data.length === 0) {
    return (
      <div className="flex items-center justify-center h-full text-gray-400">
        <div className="text-center">
          <div className="w-16 h-16 bg-gray-700/50 rounded-xl flex items-center justify-center mx-auto mb-3">
            <NoDataIcon className="w-8 h-8" />
          </div>
          <p className="text-sm font-medium">No data available</p>
          <p className="text-xs text-gray-500 mt-1">Add data to display this chart</p>
        </div>
      </div>
    );
  }

  const derivedSeries = useMemo(() => {
    const chartData = (data || []).map((d: any) => ({ ...d }));
    const reserved = new Set(['category', 'fill']);
    if (seriesKeys && seriesKeys.length > 0) return [...seriesKeys];

    const keys = Array.from(new Set(
      chartData.flatMap((point: any) =>
        Object.keys(point || {}).filter((key) => {
          if (reserved.has(key)) return false;
          const v = (point as Record<string, any>)[key];
          return typeof v === 'number';
        })
      )
    ));

    if (keys.length === 0) return ['value'];

    // Backend series often include both a generic `value` and a more descriptive key
    // (e.g. `count` or the original numeric column). Prefer the descriptive key.
    if (keys.includes('value') && keys.length > 1) {
      const withoutValue = keys.filter((k) => k !== 'value');
      if (withoutValue.length > 0) return withoutValue;
    }

    return keys;
  }, [data, seriesKeys]);

  const primaryKey = derivedSeries[0] || 'value';
  const isMultiSeries = derivedSeries.length > 1;

  const formatSeriesLabel = (key: string) => {
    if (seriesLabels?.[key]) return seriesLabels[key];
    return key
      .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
      .replace(/_/g, ' ')
      .replace(/\s+/g, ' ')
      .replace(/^\w/, (c) => c.toUpperCase());
  };

  // Downsample data for performance (max 2000 points)
  const processedData = useMemo(() => {
    const validData = (data || []).filter((item: any) => {
      if (!item || typeof item !== 'object') return false;
      if (!('category' in item)) return false;
      const hasAny = derivedSeries.some((k) => {
        const v = (item as any)[k];
        return typeof v === 'number' && !isNaN(v);
      });
      return hasAny;
    });

    // Downsample if too many points
    const maxPoints = 2000;
    let sampledData = validData;
    if (validData.length > maxPoints) {
      const step = Math.ceil(validData.length / maxPoints);
      sampledData = validData.filter((_, index) => index % step === 0);
    }

    // Sort data
    let sortedData = [...sampledData];
    const getSortValue = (row: any) => {
      if (!isMultiSeries && typeof row?.[primaryKey] === 'number') return row[primaryKey];
      return derivedSeries.reduce((sum, k) => {
        const v = row?.[k];
        return sum + (typeof v === 'number' && !isNaN(v) ? v : 0);
      }, 0);
    };
    switch (sortBy) {
      case 'ascending':
        sortedData.sort((a: any, b: any) => getSortValue(a) - getSortValue(b));
        break;
      case 'descending':
        sortedData.sort((a: any, b: any) => getSortValue(b) - getSortValue(a));
        break;
      case 'alphabetical':
        sortedData.sort((a, b) => String(a.category).localeCompare(String(b.category)));
        break;
    }

    return sortedData;
  }, [data, sortBy, derivedSeries, isMultiSeries, primaryKey]);

  if (processedData.length === 0) {
    return (
      <div className="flex items-center justify-center h-full text-gray-400">
        <div className="text-center">
          <div className="w-16 h-16 bg-red-500/10 border border-red-500/20 rounded-xl flex items-center justify-center mx-auto mb-3">
            <ErrorIcon className="w-8 h-8 text-red-400" />
          </div>
          <p className="text-sm font-medium text-red-300">Invalid data format</p>
          <p className="text-xs text-gray-500 mt-1">Please check your data structure</p>
        </div>
      </div>
    );
  }

  // Color schemes
  const palette = getColorScheme(colorScheme);
  const getColor = (index: number) => palette[index % palette.length] || getChartColor(index);

  // Custom tooltip
  const CustomTooltip = ({ active, payload, label }: any) => {
    if (active && payload && payload.length) {
      return (
        <div className="bg-gray-900/95 backdrop-blur-sm border border-gray-700/60 rounded-lg p-3 shadow-2xl">
          <p className="text-white font-semibold text-sm">{label}</p>
          <div className="mt-1 space-y-0.5">
            {payload.map((entry: any, idx: number) => (
              <p key={idx} className="text-sm text-gray-200">
                <span className="font-semibold">{entry.name}</span>: {formatNumber(entry.value)}
              </p>
            ))}
          </div>
        </div>
      );
    }
    return null;
  };

  // Prepare chart data with colors (single-series only)
  const chartData = useMemo(() => processedData.map((item: any, index: number) => ({
    ...item,
    fill: getColor(index)
  })), [processedData]);

  const isCompact = compact || (!title && !subtitle);
  const containerClass = isCompact ? 'w-full h-full flex flex-col' : 'w-full h-full p-4 flex flex-col';
  const showTitle = !isCompact && !!title;
  const showSubtitle = !isCompact && !!subtitle;
  const contentClass = 'flex-1 w-full';

  const categories = useMemo(() => chartData.map((d: any) => String(d.category ?? '')), [chartData]);
  const rotateTicks = !horizontal && shouldUseHorizontalBars(categories);
  const tickAngle = rotateTicks ? -30 : 0;
  const tickAnchor = rotateTicks ? 'end' : 'middle';
  const xAxisHeight = rotateTicks ? (isCompact ? 56 : 72) : (isCompact ? 36 : 48);
  const chartMargin = isCompact
    ? { top: 4, right: 12, left: 8, bottom: 36 }
    : { top: 20, right: 30, left: 20, bottom: 60 };
  const axisHeight = xAxisHeight;

  return (
    <div className={containerClass}>
      {showTitle && (
        <h3 className="text-lg font-bold bg-gradient-to-r from-white via-gray-100 to-gray-300 bg-clip-text text-transparent mb-3">{title}</h3>
      )}
      {showSubtitle && (
        <p className="text-sm text-gray-400 mb-4">{subtitle}</p>
      )}
      
      <div className={`${contentClass} transition-all duration-300`}>
        <ResponsiveContainer width="100%" height="100%">
          <RechartsBarChart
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
              tick={{ fill: '#9ca3af', fontSize: 12 }}
              axisLine={{ stroke: '#374151' }}
              tickLine={{ stroke: '#374151' }}
              tickFormatter={(v) => truncateCategory(v, rotateTicks ? 18 : 24)}
              angle={tickAngle}
              textAnchor={tickAnchor}
              height={axisHeight}
            />
            <YAxis 
              tick={{ fill: '#9ca3af', fontSize: 12 }}
              axisLine={{ stroke: '#374151' }}
              tickLine={{ stroke: '#374151' }}
              tickFormatter={(value) => formatNumber(Number(value) || 0)}
            />
            <Tooltip content={<CustomTooltip />} />
      {showLegend && isMultiSeries && (
        <Legend verticalAlign="top" height={36} />
      )}
      {!isMultiSeries ? (
        <Bar
          dataKey={primaryKey}
          name={formatSeriesLabel(primaryKey)}
          radius={[6, 6, 0, 0]}
          maxBarSize={80}
          isAnimationActive={false}
        >
          {chartData.map((entry: any, index: number) => (
            <Cell key={`cell-${index}`} fill={entry.fill} />
          ))}
        </Bar>
      ) : (
        derivedSeries.map((key, index) => (
          <Bar
            key={key}
            dataKey={key}
            name={formatSeriesLabel(key)}
            fill={getColor(index)}
            stackId={stacked ? '1' : undefined}
            maxBarSize={60}
            isAnimationActive={false}
            shape={undefined as any}
          />
        ))
      )}
          </RechartsBarChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
};

