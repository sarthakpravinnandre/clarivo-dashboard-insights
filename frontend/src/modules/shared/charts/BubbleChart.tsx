import React from 'react';
import { ResponsiveContainer, ScatterChart as RechartsScatterChart, Scatter, XAxis, YAxis, CartesianGrid, Tooltip, Legend } from 'recharts';

interface BubbleChartProps {
  data: Array<{
    category: string | number;
    value: number;
    size?: number;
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

export const BubbleChart: React.FC<BubbleChartProps> = ({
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

  // Transform data for bubble chart
  const chartData = data.map((item, index) => ({
    x: typeof item.category === 'number' ? item.category : index,
    y: item.value,
    z: item.size || 10, // Default size if not provided
    name: item.label || item.category,
    value: item.value
  }));

  const colors = {
    default: ['#3B82F6', '#EF4444', '#10B981', '#F59E0B', '#8B5CF6'],
    gradient: ['#3B82F6', '#1D4ED8', '#1E40AF', '#1E3A8A', '#1E3A8A'],
    categorical: ['#3B82F6', '#EF4444', '#10B981', '#F59E0B', '#8B5CF6', '#EC4899', '#06B6D4', '#84CC16'],
    monochrome: ['#6B7280', '#4B5563', '#374151', '#1F2937', '#111827'],
    pastel: ['#A5B4FC', '#FCA5A5', '#86EFAC', '#FDE68A', '#C4B5FD'],
    vibrant: ['#FF6B6B', '#4ECDC4', '#45B7D1', '#96CEB4', '#FFEAA7']
  };

  const colorPalette = colors[colorScheme as keyof typeof colors] || colors.default;

  const CustomTooltip = ({ active, payload }: any) => {
    if (active && payload && payload.length) {
      const data = payload[0].payload;
      return (
        <div className="bg-gray-900/95 backdrop-blur-sm border border-gray-700/60 rounded-lg p-3 shadow-2xl">
          <p className="text-white font-semibold text-sm">{data.name}</p>
          <p className="text-blue-300 text-sm mt-1">X: {data.x}</p>
          <p className="text-green-300 text-sm">Y: {data.y}</p>
          <p className="text-purple-300 text-sm">Size: {data.z}</p>
        </div>
      );
    }
    return null;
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
          <RechartsScatterChart
            data={chartData}
            margin={{
              top: 20,
              right: 20,
              bottom: 20,
              left: 20,
            }}
          >
            {showGrid && <CartesianGrid strokeDasharray="3 3" stroke="#374151" opacity={0.4} />}
            <XAxis 
              type="number" 
              dataKey="x" 
              name="X Axis"
              stroke="#6B7280"
              fontSize={12}
            />
            <YAxis 
              type="number" 
              dataKey="y" 
              name="Y Axis"
              stroke="#6B7280"
              fontSize={12}
            />
            {interactive && (
              <Tooltip content={<CustomTooltip />} />
            )}
            {showLegend && (
              <Legend />
            )}
            {chartData.map((entry, index) => (
              <Scatter
                key={index}
                data={[entry]}
                dataKey="y"
                fill={colorPalette[index % colorPalette.length]}
                r={Math.max(entry.z / 10, 3)}
        isAnimationActive={false}
              />
            ))}
          </RechartsScatterChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
};
