import React from 'react';
import { ResponsiveContainer, Treemap as RechartsTreemap, Tooltip } from 'recharts';

interface TreemapChartProps {
  data: Array<{
    category: string | number;
    value: number;
    label?: string;
    index?: number;
  }>;
  title?: string;
  subtitle?: string;
  width?: number;
  height?: number;
  showLegend?: boolean;
  showGrid?: boolean;
  colorScheme?: string;
  showValues?: boolean;
  interactive?: boolean;
}

export const TreemapChart: React.FC<TreemapChartProps> = ({
  data,
  title,
  subtitle,
  width = 400,
  height = 300,
  showLegend = true,
  showGrid = true,
  colorScheme = 'default',
  showValues = false,
  interactive = true
}) => {
  // Handle empty data
  if (!data || data.length === 0) {
    return (
      <div className="w-full h-full flex items-center justify-center bg-gray-50 rounded-lg">
        <div className="text-center text-gray-500">
          <div className="text-4xl mb-2">📊</div>
          <p>No data available</p>
        </div>
      </div>
    );
  }

  const colors = {
    default: ['#3B82F6', '#EF4444', '#10B981', '#F59E0B', '#8B5CF6'],
    gradient: ['#3B82F6', '#1D4ED8', '#1E40AF', '#1E3A8A', '#1E3A8A'],
    categorical: ['#3B82F6', '#EF4444', '#10B981', '#F59E0B', '#8B5CF6', '#EC4899', '#06B6D4', '#84CC16'],
    monochrome: ['#6B7280', '#4B5563', '#374151', '#1F2937', '#111827'],
    pastel: ['#A5B4FC', '#FCA5A5', '#86EFAC', '#FDE68A', '#C4B5FD'],
    vibrant: ['#FF6B6B', '#4ECDC4', '#45B7D1', '#96CEB4', '#FFEAA7']
  };

  const colorPalette = colors[colorScheme as keyof typeof colors] || colors.default;

  function getColorForIndex(index: number): string {
    return colorPalette[index % colorPalette.length];
  }

  // Transform data for treemap
  const chartData = data.map((item, index) => ({
    name: item.label || item.category,
    value: item.value,
    fill: getColorForIndex(index)
  }));

  const CustomTooltip = ({ active, payload }: any) => {
    if (active && payload && payload.length) {
      const data = payload[0].payload;
      return (
        <div className="bg-gray-900/95 backdrop-blur-sm border border-gray-700/60 rounded-lg px-3 py-2 shadow-2xl">
          <p className="text-blue-300 font-semibold text-sm">{data.name}</p>
          <p className="text-green-300 text-sm">Value: {data.value}</p>
        </div>
      );
    }
    return null;
  };

  const CustomContent = (props: any) => {
    const { root, depth, x, y, width, height, index, payload, rank, name } = props;
    
    return (
      <g>
        <rect
          x={x}
          y={y}
          width={width}
          height={height}
          style={{
            fill: depth < 2 ? getColorForIndex(Math.floor((index / (root?.children?.length || 1)) * 6)) : 'none',
            stroke: '#fff',
            strokeWidth: 2 / (depth + 1),
            strokeOpacity: 1 / (depth + 1),
          }}
        />
        {depth === 1 ? (
          <text
            x={x + width / 2}
            y={y + height / 2 + 7}
            textAnchor="middle"
            fill="#fff"
            fontSize={14}
            fontWeight="bold"
          >
            {name}
          </text>
        ) : null}
        {depth === 1 ? (
          <text
            x={x + 4}
            y={y + 18}
            fill="#fff"
            fontSize={12}
            fillOpacity={0.9}
          >
            {payload?.value || ''}
          </text>
        ) : null}
      </g>
    );
  };

  return (
    <div className="w-full h-full flex flex-col">
      {(title || subtitle) && (
        <div className="mb-4 px-2">
          {title && <h3 className="text-lg font-bold bg-gradient-to-r from-white via-gray-100 to-gray-300 bg-clip-text text-transparent">{title}</h3>}
          {subtitle && <p className="text-sm text-gray-400 mt-1">{subtitle}</p>}
        </div>
      )}
      
      <div className="flex-1 transition-all duration-300">
        <ResponsiveContainer width="100%" height="100%">
          <RechartsTreemap
            data={chartData}
            dataKey="value"
            aspectRatio={4/3}
            stroke="#fff"
            fill="#8884d8"
            content={<CustomContent />}
            isAnimationActive={false}
            animationDuration={0}
          >
            {interactive && (
              <Tooltip content={<CustomTooltip />} />
            )}
          </RechartsTreemap>
        </ResponsiveContainer>
      </div>
    </div>
  );
};
