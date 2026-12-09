import React, { useState, useEffect, useCallback } from 'react';
import { Grid } from 'react-window';
import axios from 'axios';
import { API_BASE } from '../services/api';

// Types
interface VirtualizedDataGridProps {
  datasetId: string;
  previewMode?: boolean;
  onColumnSelect?: (column: string | null) => void;
  selectedColumn?: string | null;
}

interface DataQueryRequest {
  offset: number;
  limit: number;
  sort?: any[];
  filters?: any[];
  sql_query?: string;
}

interface DataQueryResponse {
  data: Record<string, any>[];
  columns: string[];
  total_rows: number;
  offset: number;
  limit: number;
  has_more: boolean;
}

// Constants
const ROW_HEIGHT = 32;
const HEADER_HEIGHT = 40;
const COLUMN_WIDTH = 150;
const PREVIEW_ROWS = 500;

// Main component
export const VirtualizedDataGrid: React.FC<VirtualizedDataGridProps> = ({
  datasetId,
  previewMode = false,
  onColumnSelect,
  selectedColumn
}) => {
  const [data, setData] = useState<Record<string, any>[]>([]);
  const [columns, setColumns] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // API function
  const queryDatasetData = useCallback(async (datasetId: string, request: DataQueryRequest): Promise<DataQueryResponse> => {
    const response = await axios.post(`${API_BASE}/datasets/${datasetId}/query`, request);
    return response.data;
  }, []);

  // Load data function
  const loadData = useCallback(async () => {
    if (!datasetId) return;

    setLoading(true);
    setError(null);
    try {
      const request: DataQueryRequest = {
        offset: 0,
        limit: previewMode ? PREVIEW_ROWS : 100
      };

      const response = await queryDatasetData(datasetId, request);
      setData(response.data);
      setColumns(response.columns);
    } catch (err) {
      console.error('Error loading data:', err);
      const errorMessage = err instanceof Error ? err.message : 'Failed to load data';
      setError(errorMessage);
      setData([]);
      setColumns([]);
    } finally {
      setLoading(false);
    }
  }, [datasetId, previewMode, queryDatasetData]);

  // Initial load
  useEffect(() => {
    loadData();
  }, [loadData]);

  // Render grid
  const renderGrid = () => {
    if (!datasetId) {
      return (
        <div className="flex items-center justify-center h-full text-gray-500">
          No dataset selected
        </div>
      );
    }

    if (error) {
      return (
        <div className="flex flex-col items-center justify-center h-full text-gray-500 space-y-4">
          <div className="text-center">
            <div className="text-red-400 text-sm mb-2">⚠️ Connection Error</div>
            <div className="text-xs text-gray-400 max-w-xs">{error}</div>
          </div>
          <button
            onClick={() => loadData()}
            className="px-3 py-1 text-xs bg-blue-600 hover:bg-blue-700 text-white rounded transition-colors"
          >
            Retry
          </button>
        </div>
      );
    }

    if (columns.length === 0) {
      return (
        <div className="flex items-center justify-center h-full text-gray-500">
          {loading ? 'Loading...' : 'No data available'}
        </div>
      );
    }

    return (
      <div className="h-full">
        <div className="border border-gray-600 rounded">
          {/* Simple table for now */}
          <div className="max-h-96 overflow-auto">
            <table className="w-full text-xs">
              <thead className="bg-gray-800 sticky top-0">
                <tr>
                  {columns.map((column) => (
                    <th
                      key={column}
                      className="px-2 py-1 text-left border-r border-gray-600 text-gray-200 font-medium"
                      style={{ minWidth: COLUMN_WIDTH }}
                    >
                      {column}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {data.map((row, index) => (
                  <tr key={index} className={index % 2 === 0 ? 'bg-gray-900' : 'bg-gray-850'}>
                    {columns.map((column) => {
                      const value = row[column];
                      const displayValue = value === null || value === undefined ? '' : String(value);
                      return (
                        <td
                          key={column}
                          className="px-2 py-1 border-r border-gray-700 text-gray-300 truncate"
                          style={{ minWidth: COLUMN_WIDTH }}
                          title={displayValue}
                        >
                          {displayValue}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="h-full w-full bg-gray-900 text-gray-100">
      {renderGrid()}
    </div>
  );
};