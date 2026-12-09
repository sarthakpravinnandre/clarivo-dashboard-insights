/**
 * Data Optimization Utilities for Large Dataset Handling
 * Optimized for 8GB RAM systems
 */

/**
 * Configuration for large dataset handling
 * Optimized to match Excel's limits: max ~1M rows, fast loading
 */
export const LARGE_DATA_CONFIG = {
  // Chunk size for loading data (rows per chunk) - reduced to prevent OOM
  CHUNK_SIZE: 50000, // 50K rows per chunk (prevent memory spikes during parallel load)
  
  // Maximum recommended data size in memory (bytes) - Excel optimized
  MAX_MEMORY_USAGE: 400 * 1024 * 1024, // 400 MB (reduced from 500 MB for safety)
  
  // Virtual scrolling settings
  VIRTUAL_SCROLL_BUFFER: 50, // Reduced buffer for smaller memory footprint
  ROW_HEIGHT: 24, // Height of each row in pixels
  
  // Warning thresholds - tighter for Excel compatibility
  MEMORY_WARNING_THRESHOLD: 250 * 1024 * 1024, // 250 MB
  ROWS_WARNING_THRESHOLD: 1000000, // 1 million rows
};

/**
 * Check if data size is safe for current system memory
 */
export const isDataSizeAcceptable = (rows: number, columns: number): boolean => {
  // Estimate bytes: ~100 bytes per cell average (conservative)
  const estimatedBytes = rows * columns * 100;
  return estimatedBytes <= LARGE_DATA_CONFIG.MAX_MEMORY_USAGE;
};

/**
 * Get memory warning level
 * Returns: 'safe' | 'warning' | 'danger'
 */
export const getMemoryWarningLevel = (rows: number, columns: number): 'safe' | 'warning' | 'danger' => {
  const estimatedBytes = rows * columns * 100;
  
  if (estimatedBytes > LARGE_DATA_CONFIG.MAX_MEMORY_USAGE) {
    return 'danger';
  } else if (estimatedBytes > LARGE_DATA_CONFIG.MEMORY_WARNING_THRESHOLD) {
    return 'warning';
  }
  return 'safe';
};

/**
 * Format bytes to human readable format
 */
export const formatBytes = (bytes: number): string => {
  if (bytes === 0) return '0 Bytes';
  
  const k = 1024;
  const sizes = ['Bytes', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  
  return Math.round(bytes / Math.pow(k, i) * 100) / 100 + ' ' + sizes[i];
};

/**
 * Estimate memory usage (optimized calculation)
 * Matches Excel's compression: ~50 bytes per cell average
 */
export const estimateMemoryUsage = (rows: number, columns: number): string => {
  // Excel-like estimation: 50 bytes per cell (with compression)
  // vs our previous 100 bytes - this is more realistic
  const estimatedBytes = rows * columns * 50;
  return formatBytes(estimatedBytes);
};

/**
 * Get chunk size based on available memory and data size
 * Optimized to match Excel limits (1M rows max)
 */
export const getOptimalChunkSize = (totalRows: number): number => {
  // Use smaller chunks to prevent OOM when loading in parallel
  // With 4 parallel requests, actual memory = chunkSize * 4 * bytes_per_row
  if (totalRows > 2000000) {
    return 25000; // Ultra-large datasets (safe, prevents OOM)
  } else if (totalRows > 1000000) {
    return 50000; // 1M+ rows (safe with 4 parallel = 200K rows in memory)
  } else if (totalRows > 500000) {
    return 75000; // Large datasets
  } else if (totalRows > 100000) {
    return 100000; // Medium datasets
  }
  return LARGE_DATA_CONFIG.CHUNK_SIZE; // Default 50K
};

/**
 * Calculate optimal virtual scroll height
 */
export const getOptimalVirtualHeight = (visibleRows: number): number => {
  return visibleRows * LARGE_DATA_CONFIG.ROW_HEIGHT;
};

/**
 * Debounce function for scroll events
 */
export const debounce = <T extends (...args: any[]) => any>(
  func: T,
  wait: number
): ((...args: Parameters<T>) => void) => {
  let timeout: NodeJS.Timeout | null = null;
  
  return (...args: Parameters<T>) => {
    if (timeout) clearTimeout(timeout);
    timeout = setTimeout(() => {
      func(...args);
    }, wait);
  };
};

/**
 * Throttle function for scroll events
 */
export const throttle = <T extends (...args: any[]) => any>(
  func: T,
  limit: number
): ((...args: Parameters<T>) => void) => {
  let inThrottle: boolean = false;
  
  return (...args: Parameters<T>) => {
    if (!inThrottle) {
      func(...args);
      inThrottle = true;
      setTimeout(() => {
        inThrottle = false;
      }, limit);
    }
  };
};

/**
 * Clean up large data from memory
 */
export const cleanupData = async (data: any): Promise<void> => {
  try {
    // Allow garbage collection
    if (global.gc) {
      global.gc();
    }
  } catch (e) {
    // gc not available or disabled
    console.log('Manual garbage collection not available');
  }
};

/**
 * Split array into chunks
 */
export const chunkArray = <T>(array: T[], chunkSize: number): T[][] => {
  const chunks: T[][] = [];
  for (let i = 0; i < array.length; i += chunkSize) {
    chunks.push(array.slice(i, i + chunkSize));
  }
  return chunks;
};

/**
 * Get row virtualization bounds
 */
export const getVirtualizationBounds = (
  scrollTop: number,
  containerHeight: number,
  rowHeight: number,
  totalRows: number
): { startRow: number; endRow: number } => {
  const buffer = LARGE_DATA_CONFIG.VIRTUAL_SCROLL_BUFFER;
  
  const startRow = Math.max(0, Math.floor(scrollTop / rowHeight) - buffer);
  const endRow = Math.min(
    totalRows,
    Math.ceil((scrollTop + containerHeight) / rowHeight) + buffer
  );
  
  return { startRow, endRow };
};

/**
 * Check if dataset is too large for safe editing
 */
export const isTooLargeForEditing = (rows: number, columns: number): boolean => {
  return rows > LARGE_DATA_CONFIG.ROWS_WARNING_THRESHOLD || !isDataSizeAcceptable(rows, columns);
};

/**
 * Get recommendation for large datasets
 */
export const getLargeDatasetRecommendation = (rows: number, columns: number): string => {
  const memoryLevel = getMemoryWarningLevel(rows, columns);
  const estimatedMemory = estimateMemoryUsage(rows, columns);
  
  if (memoryLevel === 'danger') {
    return `Dataset is too large (estimated ${estimatedMemory}). Consider filtering data or working with smaller chunks.`;
  } else if (memoryLevel === 'warning') {
    return `Large dataset (estimated ${estimatedMemory}). Performance may be slower. Consider filtering data for better responsiveness.`;
  }
  
  return `Dataset size is acceptable (estimated ${estimatedMemory}). Performance should be good.`;
};

/**
 * Monitor memory usage (useful for debugging)
 * Uses performance.memory if available (Chrome/Chromium only)
 */
export const getMemoryInfo = (): { used: string; limit: string; percentage: number } => {
  try {
    const perfMem = (performance as any).memory;
    if (typeof performance !== 'undefined' && perfMem) {
      const used = formatBytes(perfMem.usedJSHeapSize);
      const limit = formatBytes(perfMem.jsHeapSizeLimit);
      const percentage = (perfMem.usedJSHeapSize / perfMem.jsHeapSizeLimit) * 100;
      
      return { used, limit, percentage: Math.round(percentage * 100) / 100 };
    }
  } catch (e) {
    // performance.memory not available in this browser
  }
  
  return { used: 'N/A', limit: 'N/A', percentage: 0 };
};
