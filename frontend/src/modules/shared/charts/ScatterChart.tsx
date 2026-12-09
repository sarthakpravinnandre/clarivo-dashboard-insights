import React from 'react';
import {
  ScatterChart as RechartsScatterChart,
  Scatter,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer
} from 'recharts';
import { ChartDataPoint, getChartColor, formatNumber } from '../chartUtils';

interface ScatterChartProps {
  data: ChartDataPoint[];
  title?: string;
  subtitle?: string;
  width?: number;
  height?: number;
  showGrid?: boolean;
  colorScheme?: 'default' | 'gradient' | 'categorical' | 'performance' | 'monochrome' | 'pastel' | 'vibrant';
  accentColor?: string;
  compact?: boolean;
}

export const ScatterChart: React.FC<ScatterChartProps> = ({
  data,
  title,
  subtitle,
  width,
  height,
  showGrid = true,
  colorScheme = 'default',
  accentColor,
  compact = false
}) => {
  if (!data || data.length === 0) {
    return (
      <div className="flex items-center justify-center h-full text-gray-400">
        <div className="text-center">
          <div className="w-12 h-12 bg-gray-700 rounded-full flex items-center justify-center mx-auto mb-3">
            <svg className="w-6 h-6 text-gray-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M7 12l3-3 3 3 4-4" />
            </svg>
          </div>
          <p className="text-sm">No data available</p>
        </div>
      </div>
    );
  }

  const CustomTooltip = ({ active, payload }: any) => {
    if (active && payload && payload.length) {
      const data = payload[0].payload;
      return (
        <div className="bg-gray-900/95 backdrop-blur-sm border border-gray-700/60 rounded-lg p-3 shadow-2xl">
          <p className="text-white font-semibold text-sm mb-1">{data.category}</p>
          <p className="text-sm text-blue-300">
            X: {formatNumber(typeof data.x === 'number' ? data.x : Number(data.x ?? data.value) || 0)}
          </p>
          <p className="text-sm text-green-300">
            Y: {formatNumber(typeof data.y === 'number' ? data.y : Number(data.y ?? data.value) || 0)}
          </p>
        </div>
      );
    }
    return null;
  };

  // Transform data for scatter chart
  const scatterData = data.map((item: any, index) => {
    const xRaw = item?.x ?? item?.category;
    const yRaw = item?.y ?? item?.value;

    const xNum = typeof xRaw === 'number' ? xRaw : Number(xRaw);
    const yNum = typeof yRaw === 'number' ? yRaw : Number(yRaw);

    return {
      ...item,
      x: Number.isFinite(xNum) ? xNum : index,
      y: Number.isFinite(yNum) ? yNum : 0,
    };
  });
  const isCompact = compact || (!title && !subtitle);
  const containerClass = isCompact ? 'w-full h-full flex flex-col' : 'w-full h-full p-2 flex flex-col';
  const showTitle = !isCompact && !!title;
  const showSubtitle = !isCompact && !!subtitle;
  const contentClass = 'flex-1 w-full';
  const chartMargin = isCompact
    ? { top: 4, right: 12, left: 12, bottom: 16 }
    : { top: 20, right: 30, left: 20, bottom: 20 };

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
        <RechartsScatterChart
          data={scatterData}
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
            type="number"
            dataKey="x"
            tickFormatter={formatNumber}
            tick={{ fill: '#9ca3af', fontSize: 12 }}
            axisLine={{ stroke: '#374151' }}
            tickLine={{ stroke: '#374151' }}
            domain={['dataMin', 'dataMax']}
            allowDataOverflow={false}
          />
          <YAxis 
            type="number"
            dataKey="y"
            tickFormatter={formatNumber}
            tick={{ fill: '#9ca3af', fontSize: 12 }}
            axisLine={{ stroke: '#374151' }}
            tickLine={{ stroke: '#374151' }}
            domain={['dataMin', 'dataMax']}
            allowDataOverflow={false}
          />
          <Tooltip content={<CustomTooltip />} />
          <Scatter 
            dataKey="y" 
            fill={accentColor || '#38bdf8'}
            isAnimationActive={false}
          />
        </RechartsScatterChart>
      </ResponsiveContainer>
      </div>
    </div>
  );
};