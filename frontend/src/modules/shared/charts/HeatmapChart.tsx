import React from 'react';
import { ResponsiveContainer, Tooltip } from 'recharts';
import { formatNumber } from '../chartUtils';

interface HeatmapData {
  x: string;
  y: string;
  value: number;
  category?: string;
}

interface HeatmapChartProps {
  data: HeatmapData[];
  title?: string;
  subtitle?: string;
  width?: number;
  height?: number;
  colorScheme?: 'default' | 'gradient' | 'categorical' | 'performance' | 'monochrome' | 'pastel' | 'vibrant';
}

export const HeatmapChart: React.FC<HeatmapChartProps> = ({
  data,
  title,
  subtitle,
  width,
  height,
  colorScheme = 'blue'
}) => {
  if (!data || data.length === 0) {
    return (
      <div className="flex items-center justify-center h-full text-gray-400">
        <div className="text-center">
          <div className="w-12 h-12 bg-gray-700 rounded-full flex items-center justify-center mx-auto mb-3">
            <svg className="w-6 h-6 text-gray-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 5a1 1 0 011-1h14a1 1 0 011 1v2a1 1 0 01-1 1H5a1 1 0 01-1-1V5zM4 13a1 1 0 011-1h6a1 1 0 011 1v6a1 1 0 01-1 1H5a1 1 0 01-1-1v-6zM16 13a1 1 0 011-1h2a1 1 0 011 1v6a1 1 0 01-1 1h-2a1 1 0 01-1-1v-6z" />
            </svg>
          </div>
          <p className="text-sm">No data available</p>
        </div>
      </div>
    );
  }

  // Get unique x and y values
  const xValues = Array.from(new Set(data.map(d => d.x))).sort();
  const yValues = Array.from(new Set(data.map(d => d.y))).sort();
  
  // Find min and max values for color scaling
  const values = data.map(d => d.value);
  const minValue = Math.min(...values);
  const maxValue = Math.max(...values);
  
  // Color schemes
  const colorSchemes: Record<string, string[]> = {
    default: ['#1e3a8a', '#3b82f6', '#60a5fa', '#93c5fd', '#dbeafe'],
    gradient: ['#1e3a8a', '#3b82f6', '#60a5fa', '#93c5fd', '#dbeafe'],
    categorical: ['#3b82f6', '#ef4444', '#10b981', '#f59e0b', '#8b5cf6'],
    performance: ['#10b981', '#84cc16', '#f59e0b', '#f97316', '#ef4444'],
    monochrome: ['#111827', '#1f2937', '#374151', '#4b5563', '#6b7280'],
    pastel: ['#fbbf24', '#34d399', '#60a5fa', '#f87171', '#a78bfa'],
    vibrant: ['#ff6b6b', '#4ecdc4', '#45b7d1', '#96ceb4', '#ffeaa7']
  };
  
  const colors = colorSchemes[colorScheme] || colorSchemes.default;
  
  // Function to get color based on value
  const getColor = (value: number): string => {
    if (minValue === maxValue) return colors[2]; // Middle color if all values are the same
    
    const normalized = (value - minValue) / (maxValue - minValue);
    const colorIndex = Math.floor(normalized * (colors.length - 1));
    return colors[Math.min(colorIndex, colors.length - 1)];
  };
  
  // Create a map for quick lookup
  const dataMap = new Map<string, number>();
  data.forEach(d => {
    dataMap.set(`${d.x}-${d.y}`, d.value);
  });
  
  const [hoveredCell, setHoveredCell] = React.useState<{x: string, y: string, value: number} | null>(null);
  const [mousePosition, setMousePosition] = React.useState<{x: number, y: number}>({x: 0, y: 0});

  const handleMouseMove = (e: React.MouseEvent) => {
    setMousePosition({ x: e.clientX, y: e.clientY });
  };

  return (
    <div className="w-full h-full flex flex-col">
      {(title || subtitle) && (
        <div className="mb-4 px-2">
          {title && <h3 className="text-lg font-bold bg-gradient-to-r from-white via-gray-100 to-gray-300 bg-clip-text text-transparent">{title}</h3>}
          {subtitle && <p className="text-sm text-gray-400 mt-1">{subtitle}</p>}
        </div>
      )}
      
      <div className="text-xs text-gray-400 px-2 mb-2">
        Heatmap • {xValues.length} × {yValues.length} cells
      </div>
      
      <div className="flex-1 relative transition-all duration-300 overflow-auto">
        <div className="p-4">
          {/* Y-axis labels */}
          <div className="flex">
            <div className="w-20 flex flex-col justify-between pr-2">
              {yValues.map((y) => (
                <div 
                  key={y} 
                  className="text-xs text-gray-400 text-right py-1"
                  style={{ height: `${100 / yValues.length}%` }}
                >
                  {y}
                </div>
              ))}
            </div>
            
            {/* Heatmap grid */}
            <div className="flex-1">
              <div className="grid gap-1" style={{ 
                gridTemplateColumns: `repeat(${xValues.length}, 1fr)`,
                gridTemplateRows: `repeat(${yValues.length}, 1fr)`,
                aspectRatio: `${xValues.length} / ${yValues.length}`
              }}>
                {yValues.map(y => 
                  xValues.map(x => {
                    const value = dataMap.get(`${x}-${y}`) || 0;
                    const color = getColor(value);
                    
                    return (
                      <div
                        key={`${x}-${y}`}
                        className="relative rounded-md cursor-pointer transition-all duration-200 hover:scale-110 hover:z-10 hover:shadow-2xl"
                        style={{ 
                          backgroundColor: color,
                          minHeight: '20px',
                          minWidth: '20px'
                        }}
                        onMouseEnter={() => setHoveredCell({ x, y, value })}
                        onMouseLeave={() => setHoveredCell(null)}
                        onMouseMove={handleMouseMove}
                      >
                        {/* Optional: Show value in cell if space allows */}
                        {xValues.length <= 10 && yValues.length <= 10 && (
                          <div className="absolute inset-0 flex items-center justify-center">
                            <span className="text-xs font-medium text-white drop-shadow-sm">
                              {formatNumber(value)}
                            </span>
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
              
              {/* X-axis labels */}
              <div className="grid gap-1 mt-2" style={{ gridTemplateColumns: `repeat(${xValues.length}, 1fr)` }}>
                {xValues.map(x => (
                  <div key={x} className="text-xs text-gray-400 text-center">
                    {x}
                  </div>
                ))}
              </div>
            </div>
          </div>
          
          {/* Color scale legend */}
          <div className="mt-4 flex items-center gap-2">
            <span className="text-xs text-gray-400">Low</span>
            <div className="flex h-4 w-32 rounded-lg overflow-hidden shadow-md">
              {colors.map((color: string, index: number) => (
                <div 
                  key={index}
                  className="flex-1 transition-all duration-300"
                  style={{ backgroundColor: color }}
                />
              ))}
            </div>
            <span className="text-xs text-gray-400">High</span>
            <span className="text-xs text-gray-500 ml-2">
              {formatNumber(minValue)} - {formatNumber(maxValue)}
            </span>
          </div>
        </div>
        
        {/* Custom tooltip */}
        {hoveredCell && (
          <div 
            className="fixed bg-gray-900/95 backdrop-blur-sm border border-gray-700/60 rounded-lg px-3 py-2 shadow-2xl z-50 pointer-events-none"
            style={{ 
              left: mousePosition.x + 10, 
              top: mousePosition.y - 10,
              transform: 'translate(0, -100%)'
            }}
          >
            <div className="text-blue-300 font-semibold text-sm">
              {hoveredCell.x} × {hoveredCell.y}
            </div>
            <div className="text-sm text-green-300">
              Value: {formatNumber(hoveredCell.value)}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};