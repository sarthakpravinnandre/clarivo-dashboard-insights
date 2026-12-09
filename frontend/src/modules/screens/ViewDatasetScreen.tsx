/* eslint-disable */
import React, { useState, useMemo, useEffect, useCallback } from 'react';
import * as ReactWindow from 'react-window';
import { 
  ArrowLeft, 
  Search, 
  Filter, 
  Download, 
  BarChart2,
  Type,
  Hash,
  Calendar,
  AlertCircle,
  CheckCircle2,
  X,
  RefreshCw,
  Database,
  Clock,
  FileText,
  ChevronDown,
  Check,
} from 'lucide-react';
import { useDatasets } from '../state/DatasetsContext';
import { getFullData } from '../services/api';
import toast from 'react-hot-toast';

// --- Components ---

const ColumnInsightsPanel = ({ 
  column, 
  onClose 
}: { 
  column: any; 
  onClose: () => void;
}) => {
  if (!column) return null;

  // Helper to get icon based on type
  const getTypeIcon = (type: string) => {
    switch (type?.toLowerCase()) {
      case 'number':
      case 'integer':
      case 'float':
        return <Hash className="w-3.5 h-3.5 text-blue-400" />;
      case 'date':
      case 'datetime':
        return <Calendar className="w-3.5 h-3.5 text-purple-400" />;
      default:
        return <Type className="w-3.5 h-3.5 text-emerald-400" />;
    }
  };

  return (
    <div className="h-full flex flex-col bg-[#1E1E1E]">
      {/* Header */}
      <div className="p-2 border-b border-[#333] flex items-center justify-between bg-[#1E1E1E]">
        <div className="flex items-center gap-1.5">
          <div className="flex items-center justify-center w-4 h-4">
            {getTypeIcon(column.type)}
          </div>
          <div>
            <h3 className="text-xs font-bold text-white leading-none">{column.name}</h3>
            <span className="text-[9px] uppercase tracking-wider text-gray-500 font-medium leading-none mt-0.5 block">
              {column.type || 'String'}
            </span>
          </div>
        </div>
        <button 
          onClick={onClose}
          className="p-0.5 hover:bg-[#2A2A2A] rounded text-gray-400 hover:text-white transition-colors"
          type="button"
          title="Close"
          aria-label="Close"
        >
          <X className="w-3 h-3" />
        </button>
      </div>

      {/* Content */}
      <div className="flex-1 overflow-y-auto p-2 space-y-3 custom-scrollbar">
        
        {/* Quick Stats Grid */}
        <div className="grid grid-cols-2 gap-1.5">
          <div className="p-1.5 bg-[#252525]/50 border border-[#333] hover:border-[#444] transition-colors">
            <div className="text-[8px] uppercase tracking-wider text-gray-500 mb-0.5">Unique</div>
            <div className="text-xs font-medium text-gray-200">
              {column.uniqueCount?.toLocaleString() || '-'}
            </div>
          </div>
          <div className="p-1.5 bg-[#252525]/50 border border-[#333] hover:border-[#444] transition-colors">
            <div className="text-[8px] uppercase tracking-wider text-gray-500 mb-0.5">Missing</div>
            <div className="text-xs font-medium text-gray-200">
              {column.missingCount?.toLocaleString() || '0'}
            </div>
          </div>
        </div>

        {/* Distribution / Top Values */}
        <div>
          <h4 className="text-[9px] font-bold text-gray-500 mb-1.5 flex items-center gap-1.5 uppercase tracking-wider">
            <BarChart2 className="w-2.5 h-2.5" />
            Value Distribution
          </h4>
          
          <div className="space-y-1">
            {column.distribution?.map((item: any, i: number) => (
              <div key={i} className="group">
                <div className="flex items-center justify-between text-[10px] mb-1">
                  <span className="text-gray-400 group-hover:text-white transition-colors truncate max-w-[120px]">
                    {item.label}
                  </span>
                  <span className="text-gray-600 font-mono">{item.percent}%</span>
                </div>
                <div className="h-1 w-full bg-[#252525] overflow-hidden">
                  {/* eslint-disable-next-line react/forbid-dom-props */}
                  <div 
                    className="h-full bg-blue-500/50"
                    style={{ width: `${item.percent}%` }}
                  />
                </div>
              </div>
            ))}
            {(!column.distribution || column.distribution.length === 0) && (
                <div className="text-[10px] text-gray-600 italic">No distribution data available</div>
            )}
          </div>
        </div>

        {/* Data Quality Checks */}
        <div>
          <h4 className="text-[9px] font-bold text-gray-500 mb-1.5 flex items-center gap-1.5 uppercase tracking-wider">
            <CheckCircle2 className="w-2.5 h-2.5" />
            Quality Checks
          </h4>
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-[10px] text-emerald-400/80 bg-emerald-500/5 p-1.5 border border-emerald-500/10">
              <CheckCircle2 className="w-3 h-3" />
              <span>{column.quality?.formatting || 0} formatting errors detected</span>
            </div>
            <div className="flex items-center gap-2 text-[10px] text-gray-400 bg-[#252525]/50 p-1.5 border border-[#333]">
              <AlertCircle className="w-3 h-3" />
              <span>{column.quality?.outliers || 0} outliers found</span>
            </div>
          </div>
        </div>

      </div>
    </div>
  );
};

const PAGE_SIZE = 200;

const VirtualizedDataGrid = ({
  columns,
  activeColumn,
  onColumnClick,
  totalRows,
  loadMoreItems,
  getRow,
  height
}: {
  columns: string[];
  activeColumn: string | null;
  onColumnClick: (col: string) => void;
  totalRows: number;
  loadMoreItems: (startIndex: number, stopIndex: number) => Promise<any>;
  getRow: (index: number) => any | null;
  height: number;
}) => {
  const RWList: any = (ReactWindow as any).List;
  const safeCount = Number.isFinite(totalRows) ? Math.max(0, Math.floor(totalRows)) : 0;
  // Include the header as row 0 so it scrolls with the data.
  const rowCountWithHeader = safeCount + 1;
  const defaultListHeight = Math.max(120, (Number.isFinite(height) ? height : 400));

  if (!columns || columns.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center h-64 text-white/40">
        <p>No data available</p>
      </div>
    );
  }

  const RowComponent = useCallback(
    ({ index, style, ariaAttributes }: any) => {
      if (index === 0) {
        return (
          <div
            {...(ariaAttributes || {})}
            /* eslint-disable-next-line react/forbid-dom-props */
            style={style}
            className="flex bg-[#0A0A0A] border-b border-white/10 shrink-0"
          >
            <div className="w-10 flex-shrink-0 text-center sticky left-0 bg-[#0A0A0A] z-20">
              <div className="h-7 flex items-center justify-center text-[10px] text-white/30 font-mono border-r border-white/5">#</div>
            </div>
            {columns.map((col) => (
              <button
                key={col}
                className="h-7 px-2 border-r border-white/5 min-w-[120px] flex-1 text-left hover:bg-white/[0.02]"
                onClick={() => onColumnClick(col)}
                title={col}
                aria-label={`Select column ${col}`}
                type="button"
              >
                <span className="text-xs font-medium truncate text-white/60 hover:text-white/90">{col}</span>
              </button>
            ))}
          </div>
        );
      }

      const dataIndex = index - 1;
      const row = getRow(dataIndex);
      return (
        <div
          {...(ariaAttributes || {})}
          /* eslint-disable-next-line react/forbid-dom-props */
          style={style}
          className="flex font-mono text-xs border-b border-white/5 hover:bg-white/[0.02]"
        >
          <div className="w-10 flex-shrink-0 bg-[#0A0A0A] text-white/30 text-center border-r border-white/5 py-1 sticky left-0 z-10">
            {dataIndex + 1}
          </div>
          {columns.map((col) => (
            <div
              key={`${dataIndex}-${col}`}
              className={`px-2 py-1 border-r border-white/5 truncate max-w-[300px] flex-1 min-w-[120px] ${
                activeColumn === col ? 'bg-white/[0.01]' : ''
              }`}
              title={row ? String(row[col] ?? '') : ''}
            >
              <span className="text-white/70">{row ? (row[col]?.toString() || '') : ''}</span>
            </div>
          ))}
        </div>
      );
    },
    [activeColumn, columns, getRow]
  );

  return (
    <div className="w-full h-full bg-[#080808] flex flex-col overflow-hidden">
      {/* Data Rows */}
      <div className="flex-1 min-h-0 overflow-hidden">
        <RWList
          className="custom-scrollbar"
          defaultHeight={defaultListHeight}
          rowCount={rowCountWithHeader}
          rowHeight={28}
          rowComponent={RowComponent as any}
          // react-window v2 internally calls Object.values(rowProps); must never be null/undefined
          rowProps={{} as any}
          onRowsRendered={(_: any, overscan: any) => {
            const startIndex = Math.max(0, (overscan?.startIndex ?? 0) - 1);
            const stopIndex = (overscan?.stopIndex ?? -1) - 1;
            if (stopIndex >= 0) {
              void loadMoreItems(startIndex, stopIndex);
            }
          }}
        />
      </div>
    </div>
  );
};

// --- Main Screen ---

export const ViewDataset = ({ onBack }: { onBack?: () => void }) => {
  const { datasets, select, preview, isLoading, selectedId } = useDatasets();
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [selectedColumn, setSelectedColumn] = useState<string | null>(null);
  const [isDatasetMenuOpen, setIsDatasetMenuOpen] = useState(false);
  const [sortCol, setSortCol] = useState<string>('');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');
  const [pageCache, setPageCache] = useState<Record<number, any[]>>({});
  const [fullTotalRows, setFullTotalRows] = useState<number>(0);
  const [gridHeight, setGridHeight] = useState<number>(400);

  // Select dataset on mount or id change
  useEffect(() => {
    if (selectedId) {
      select(selectedId);
    }
  }, [selectedId, select]);

  // Always load dataset in paged/virtual view
  const loadFullData = async () => {
    if (!selectedId) return;
    try {
      const res = await getFullData(selectedId, PAGE_SIZE, 0);
      setFullTotalRows(res.total_rows || 0);
      setPageCache({ 0: res.data || [] });
    } catch (error: any) {
      toast.error(error.message || 'Failed to open paged dataset');
    }
  };

  // (No close/minimize in Data Wrangler)

  // Keep list height responsive (react-window needs a number)
  useEffect(() => {
    const update = () => {
      const h = window.innerHeight;
      // Roughly account for header + padding
      setGridHeight(Math.max(220, h - (isFullscreen ? 140 : 280)));
    };
    update();
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, [isFullscreen]);

  // Sort column in full dataset (disabled for paged/virtual mode)
  const handleColumnSort = (column: string) => {
    // Determine new sort direction
    const newDir = sortCol === column ? (sortDir === 'asc' ? 'desc' : 'asc') : 'asc';
    setSortCol(column);
    setSortDir(newDir);
    toast.success(`Sorting disabled in paged view`);
  };

  // Find the dataset metadata
  const dataset = useMemo(() => 
    datasets.find(d => d.id === selectedId), 
    [datasets, selectedId]
  );

  const previewData = useMemo(() => (preview?.data || []), [preview]);
  const columnNames = useMemo(() => preview?.columns || [], [preview]);

  // Always show paged data: reset cache and fetch first page when dataset changes.
  useEffect(() => {
    setPageCache({});
    setFullTotalRows(0);
    if (selectedId) {
      void loadFullData();
    }
  }, [selectedId]);

  const getRow = useCallback((index: number) => {
    const pageStart = Math.floor(index / PAGE_SIZE) * PAGE_SIZE;
    const page = pageCache[pageStart];
    if (!page) return null;
    return page[index - pageStart] ?? null;
  }, [pageCache]);

  const loadMoreItems = useCallback(async (startIndex: number, stopIndex: number) => {
    if (!selectedId) return;

    // Fetch by pages, not by arbitrary ranges
    const startPage = Math.floor(startIndex / PAGE_SIZE) * PAGE_SIZE;
    const endPage = Math.floor(stopIndex / PAGE_SIZE) * PAGE_SIZE;
    const pages: number[] = [];
    for (let p = startPage; p <= endPage; p += PAGE_SIZE) {
      if (!pageCache[p]) pages.push(p);
    }
    if (pages.length === 0) return;

    // Keep parallelism small to avoid UI thrash
    const toFetch = pages.slice(0, 2);
    const results = await Promise.all(
      toFetch.map((offset) => getFullData(selectedId, PAGE_SIZE, offset))
    );

    setPageCache((prev) => {
      const next = { ...prev };
      for (let i = 0; i < toFetch.length; i++) {
        next[toFetch[i]] = results[i].data || [];
      }
      return next;
    });

    // Update total rows if server returns it
    const anyTotal = results.find(r => typeof r.total_rows === 'number')?.total_rows;
    if (typeof anyTotal === 'number' && anyTotal > 0) {
      setFullTotalRows(anyTotal);
    }
  }, [selectedId, pageCache]);

  // Helper to get column stats
  const getColumnStats = (colName: string) => {
    if (!previewData.length) return { name: colName, type: 'string', distribution: [], quality: { formatting: 0, outliers: 0 } };
    
    const values = previewData.map(row => row[colName]);
    const nonNull = values.filter(v => v != null && v !== '');
    const unique = new Set(nonNull);
    
    // Simple type inference
    let type = 'string';
    if (nonNull.length > 0) {
      const sample = nonNull[0];
      if (typeof sample === 'number') type = 'number';
      else if (typeof sample === 'boolean') type = 'boolean';
      // Check for date string
      else if (typeof sample === 'string' && !isNaN(Date.parse(sample)) && sample.length > 5) type = 'date';
    }

    // Calculate Distribution
    const counts: Record<string, number> = {};
    nonNull.forEach(v => {
        const key = String(v);
        counts[key] = (counts[key] || 0) + 1;
    });

    const sortedCounts = Object.entries(counts)
        .sort(([, a], [, b]) => b - a);
    
    const total = nonNull.length;
    const topValues = sortedCounts.slice(0, 3).map(([label, count]) => ({
        label,
        count,
        percent: Math.round((count / total) * 100)
    }));

    if (sortedCounts.length > 3) {
        const otherCount = sortedCounts.slice(3).reduce((acc, [, c]) => acc + c, 0);
        topValues.push({
            label: 'Other',
            count: otherCount,
            percent: Math.round((otherCount / total) * 100)
        });
    }

    // Simple Quality Checks
    let outliers = 0;
    let formatting = 0;

    if (type === 'number') {
        const nums = nonNull.map(n => Number(n));
        // Check for NaNs which would be formatting errors in a number column
        formatting = nums.filter(n => isNaN(n)).length;
        
        const validNums = nums.filter(n => !isNaN(n));

        if (validNums.length > 4) {
             const mean = validNums.reduce((a, b) => a + b, 0) / validNums.length;
             const variance = validNums.reduce((a, b) => a + Math.pow(b - mean, 2), 0) / validNums.length;
             const stdDev = Math.sqrt(variance);
             if (stdDev > 0) {
                outliers = validNums.filter(n => Math.abs(n - mean) > 2 * stdDev).length;
             }
        }
    } else if (type === 'date') {
        formatting = nonNull.filter(v => isNaN(Date.parse(String(v)))).length;
    }

    return {
      name: colName,
      type,
      uniqueCount: unique.size,
      missingCount: values.length - nonNull.length,
      distribution: topValues,
      quality: {
          formatting,
          outliers
      }
    };
  };

  if (!dataset && !isLoading) {
    return (
      <div className="flex items-center justify-center h-screen text-white/40">
        Dataset not found
      </div>
    );
  }

  const toggleFullscreen = () => {
    setIsFullscreen(!isFullscreen);
  };

  return (
    <div className={`flex flex-col bg-[#121212] transition-all duration-300 ${
      isFullscreen ? 'fixed inset-0 z-50' : 'h-full'
    }`}>
      
      {/* Top Hero Section */}
      <div className="bg-[#121212] border-b border-[#1E1E1E] px-3 py-1 shrink-0">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <h1 className="text-sm font-bold text-white tracking-tight uppercase">Dataset Viewer</h1>
            <span className="text-xs text-gray-600">•</span>
            <span className="text-xs font-medium text-gray-400">{dataset?.name || 'No dataset'}</span>
            <span className="text-xs text-gray-600">•</span>
            <span className="text-xs text-gray-400">{dataset?.rows?.toLocaleString() || '-'} rows</span>
            <span className="text-xs text-gray-600">•</span>
            <span className="text-xs text-gray-400">{dataset?.columns || '-'} cols</span>
            <span className="text-xs text-gray-600">•</span>
            <span className="text-xs text-gray-400">{dataset?.uploaded_at ? new Date(dataset.uploaded_at).toLocaleDateString() : '-'}</span>
          </div>
          
          <div className="flex items-center gap-2">
             <div className="relative">
               <select 
                  className="appearance-none w-32 px-2 py-1 bg-[#1E1E1E] hover:bg-[#252525] border border-[#333] rounded text-xs font-medium text-white focus:outline-none focus:border-blue-500/50 transition-colors cursor-pointer pr-6"
                  value={selectedId || ''}
                  onChange={(e) => select(e.target.value)}
                  title="Select Active Dataset"
               >
                  {datasets.map(d => (
                    <option key={d.id} value={d.id}>{d.name}</option>
                  ))}
               </select>
               <ChevronDown className="absolute right-2 top-1/2 -translate-y-1/2 w-3 h-3 text-gray-500 pointer-events-none" />
             </div>
             <button 
                onClick={() => selectedId && select(selectedId)}
                className="flex items-center gap-1 px-2 py-1 bg-[#1E1E1E] hover:bg-[#2A2A2A] text-white text-xs font-medium rounded transition-colors border border-[#333]"
                title="Refresh Dataset"
              >
                <RefreshCw className="w-3 h-3" />
                <span>Refresh</span>
              </button>
          </div>
        </div>
      </div>

      {/* Main Content Area */}
      <div className="flex-1 flex overflow-hidden bg-[#121212]">
        
        {/* Data Grid Container */}
        <div className="flex-1 flex flex-col min-w-0 bg-[#121212] p-3 pt-3">
            <div className="flex-1 border border-[#333] rounded-lg overflow-hidden bg-[#1E1E1E]">
              <VirtualizedDataGrid
                columns={columnNames}
                activeColumn={selectedColumn}
                onColumnClick={(col) => setSelectedColumn(col === selectedColumn ? null : col)}
                totalRows={fullTotalRows || (dataset?.rows || (preview as any)?.total_rows || previewData.length || 0)}
                loadMoreItems={loadMoreItems}
                getRow={getRow}
                height={gridHeight}
              />
            </div>
        </div>

        {/* Right Panel - Column Insights */}
        <div className="w-64 shrink-0 bg-[#121212] p-2 pt-2 transition-all duration-300 ease-in-out flex flex-col">
          <div className="flex-1 border border-[#333] rounded-lg overflow-hidden bg-[#1E1E1E] flex flex-col">
            {selectedColumn ? (
              <ColumnInsightsPanel 
                column={getColumnStats(selectedColumn)}
                onClose={() => setSelectedColumn(null)}
              />
            ) : (
              <div className="h-full flex flex-col bg-[#1E1E1E]">
                 <div className="p-2 border-b border-[#333] flex items-center justify-between bg-[#1E1E1E]">
                    <div className="flex items-center gap-1.5">
                       <BarChart2 className="w-3 h-3 text-gray-400" />
                       <h3 className="text-[9px] font-bold text-gray-400 uppercase tracking-wider">Column Insights</h3>
                    </div>
                 </div>
                 <div className="flex-1 overflow-y-auto custom-scrollbar">
                    <div className="flex items-center px-2 py-2 text-[9px] font-bold text-gray-500 uppercase tracking-wider bg-[#1E1E1E] sticky top-0 z-10 border-b border-[#252525]">
                       <span>Dataset Columns</span>
                       <span className="ml-auto bg-[#252525] text-gray-400 px-1 py-0.5 rounded text-[8px] font-mono">{columnNames.length}</span>
                    </div>
                    <div className="space-y-0.5 p-1.5">
                       {columnNames.map((col) => {
                          const stats = getColumnStats(col);
                          return (
                             <button 
                                key={col}
                                onClick={() => setSelectedColumn(col)}
                                className="w-full flex items-center gap-1.5 px-2 py-1 rounded-sm hover:bg-[#2a2d2e] transition-colors group text-left border border-transparent hover:border-[#333]"
                             >
                                <div className="flex items-center justify-center w-4 h-4">
                                   {stats.type === 'number' ? <Hash className="w-3.5 h-3.5 text-blue-400" /> : 
                                    stats.type === 'date' ? <Calendar className="w-3.5 h-3.5 text-purple-400" /> :
                                    <Type className="w-3.5 h-3.5 text-emerald-400" />}
                                </div>
                                <div className="flex-1 min-w-0">
                                   <div className="flex items-center justify-between">
                                      <span className="text-xs text-gray-300 group-hover:text-white truncate font-medium">{col}</span>
                                      <span className="text-[9px] text-gray-600 group-hover:text-gray-500 uppercase tracking-wider ml-2 opacity-0 group-hover:opacity-100 transition-opacity">{stats.type}</span>
                                   </div>
                                </div>
                             </button>
                          );
                       })}
                    </div>
                 </div>
              </div>
            )}
          </div>
        </div>

      </div>
    </div>
  );
};

export default ViewDataset;
