import React from 'react';
import { useDatasets } from '../../state/DatasetsContext';

export const DataDebugger: React.FC = () => {
  const { preview } = useDatasets();
  
  if (!preview?.data || preview.data.length === 0) {
    return (
      <div className="bg-yellow-500/10 border border-yellow-500/20 rounded-lg p-4 mb-4">
        <h3 className="text-yellow-400 text-lg mb-2">Data Debugger</h3>
        <p className="text-yellow-300">No data available</p>
      </div>
    );
  }

  const sampleRow = preview.data[0];
  const columns = preview.columns || [];
  
  return (
    <div className="bg-blue-500/10 border border-blue-500/20 rounded-lg p-4 mb-4">
      <h3 className="text-blue-400 text-lg mb-2">Data Debugger</h3>
      <div className="text-sm text-blue-300 space-y-1">
        <p><strong>Total rows:</strong> {preview.data.length}</p>
        <p><strong>Columns:</strong> {columns.join(', ')}</p>
        <p><strong>Sample row keys:</strong> {Object.keys(sampleRow).join(', ')}</p>
        <p><strong>Sample row data:</strong></p>
        <pre className="bg-black/20 p-2 rounded text-xs overflow-x-auto">
          {JSON.stringify(sampleRow, null, 2)}
        </pre>
      </div>
    </div>
  );
};
