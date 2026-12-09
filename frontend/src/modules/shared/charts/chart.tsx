import React from 'react';

export interface ChartConfig {
  [key: string]: {
    label: string;
    color: string;
  };
}

interface ChartContainerProps {
  children: React.ReactNode;
  config: ChartConfig;
  className?: string;
}

export const ChartContainer: React.FC<ChartContainerProps> = ({ 
  children, 
  config, 
  className = '' 
}) => {
  return (
    <div className={`w-full ${className}`}>
      {children}
    </div>
  );
};

interface ChartTooltipContentProps {
  active?: boolean;
  payload?: any[];
  label?: string;
  indicator?: 'dot' | 'line' | 'dashed';
}

export const ChartTooltipContent: React.FC<ChartTooltipContentProps> = ({ 
  active, 
  payload, 
  label,
  indicator = 'dot'
}) => {
  if (active && payload && payload.length) {
    return (
      <div className="bg-gray-800 border border-gray-600 rounded-lg p-3 shadow-lg">
        <p className="text-white font-medium mb-2">{label}</p>
        <div className="space-y-1">
          {payload.map((entry, index) => (
            <div key={index} className="flex items-center gap-2">
              <div 
                className={`w-2 h-2 rounded-full ${
                  indicator === 'dot' ? 'bg-current' : 
                  indicator === 'line' ? 'w-4 h-0.5 bg-current' :
                  'w-4 h-0.5 bg-current border-dashed border-t'
                }`}
                style={{ color: entry.color }}
              />
              <span className="text-sm text-gray-300">
                {entry.dataKey}: {entry.value}
              </span>
            </div>
          ))}
        </div>
      </div>
    );
  }
  return null;
};
