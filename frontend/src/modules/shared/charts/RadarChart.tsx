import React from 'react';
import { ResponsiveContainer, RadarChart as RechartsRadarChart, PolarGrid, PolarAngleAxis, PolarRadiusAxis, Radar, Legend, Tooltip } from 'recharts';

interface RadarChartProps {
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

export const RadarChart: React.FC<RadarChartProps> = ({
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

  // Custom tooltip component
  const CustomTooltip = ({ active, payload }: any) => {
    if (active && payload && payload.length) {
      return (
        <div className="bg-gray-900/95 backdrop-blur-sm border border-gray-700/60 rounded-lg px-3 py-2 shadow-2xl">
          <p className="text-blue-300 font-semibold text-sm">{payload[0].payload.subject}</p>
          <p className="text-green-300 text-sm">Value: {payload[0].value.toFixed(2)}</p>
        </div>
      );
    }
    return null;
  };

  // Transform data for radar chart
  const chartData = data.map((item, index) => ({
    subject: item.label || item.category,
    A: item.value,
    fullMark: Math.max(...data.map(d => d.value)) * 1.1 // Set max value slightly above highest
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
          <RechartsRadarChart
            data={chartData}
            margin={{
              top: 20,
              right: 20,
              bottom: 20,
              left: 20,
            }}
          >
            <PolarGrid stroke="#374151" opacity={0.4} />
            <PolarAngleAxis 
              dataKey="subject" 
              tick={{ fontSize: 12, fill: '#6B7280' }}
            />
            <PolarRadiusAxis 
              angle={90} 
              domain={[0, 'dataMax']}
              tick={{ fontSize: 10, fill: '#6B7280' }}
            />
            {interactive && (
              <Tooltip content={<CustomTooltip />} />
            )}
            <Radar
              name="Value"
              dataKey="A"
              stroke={colorPalette[0]}
              fill={colorPalette[0]}
              fillOpacity={0.3}
              strokeWidth={2.5}
              isAnimationActive={false}
            />
            {showLegend && (
              <Legend />
            )}
          </RechartsRadarChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
};
