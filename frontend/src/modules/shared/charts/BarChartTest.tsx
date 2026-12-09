import React from 'react';
import { BarChart } from './BarChart';

export const BarChartTest: React.FC = () => {
  const testData = [
    { category: 'A', value: 10 },
    { category: 'B', value: 20 },
    { category: 'C', value: 15 },
    { category: 'D', value: 25 },
    { category: 'E', value: 12 }
  ];

  return (
    <div className="w-full h-96 bg-gray-900 p-4">
      <BarChart
        data={testData}
        title="Test Bar Chart"
        showValues={true}
        showGrid={true}
        colorScheme="categorical"
        sortBy="descending"
      />
    </div>
  );
};