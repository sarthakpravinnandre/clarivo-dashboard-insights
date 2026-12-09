import React from 'react';
import {
  AreaChart as RechartsAreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer
} from 'recharts';
import { ChartDataPoint, getChartColor, formatNumber } from '../chartUtils';

interface AreaChartProps {
  data: ChartDataPoint[];
  title?: string;
  subtitle?: string;
  width?: number;
  height?: number;
  stacked?: boolean;
  showLegend?: boolean;
  showGrid?: boolean;
  gradient?: boolean;
  colorScheme?: 'default' | 'gradient' | 'categorical' | 'performance' | 'monochrome' | 'pastel' | 'vibrant';
  accentColor?: string;
  seriesKeys?: string[];
  seriesLabels?: Record<string, string>;
  compact?: boolean;
}

export const AreaChart: React.FC<AreaChartProps> = ({
  data,
  title,
  subtitle,
  width,
  height,
  stacked = false,
  showLegend = true,
  showGrid = true,
  gradient = true,
  colorScheme = 'default',
  accentColor,
  seriesKeys,
  seriesLabels,
  compact = false
}) => {
  if (!data || data.length === 0) {
    return (
      <div className="flex items-center justify-center h-full text-gray-400">
        <div className="text-center">
          <div className="w-12 h-12 bg-gray-700 rounded-full flex items-center justify-center mx-auto mb-3">
            <svg className="w-6 h-6 text-gray-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M7 12l3-3 3 3 4-4M8 21l4-4 4 4M3 4h18M4 4h16v12a1 1 0 01-1 1H5a1 1 0 01-1-1V4z" />
            </svg>
          </div>
          <p className="text-sm">No data available</p>
        </div>
      </div>
    );
  }

  const chartData = (data || []).map((d: any) => ({ ...d }));
  const pointCount = chartData.length;
  const hasForecast = chartData.some((d: any) => d && d.forecast !== undefined && d.forecast !== null);

  const reservedKeys = ['category', 'forecast'];
  const derivedSeries = (seriesKeys && seriesKeys.length > 0)
    ? [...seriesKeys]
    : Array.from(new Set(
        chartData.flatMap((point: any) =>
          Object.keys(point || {}).filter((key) => {
            if (reservedKeys.includes(key)) return false;
            const v = (point as Record<string, any>)[key];
            return typeof v === 'number';
          })
        )
      ));

  if (derivedSeries.length === 0) {
    derivedSeries.push('value');
  }

  const isMultiSeries = derivedSeries.length > 1 || (seriesKeys && seriesKeys.length > 0 && derivedSeries[0] !== 'value');
  const isStacked = !!stacked && isMultiSeries;

  const baseGradientId = React.useMemo(() => `areaSeries-${Math.random().toString(36).slice(2, 8)}`, []);
  const forecastGradientId = React.useMemo(() => `areaForecast-${Math.random().toString(36).slice(2, 8)}`, []);

  const getSeriesColor = (key: string, index: number) => {
    if (index === 0 && accentColor) return accentColor;
    return getChartColor(index);
  };

  const formatSeriesLabel = (key: string) => {
    if (seriesLabels?.[key]) return seriesLabels[key];
    return key
      .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
      .replace(/_/g, ' ')
      .replace(/\s+/g, ' ')
      .replace(/^\w/, (c) => c.toUpperCase());
  };
  const isCompact = compact || (!title && !subtitle);
  const containerClass = isCompact ? 'w-full h-full flex flex-col' : 'w-full h-full p-2 flex flex-col';
  const showTitle = !isCompact && !!title;
  const showSubtitle = !isCompact && !!subtitle;
  const contentClass = 'flex-1 w-full';
  const chartMargin = isCompact
    ? { top: 4, right: 12, left: 12, bottom: 32 }
    : { top: 20, right: 30, left: 20, bottom: 60 };

  const CustomTooltip = ({ active, payload, label }: any) => {
    if (active && payload && payload.length) {
      return (
        <div className="bg-gray-900/95 backdrop-blur-sm border border-gray-700/60 rounded-lg p-3 shadow-2xl">
          <p className="text-white font-semibold text-sm mb-2">{label}</p>
          {payload.map((entry: any, index: number) => (
            <div key={index} className="flex items-center gap-2 text-sm text-gray-200">
              <span className="inline-flex h-2.5 w-2.5 rounded-full bg-gray-500" />
              <span>
                {entry.name}: <span className="font-semibold">{formatNumber(entry.value)}</span>
              </span>
            </div>
          ))}
        </div>
      );
    }
    return null;
  };

  const showForecastArea = hasForecast && !isMultiSeries;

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
          <RechartsAreaChart
            data={chartData}
            margin={chartMargin}
          >
            <defs>
              {gradient && derivedSeries.map((key, index) => {
                const color = getSeriesColor(key, index);
                const gid = `${baseGradientId}-${index}`;
                return (
                  <linearGradient key={gid} id={gid} x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor={color} stopOpacity={0.8}/>
                    <stop offset="95%" stopColor={color} stopOpacity={0.1}/>
                  </linearGradient>
                );
              })}
              {showForecastArea && (
                <linearGradient id={forecastGradientId} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor={getChartColor(derivedSeries.length + 1)} stopOpacity={0.6}/>
                  <stop offset="95%" stopColor={getChartColor(derivedSeries.length + 1)} stopOpacity={0.05}/>
                </linearGradient>
              )}
            </defs>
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
              domain={['dataMin', 'dataMax']}
              allowDataOverflow={false}
            />
            <Tooltip content={<CustomTooltip />} />
            {showLegend && (
              <Legend 
                verticalAlign="top" 
                height={36}
              />
            )}
            {derivedSeries.map((key, index) => {
              const color = getSeriesColor(key, index);
              const gid = `${baseGradientId}-${index}`;
              return (
                <Area
                  key={key}
                  type="monotone"
                  dataKey={key}
                  name={formatSeriesLabel(key)}
                  stroke={color}
                  strokeWidth={2.5}
                  fill={gradient ? `url(#${gid})` : color}
                  fillOpacity={gradient ? 1 : 0.3}
                  stackId={isStacked ? '1' : undefined}
                  isAnimationActive={false}
                />
              );
            })}
            {showForecastArea && (
              <Area
                type="monotone"
                dataKey="forecast"
                name="Forecast"
                stroke={getChartColor(derivedSeries.length + 1)}
                strokeDasharray="6 4"
                strokeWidth={2}
                fill={gradient ? `url(#${forecastGradientId})` : getChartColor(derivedSeries.length + 1)}
                fillOpacity={gradient ? 1 : 0.1}
                isAnimationActive={false}
              />
            )}
          </RechartsAreaChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
};