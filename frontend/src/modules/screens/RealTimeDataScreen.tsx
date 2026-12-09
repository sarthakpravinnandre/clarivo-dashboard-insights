import React from 'react';
import RealTimeDataPanel from '../components/RealTimeDataPanel';

export const RealTimeDataScreen: React.FC = () => {
  return (
    <div className="p-6 max-w-4xl mx-auto">
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-white mb-2">Real-Time Data Connections</h1>
        <p className="text-gray-400">
          Connect to live data sources for real-time analytics. Data is automatically cached for offline use.
        </p>
      </div>

      <RealTimeDataPanel />
    </div>
  );
};