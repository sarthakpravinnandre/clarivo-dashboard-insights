import React, { useMemo } from 'react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { ChartCard, ChartCardContent, ChartCardDescription, ChartCardHeader, ChartCardTitle } from './chart-card';
import { ChartContainer, ChartTooltipContent, type ChartConfig } from './chart';
import { getChartColor } from '../chartUtils';

interface BarChartCardProps {
  chartId: string;
  data: any[];
  xAxis: string;
  yAxis: string;
  title?: string;
  description?: string;
}

export function BarChartCard({ 
  chartId, 
  data, 
  xAxis, 
  yAxis, 
  title = 'Bar Chart',
  description 
}: BarChartCardProps) {
  const fillColor = getChartColor(0);

  const chartConfig = useMemo(() => ({
    [yAxis]: {
      label: yAxis,
      color: fillColor,
    },
  }), [yAxis, fillColor]) satisfies ChartConfig;
  
  if (!data || data.length === 0) {
    return (
      <ChartCard>
        <ChartCardHeader>
          <ChartCardTitle>{title}</ChartCardTitle>
          <ChartCardDescription>No data available for this chart</ChartCardDescription>
        </ChartCardHeader>
        <ChartCardContent>
          <div className="flex items-center justify-center h-48 text-gray-400">
            <div className="text-center">
              <div className="w-12 h-12 bg-gray-700 rounded-full flex items-center justify-center mx-auto mb-3">
                <svg className="w-6 h-6 text-gray-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" />
                </svg>
              </div>
              <p className="text-sm">No data available</p>
            </div>
          </div>
        </ChartCardContent>
      </ChartCard>
    );
  }
  
  return (
    <ChartCard>
      <ChartCardHeader>
        <ChartCardTitle>{title}</ChartCardTitle>
        <ChartCardDescription>
          {description || `Bar chart of ${yAxis} by ${xAxis}`}
        </ChartCardDescription>
      </ChartCardHeader>
      <ChartCardContent>
        <ChartContainer config={chartConfig} className="min-h-[200px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data} margin={{ top: 10, right: 10, left: 10, bottom: 40 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="rgba(255, 255, 255, 0.1)" />
              <XAxis 
                dataKey={xAxis} 
                angle={-30} 
                textAnchor="end" 
                height={50}
                stroke="rgba(255, 255, 255, 0.6)"
                fontSize={12}
                tickLine={false}
                axisLine={false}
              />
              <YAxis 
                stroke="rgba(255, 255, 255, 0.6)"
                fontSize={12}
                tickLine={false}
                axisLine={false}
              />
              <Tooltip 
                cursor={{ fill: 'rgba(255, 255, 255, 0.1)' }}
                content={<ChartTooltipContent indicator="dot" />} 
              />
              <Bar 
                dataKey={yAxis} 
                fill={fillColor} 
                radius={[4, 4, 0, 0]} 
                barSize={28} 
                isAnimationActive={false}
              />
            </BarChart>
          </ResponsiveContainer>
        </ChartContainer>
      </ChartCardContent>
    </ChartCard>
  );
}
