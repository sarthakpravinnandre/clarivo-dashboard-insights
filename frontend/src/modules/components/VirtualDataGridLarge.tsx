/**
 * Virtual Scrolling Data Grid Component
 * Efficiently renders large datasets using virtual scrolling
 */

import React, { useState, useCallback, useMemo, useRef, useEffect } from 'react';
import { AlertTriangle } from 'lucide-react';
import {
  getVirtualizationBounds,
  LARGE_DATA_CONFIG,
  getMemoryInfo,
  estimateMemoryUsage,
  getMemoryWarningLevel,
} from '../utils/dataOptimization';

interface VirtualDataGridProps {
  data: Array<Record<string, any>>;
  columns: string[];
  rowHeight?: number;
  containerHeight?: number;
  onCellClick?: (rowIndex: number, colName: string) => void;
  onCellDoubleClick?: (rowIndex: number, colName: string) => void;
  selectedCells?: {
    startRow: number;
    startCol: number;
    endRow: number;
    endCol: number;
  } | null;
  editable?: boolean;
}

/**
 * Virtual scrolling data grid for large datasets
 * Only renders visible rows to save memory and improve performance
 */
export const VirtualDataGrid: React.FC<VirtualDataGridProps> = ({
  data,
  columns,
  rowHeight = LARGE_DATA_CONFIG.ROW_HEIGHT,
  containerHeight = 500,
  onCellClick,
  onCellDoubleClick,
  selectedCells,
  editable = true,
}) => {
  const [scrollTop, setScrollTop] = useState(0);
  const containerRef = useRef<HTMLDivElement>(null);
  
  // Calculate which rows should be rendered
  const { startRow, endRow } = useMemo(() => {
    return getVirtualizationBounds(scrollTop, containerHeight, rowHeight, data.length);
  }, [scrollTop, containerHeight, rowHeight, data.length]);

  // Get visible rows
  const visibleRows = useMemo(() => {
    return data.slice(startRow, endRow);
  }, [data, startRow, endRow]);

  // Handle scroll
  const handleScroll = useCallback((e: React.UIEvent<HTMLDivElement>) => {
    const target = e.currentTarget;
    setScrollTop(target.scrollTop);
  }, []);

  // Memory warning
  const memoryLevel = getMemoryWarningLevel(data.length, columns.length);
  const memoryEstimate = estimateMemoryUsage(data.length, columns.length);

  return (
    <div className="flex flex-col h-full bg-[#121212]">
      {/* Memory Warning */}
      {memoryLevel !== 'safe' && (
        <div className={`px-3 py-2 flex items-center gap-2 border-b ${
          memoryLevel === 'warning'
            ? 'bg-yellow-500/10 border-yellow-500/20 text-yellow-300'
            : 'bg-red-500/10 border-red-500/20 text-red-300'
        }`}>
          <AlertTriangle className="w-4 h-4 flex-shrink-0" />
          <span className="text-xs font-medium">
            {memoryLevel === 'warning'
              ? `Large dataset (${memoryEstimate}) - performance may be slower`
              : `Very large dataset (${memoryEstimate}) - consider filtering data`}
          </span>
        </div>
      )}

      {/* Virtual Grid */}
      <div
        ref={containerRef}
        onScroll={handleScroll}
        className="flex-1 overflow-auto custom-scrollbar"
        style={{ height: containerHeight }}
      >
        {/* Spacer before visible rows */}
        <div style={{ height: startRow * rowHeight }} />

        {/* Visible rows table */}
        <table className="w-full text-left border-collapse text-xs">
          <thead className="sticky top-0 z-20">
            <tr className="bg-[#0A0A0A] border-b border-white/10">
              <th className="w-10 px-2 py-1 text-center text-white/30 font-mono text-[9px]">#</th>
              {columns.map((col) => (
                <th
                  key={col}
                  className="px-2 py-1 text-white/60 font-medium text-[9px] border-r border-white/5 min-w-[100px]"
                  title={col}
                >
                  {col}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {visibleRows.map((row, relativeIndex) => {
              const absoluteIndex = startRow + relativeIndex;
              return (
                <tr
                  key={absoluteIndex}
                  className="hover:bg-white/[0.02] border-b border-white/5"
                  data-row-index={absoluteIndex}
                >
                  <td className="w-10 px-2 py-1 text-center text-white/30 font-mono text-[9px] bg-[#0A0A0A] border-r border-white/5">
                    {absoluteIndex + 1}
                  </td>
                  {columns.map((col) => {
                    const isSelected =
                      selectedCells &&
                      absoluteIndex >= Math.min(selectedCells.startRow, selectedCells.endRow) &&
                      absoluteIndex <= Math.max(selectedCells.startRow, selectedCells.endRow);

                    return (
                      <td
                        key={`${absoluteIndex}-${col}`}
                        className={`px-2 py-1 border-r border-white/5 truncate max-w-[300px] cursor-cell ${
                          isSelected ? 'bg-blue-500/20' : 'hover:bg-white/[0.01]'
                        }`}
                        onClick={() => onCellClick?.(absoluteIndex, col)}
                        onDoubleClick={() => onCellDoubleClick?.(absoluteIndex, col)}
                        title={String(row[col] || '')}
                      >
                        <span className="text-white/70">
                          {String(row[col] || '')}
                        </span>
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>

        {/* Spacer after visible rows */}
        <div style={{ height: Math.max(0, (data.length - endRow) * rowHeight) }} />
      </div>

      {/* Footer Stats */}
      <div className="px-3 py-2 border-t border-[#333] bg-[#0A0A0A] text-xs text-white/50 flex items-center justify-between">
        <div>
          Showing {startRow + 1} - {Math.min(endRow, data.length)} of {data.length.toLocaleString()} rows
        </div>
        <div className="text-[9px]">
          Memory: {memoryEstimate} | Columns: {columns.length}
        </div>
      </div>
    </div>
  );
};

export default VirtualDataGrid;
