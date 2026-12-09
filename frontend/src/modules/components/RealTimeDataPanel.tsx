import React, { useState, useEffect } from 'react';
import { API_BASE } from '../services/api';
import { useRealTimeDataManager } from './RealTimeDataManager';

interface RealTimeDataPanelProps {
  onDataReceived?: (data: any) => void;
}

type DataSourceType = 'api' | 'excel' | 'excel_online';

const RealTimeDataPanel: React.FC<RealTimeDataPanelProps> = ({ onDataReceived }) => {
  const [sourceType, setSourceType] = useState<DataSourceType>('api');
  const [sourceName, setSourceName] = useState('');
  const [sourceUrl, setSourceUrl] = useState('');
  const [filePath, setFilePath] = useState('');
  const [sheetName, setSheetName] = useState('');
  const [accessToken, setAccessToken] = useState('');
  const [pollInterval, setPollInterval] = useState(5);
  const [dataPreview, setDataPreview] = useState<any>(null);
  const [isLoading, setIsLoading] = useState(false);
  
  const {
    isOnline,
    isConnected,
    currentSource,
    realTimeData,
    startRealTimeConnection,
    stopRealTimeConnection,
    loadCachedData
  } = useRealTimeDataManager({
    onDataUpdate: (data) => {
      console.log('RealTimeDataPanel onDataUpdate called with:', data);
      setIsLoading(false);
      if (data) {
        setDataPreview(data);
        onDataReceived?.(data);
      }
    }
  });
  
  // Add loading timeout
  useEffect(() => {
    if (isLoading) {
      const timeout = setTimeout(() => {
        setIsLoading(false);
        console.warn('Loading timeout - no data received within 30 seconds');
      }, 30000); // 30 second timeout
      
      return () => clearTimeout(timeout);
    }
  }, [isLoading]);

  const handleConnect = async () => {
    if (!sourceName.trim()) {
      alert('Please enter a source name');
      return;
    }

    setIsLoading(true);
    
    try {
      let endpoint = '';
      let payload = {};

      switch (sourceType) {
        case 'api':
          if (!sourceUrl.trim()) {
            alert('Please enter an API URL');
            return;
          }
          endpoint = '/realtime/sources/api';
          payload = {
            name: sourceName.trim(),
            url: sourceUrl.trim(),
            poll_interval: pollInterval
          };
          break;

        case 'excel':
          if (!filePath.trim()) {
            alert('Please enter an Excel file path');
            return;
          }
          endpoint = '/realtime/sources/excel';
          payload = {
            name: sourceName.trim(),
            file_path: filePath.trim(),
            sheet_name: sheetName.trim() || null,
            poll_interval: pollInterval
          };
          break;

        case 'excel_online':
          if (!sourceUrl.trim() || !accessToken.trim()) {
            alert('Please enter Excel Online URL and access token');
            return;
          }
          endpoint = '/realtime/sources/excel-online';
          payload = {
            name: sourceName.trim(),
            file_url: sourceUrl.trim(),
            access_token: accessToken.trim(),
            sheet_name: sheetName.trim() || null,
            poll_interval: pollInterval
          };
          break;
      }

      const response = await fetch(`${API_BASE}${endpoint}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
      });

      if (response.ok) {
        const result = await response.json();
        alert(result.message);
        // Start WebSocket connection for this source
        startRealTimeConnection(sourceName.trim());
      } else {
        const error = await response.json();
        alert(`Error: ${error.detail || 'Failed to add source'}`);
      }
    } catch (error) {
      console.error('Error connecting to source:', error);
      alert('Failed to connect to data source');
    }
  };

  const handleDisconnect = () => {
    stopRealTimeConnection();
    setDataPreview(null);
  };

  const handleLoadCache = () => {
    if (currentSource) {
      setIsLoading(true);
      loadCachedData();
    }
  };

  return (
    <div className="bg-gray-800 rounded-lg p-6 border border-gray-700">
      <h2 className="text-xl font-semibold mb-6 text-white">Real-Time Data Connections</h2>

      {/* Status Indicators */}
      <div className="mb-4 flex gap-4">
        <div className={`flex items-center gap-2 px-3 py-1 rounded text-sm font-medium ${
          isOnline ? 'bg-green-600 text-white' : 'bg-red-600 text-white'
        }`}>
          <div className={`w-2 h-2 rounded-full ${isOnline ? 'bg-green-400' : 'bg-red-400'}`}></div>
          {isOnline ? 'Online' : 'Offline'}
        </div>
        <div className={`flex items-center gap-2 px-3 py-1 rounded text-sm font-medium ${
          isConnected ? 'bg-blue-600 text-white' : 'bg-gray-600 text-white'
        }`}>
          <div className={`w-2 h-2 rounded-full ${isConnected ? 'bg-blue-400' : 'bg-gray-400'}`}></div>
          {isConnected ? 'Connected' : 'Disconnected'}
        </div>
      </div>

      {/* Connection Form */}
      <div className="bg-gray-700 rounded p-4 mb-6">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {/* Source Type */}
          <div>
            <label className="block text-sm font-medium text-gray-300 mb-3">Data Source Type</label>
            <select
              value={sourceType}
              onChange={(e) => setSourceType(e.target.value as DataSourceType)}
              disabled={isConnected}
              className="w-full px-3 py-2 bg-gray-600 border border-gray-500 rounded focus:outline-none focus:ring-2 focus:ring-blue-500 text-white"
            >
              <option value="api" className="bg-gray-700">REST API</option>
              <option value="excel" className="bg-gray-700">Excel File</option>
              <option value="excel_online" className="bg-gray-700">Excel Online</option>
            </select>
          </div>

          {/* Source Name */}
          <div>
            <label className="block text-sm font-medium text-gray-300 mb-3">Source Name</label>
            <input
              type="text"
              placeholder="e.g., crypto_prices, sales_data"
              value={sourceName}
              onChange={(e) => setSourceName(e.target.value)}
              disabled={isConnected}
              className="w-full px-3 py-2 bg-gray-600 border border-gray-500 rounded focus:outline-none focus:ring-2 focus:ring-blue-500 text-white placeholder-gray-400"
            />
          </div>
        </div>

        {/* Dynamic Fields */}
        <div className="mt-6 space-y-4">
          {sourceType === 'api' && (
            <div>
              <label className="block text-sm font-medium text-gray-300 mb-3">API URL</label>
              <input
                type="url"
                placeholder="https://api.example.com/data"
                value={sourceUrl}
                onChange={(e) => setSourceUrl(e.target.value)}
                disabled={isConnected}
                className="w-full px-3 py-2 bg-gray-600 border border-gray-500 rounded focus:outline-none focus:ring-2 focus:ring-blue-500 text-white placeholder-gray-400"
              />
            </div>
          )}

          {sourceType === 'excel' && (
            <>
              <div>
                <label className="block text-sm font-medium text-gray-300 mb-3">Excel File Path</label>
                <input
                  type="text"
                  placeholder="C:\data\sales.xlsx"
                  value={filePath}
                  onChange={(e) => setFilePath(e.target.value)}
                  disabled={isConnected}
                  className="w-full px-3 py-2 bg-gray-600 border border-gray-500 rounded focus:outline-none focus:ring-2 focus:ring-blue-500 text-white placeholder-gray-400"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-300 mb-3">Sheet Name (Optional)</label>
                <input
                  type="text"
                  placeholder="Sheet1"
                  value={sheetName}
                  onChange={(e) => setSheetName(e.target.value)}
                  disabled={isConnected}
                  className="w-full px-3 py-2 bg-gray-600 border border-gray-500 rounded focus:outline-none focus:ring-2 focus:ring-blue-500 text-white placeholder-gray-400"
                />
              </div>
            </>
          )}

          {sourceType === 'excel_online' && (
            <>
              <div>
                <label className="block text-sm font-medium text-gray-300 mb-3">Excel Online URL</label>
                <input
                  type="url"
                  placeholder="OneDrive/SharePoint URL"
                  value={sourceUrl}
                  onChange={(e) => setSourceUrl(e.target.value)}
                  disabled={isConnected}
                  className="w-full px-3 py-2 bg-gray-600 border border-gray-500 rounded focus:outline-none focus:ring-2 focus:ring-blue-500 text-white placeholder-gray-400"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-300 mb-3">Access Token</label>
                <input
                  type="password"
                  placeholder="Access token"
                  value={accessToken}
                  onChange={(e) => setAccessToken(e.target.value)}
                  disabled={isConnected}
                  className="w-full px-3 py-2 bg-gray-600 border border-gray-500 rounded focus:outline-none focus:ring-2 focus:ring-blue-500 text-white placeholder-gray-400"
                />
              </div>
            </>
          )}

          {/* Poll Interval */}
          <div className="flex items-center gap-4">
            <label className="text-sm font-medium text-gray-300">Poll Interval:</label>
            <input
              type="number"
              min="1"
              max="3600"
              value={pollInterval}
              onChange={(e) => setPollInterval(parseInt(e.target.value) || 5)}
              disabled={isConnected}
              className="w-20 px-2 py-1 bg-gray-600 border border-gray-500 rounded focus:outline-none focus:ring-1 focus:ring-blue-500 text-white"
            />
            <span className="text-sm text-gray-400">seconds</span>
          </div>
        </div>

        {/* Action Buttons */}
        <div className="flex flex-wrap gap-3 mt-6">
          {!isConnected ? (
            <button
              onClick={handleConnect}
              disabled={!sourceName.trim() || !isOnline}
              className="px-4 py-2 bg-blue-600 text-white rounded hover:bg-blue-700 disabled:bg-gray-600 disabled:cursor-not-allowed"
            >
              Connect Real-Time
            </button>
          ) : (
            <button
              onClick={handleDisconnect}
              className="px-4 py-2 bg-red-600 text-white rounded hover:bg-red-700"
            >
              Disconnect
            </button>
          )}

          <button
            onClick={handleLoadCache}
            disabled={!currentSource}
            className="px-4 py-2 border border-gray-500 text-gray-300 rounded hover:bg-gray-700 disabled:opacity-50 disabled:cursor-not-allowed"
          >
            Load Cached Data
          </button>

          {isConnected && (
            <button
              onClick={() => {
                // Force refresh by disconnecting and reconnecting
                stopRealTimeConnection();
                setTimeout(() => startRealTimeConnection(currentSource), 500);
              }}
              className="px-4 py-2 border border-blue-500 text-blue-400 rounded hover:bg-blue-600 hover:text-white"
            >
              Refresh Data
            </button>
          )}
        </div>
      </div>

      {/* Current Source Status */}
      {currentSource && (
        <div className="bg-gray-700 rounded p-3 mb-6">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="w-3 h-3 bg-blue-400 rounded-full animate-pulse"></div>
              <span className="text-white font-medium">Current Source:</span>
              <span className="text-blue-300 font-mono">{currentSource}</span>
            </div>
            {isConnected && (
              <div className="flex items-center gap-2 text-green-400 text-sm font-medium">
                <div className="w-2 h-2 bg-green-400 rounded-full animate-pulse"></div>
                Live Updates Active
              </div>
            )}
          </div>
        </div>
      )}

      {/* Data Display */}
      {isLoading && (
        <div className="bg-gray-700 rounded p-4 mb-6">
          <div className="flex items-center justify-center gap-4">
            <div className="w-8 h-8 border-4 border-blue-500/30 border-t-blue-500 rounded-full animate-spin"></div>
            <span className="text-gray-300 text-lg">Loading real-time data...</span>
          </div>
        </div>
      )}

      {dataPreview && !isLoading && (
        <div className="bg-gray-700 rounded p-4 mb-6">
          <div className="flex items-center justify-between mb-6">
            <h3 className="text-xl font-bold text-white">📊 Live Data Preview</h3>
            <div className="text-sm text-gray-400">
              Last updated: {new Date().toLocaleTimeString()}
            </div>
          </div>

          {/* Debug Info */}
          <div className="mb-4 p-3 bg-gray-900/50 rounded-lg border border-gray-700/50">
            <div className="text-sm text-gray-400">
              <strong className="text-white">Debug Info:</strong> 
              Rows: {dataPreview.row_count || 0}, 
              Columns: {dataPreview.column_count || 0}, 
              Data Type: {Array.isArray(dataPreview.data) ? 'Array' : typeof dataPreview.data}
            </div>
          </div>

          {/* Data Table */}
          {dataPreview.data && Array.isArray(dataPreview.data) && dataPreview.columns && Array.isArray(dataPreview.columns) ? (
            <div className="bg-gray-800 rounded border border-gray-600 overflow-hidden mb-4">
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="bg-gray-700">
                    <tr>
                      {dataPreview.columns.map((col: string, index: number) => (
                        <th key={index} className="px-3 py-2 text-left text-white font-medium border-b border-gray-600">
                          {col || `Col ${index + 1}`}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {dataPreview.data.slice(0, 10).map((row: any, rowIndex: number) => (
                      <tr key={rowIndex} className="border-b border-gray-600 hover:bg-gray-700">
                        {dataPreview.columns.map((col: string, colIndex: number) => (
                          <td key={colIndex} className="px-3 py-2 text-gray-300 font-mono text-sm">
                            {row && row[col] !== null && row[col] !== undefined ? String(row[col]) : '—'}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {dataPreview.row_count > 10 && (
                <div className="px-3 py-2 bg-gray-700 text-gray-400 text-sm border-t border-gray-600">
                  Showing first 10 rows of {dataPreview.row_count} total rows
                </div>
              )}
            </div>
          ) : (
            <div className="bg-yellow-500/10 border border-yellow-500/30 rounded-lg p-4">
              <div className="flex items-center gap-3">
                <div className="w-6 h-6 bg-yellow-500/20 rounded-full flex items-center justify-center">
                  <span className="text-yellow-400 text-sm">⚠️</span>
                </div>
                <p className="text-yellow-200">
                  Data format not recognized. Raw data is available below.
                </p>
              </div>
            </div>
          )}

          {/* Metadata */}
          <div className="mt-4 flex flex-wrap gap-4 text-sm text-gray-400">
            <div className="flex items-center gap-2">
              <span className="text-gray-500">Sheet:</span>
              <span className="text-white font-mono">{dataPreview.sheet_name || 'N/A'}</span>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-gray-500">Dimensions:</span>
              <span className="text-white font-mono">
                {dataPreview.row_count || dataPreview.data?.length || 0} × {dataPreview.column_count || dataPreview.columns?.length || 0}
              </span>
            </div>
          </div>

          {/* Raw JSON (collapsible) */}
          <details className="mt-4">
            <summary className="cursor-pointer text-sm text-gray-400 hover:text-white">
              View Raw JSON Data
            </summary>
            <pre className="bg-gray-800 p-3 rounded text-xs overflow-auto max-h-40 border border-gray-600 text-gray-300 mt-2">
              {JSON.stringify(dataPreview, null, 2)}
            </pre>
          </details>
        </div>
      )}

      {/* Instructions */}
      <div className="text-sm text-gray-400">
        <p className="mb-2">Connect to real-time APIs, Excel files, or Excel Online for live data feeds. Data is automatically cached for offline use.</p>
        <p className="mb-2">
          <strong className="text-white">API:</strong> Enter REST API URLs for web services<br/>
          <strong className="text-white">Excel:</strong> Monitor local Excel files for changes<br/>
          <strong className="text-white">Excel Online:</strong> Connect to OneDrive/SharePoint Excel files
        </p>
        <p>Examples: CoinGecko crypto prices, weather services, IoT sensors, local Excel files</p>
      </div>
    </div>
  );
};

export default RealTimeDataPanel;