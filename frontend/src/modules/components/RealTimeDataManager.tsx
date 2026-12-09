import React, { useState, useEffect, useRef, useCallback } from 'react';
import toast from 'react-hot-toast';
import { API_BASE } from '../services/api';

interface RealTimeDataManagerProps {
  onDataUpdate?: (data: any) => void;
}

const useRealTimeDataManager = ({ onDataUpdate }: RealTimeDataManagerProps) => {
  const [isOnline, setIsOnline] = useState(navigator.onLine);
  const [isConnected, setIsConnected] = useState(false);
  const [currentSource, setCurrentSource] = useState<string>('');
  const [realTimeData, setRealTimeData] = useState<any>(null);
  const wsRef = useRef<WebSocket | null>(null);

  // Connectivity detection
  useEffect(() => {
    const handleOnline = () => {
      setIsOnline(true);
      toast.success('Back online - attempting to reconnect real-time data');
      if (currentSource) {
        connectWebSocket(currentSource);
      }
    };
    
    const handleOffline = () => {
      setIsOnline(false);
      toast('Offline - using cached data', { icon: '⚠️' });
      disconnectWebSocket();
      loadCachedData();
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [currentSource]);

  const connectWebSocket = useCallback((sourceUrl: string) => {
    if (!isOnline) {
      loadCachedData();
      return;
    }

    if (wsRef.current) {
      wsRef.current.close();
    }

    try {
      const ws = new WebSocket('ws://localhost:8000/ws/realtime');
      
      ws.onopen = () => {
        setIsConnected(true);
        toast.success('Real-time connection established');
        
        // Send subscription request with source name
        ws.send(JSON.stringify({ action: "subscribe", source: sourceUrl }));
        
        // Immediately request cached data to show something while waiting for updates
        loadCachedData();
      };
      
      ws.onmessage = (event) => {
        try {
          const message = JSON.parse(event.data);
          console.log('🔄 WebSocket message received:', message);
          
          if (message.type === 'update') {
            console.log('📊 Updating data:', message.data);
            console.log('📊 Data type:', typeof message.data);
            console.log('📊 Data keys:', message.data ? Object.keys(message.data) : 'No data');
            setRealTimeData(message.data);
            onDataUpdate?.(message.data);
            toast.success('Real-time data updated');
          } else if (message.type === 'subscribed') {
            console.log('✅ Subscribed to:', message.source);
            toast.success(`Subscribed to ${message.source}`);
          } else if (message.type === 'error') {
            console.error('❌ WebSocket error:', message.message);
            toast.error(`Real-time error: ${message.message}`);
          } else {
            console.log('❓ Unknown message type:', message.type, message);
          }
        } catch (e) {
          console.error('❌ Failed to parse WebSocket message:', e, 'Raw data:', event.data);
        }
      };
      
      ws.onclose = () => {
        setIsConnected(false);
        toast('Real-time connection lost', { icon: '⚠️' });
      };
      
      ws.onerror = (error) => {
        console.error('WebSocket error:', error);
        toast.error('Real-time connection failed');
      };
      
      wsRef.current = ws;
      setCurrentSource(sourceUrl);
    } catch (e) {
      console.error('Failed to create WebSocket:', e);
      toast.error('Failed to connect to real-time service');
    }
  }, [isOnline, onDataUpdate]);

  const disconnectWebSocket = useCallback(() => {
    if (wsRef.current) {
      wsRef.current.close();
      wsRef.current = null;
      setIsConnected(false);
    }
  }, []);

  const loadCachedData = useCallback(async () => {
    if (!currentSource) return;
    
    try {
      const response = await fetch(`${API_BASE}/realtime/cache/${encodeURIComponent(currentSource)}`);
      const data = await response.json();
      
      if (data.cached && data.data) {
        setRealTimeData(data.data);
        onDataUpdate?.(data.data);
        toast('Loaded cached data', { icon: '📦' });
      } else {
        onDataUpdate?.(null); // Reset loading state
        toast('No cached data available', { icon: '⚠️' });
      }
    } catch (e) {
      console.error('Failed to load cached data:', e);
      onDataUpdate?.(null); // Reset loading state on error
      toast.error('Failed to load cached data');
    }
  }, [currentSource, onDataUpdate]);

  const startRealTimeConnection = useCallback((sourceUrl: string) => {
    setCurrentSource(sourceUrl);
    connectWebSocket(sourceUrl);
  }, [connectWebSocket]);

  const stopRealTimeConnection = useCallback(() => {
    disconnectWebSocket();
    setCurrentSource('');
  }, [disconnectWebSocket]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      disconnectWebSocket();
    };
  }, [disconnectWebSocket]);

  return {
    isOnline,
    isConnected,
    currentSource,
    realTimeData,
    startRealTimeConnection,
    stopRealTimeConnection,
    loadCachedData
  };
};

export { useRealTimeDataManager };
export default useRealTimeDataManager;