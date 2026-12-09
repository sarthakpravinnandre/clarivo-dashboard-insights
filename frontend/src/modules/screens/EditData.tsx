import React, { useMemo, useState, useEffect, useCallback, useRef } from 'react';
import * as ReactWindow from 'react-window';
import { useDatasets } from '../state/DatasetsContext';
import { patchDatasetData, getFullData, addDatasetRow, deleteDatasetRow, addDatasetColumn, deleteDatasetColumn, type DatasetCellPatch } from '../services/api';
import { computeColumnWidths } from '../shared/table/columnSizing';
import toast from 'react-hot-toast';
import {
  Save,
  RotateCcw,
  Plus,
  Trash2,
  Edit3,
  Check,
  X,
  Copy,
  Scissors,
  Clipboard,
  Calculator,
  Undo,
  Redo,
  AlertTriangle,
  BarChart3,
  Hash,
  TrendingUp,
  TrendingDown,
} from 'lucide-react';

type DataRow = Record<string, any>;

const PAGE_SIZE = 200;
const ROW_HEIGHT_PX = 24;
const DEFAULT_COL_WIDTH_PX = 160;

interface CellSelection {
  startRow: number;
  startCol: number;
  endRow: number;
  endCol: number;
}

export const EditData: React.FC = () => {
  const { datasets, selectedId, preview, refresh } = useDatasets();
  const [rows, setRows] = useState<DataRow[]>([]);
  const [columns, setColumns] = useState<string[]>([]);
  const [columnWidths, setColumnWidths] = useState<Record<string, number>>({});
  const [editingCell, setEditingCell] = useState<{ row: number; col: string } | null>(null);
  const [editValue, setEditValue] = useState<string>('');
  const [editingColumnName, setEditingColumnName] = useState<{ oldName: string; newName: string } | null>(null);
  const [hasChanges, setHasChanges] = useState(false);
  const [originalData, setOriginalData] = useState<{ rows: DataRow[]; columns: string[] } | null>(null);
  const [selectedCells, setSelectedCells] = useState<CellSelection | null>(null);
  const [clipboard, setClipboard] = useState<any[][]>([]);
  const [history, setHistory] = useState<Array<{ rows: DataRow[]; action: string }>>([]);
  const [historyIndex, setHistoryIndex] = useState(-1);
  const [showContextMenu, setShowContextMenu] = useState<{ x: number; y: number; row: number; col: string } | null>(null);
  const [formulaBar, setFormulaBar] = useState<string>('');
  const [isCreatingNew, setIsCreatingNew] = useState(false);
  const [newDatasetName, setNewDatasetName] = useState('New Dataset');
  const [newDatasetCols, setNewDatasetCols] = useState(3);
  const [newDatasetRows, setNewDatasetRows] = useState(5);
  // Data Wrangler always uses paged/virtual ("maximized") mode.
  const [showFullData, setShowFullData] = useState(true);
  const [pageCache, setPageCache] = useState<Record<number, DataRow[]>>({});
  const [rowIdCache, setRowIdCache] = useState<Record<number, Array<number | null>>>({});
  const [fullTotalRows, setFullTotalRows] = useState<number>(0);
  const [pendingEdits, setPendingEdits] = useState<Record<string, DatasetCellPatch>>({});
  const [pagedHistory, setPagedHistory] = useState<Array<Record<string, DatasetCellPatch>>>([{}]);
  const [pagedHistoryIndex, setPagedHistoryIndex] = useState(0);
  const inFlightPagesRef = useRef<
    Record<number, Promise<{ rows: DataRow[]; rowIds: Array<number | null>; totalRows: number | null }>>
  >({});
  const [isAddingColumn, setIsAddingColumn] = useState(false);
  const [newColumnName, setNewColumnName] = useState('');
  const [newColumnType, setNewColumnType] = useState('VARCHAR');

  // Load data when preview changes
  useEffect(() => {
    if (preview?.data && preview?.columns) {
      const dataRows = [...preview.data];
      const dataCols = [...preview.columns];
      setRows(dataRows);
      setColumns(dataCols);
      setPageCache({});
      // Cache preview row_ids at offset 0 so small-dataset editing can PATCH too.
      setRowIdCache({ 0: Array.isArray((preview as any)?.row_ids) ? ((preview as any).row_ids as Array<number | null>) : [] });
      setFullTotalRows(0);
      setPendingEdits({});
      setOriginalData({ rows: JSON.parse(JSON.stringify(dataRows)), columns: [...dataCols] });
      setHasChanges(false);
      setHistory([{ rows: JSON.parse(JSON.stringify(dataRows)), action: 'Initial load' }]);
      setHistoryIndex(0);
      // Always paged/virtual; keep showFullData=true
    }
  }, [preview]);

  const effectiveRowCount = fullTotalRows || rows.length;

  const getRow = useCallback((index: number) => {
    const pageStart = Math.floor(index / PAGE_SIZE) * PAGE_SIZE;
    const page = pageCache[pageStart];
    if (!page) return null;
    return page[index - pageStart] ?? null;
  }, [pageCache]);

  const getRowId = useCallback((index: number) => {
    const pageStart = Math.floor(index / PAGE_SIZE) * PAGE_SIZE;
    const ids = rowIdCache[pageStart];
    if (!ids) return null;
    return ids[index - pageStart] ?? null;
  }, [rowIdCache]);

  const loadMoreItems = useCallback(async (startIndex: number, stopIndex: number) => {
    if (!selectedId) return;
    if (!showFullData) return;

    const startPage = Math.floor(Math.max(0, startIndex) / PAGE_SIZE) * PAGE_SIZE;
    const endPage = Math.floor(Math.max(0, stopIndex) / PAGE_SIZE) * PAGE_SIZE;
    const pages: number[] = [];

    for (let p = startPage; p <= endPage; p += PAGE_SIZE) {
      if (!pageCache[p]) pages.push(p);
    }
    if (pages.length === 0) return;

    const toFetch = pages.slice(0, 2);
    const results = await Promise.all(toFetch.map((offset) => getFullData(selectedId, PAGE_SIZE, offset)));

    setPageCache((prev) => {
      const next = { ...prev };
      for (let i = 0; i < toFetch.length; i++) {
        next[toFetch[i]] = (results[i].data as any[]) as DataRow[];
      }
      return next;
    });

    setRowIdCache((prev) => {
      const next = { ...prev };
      for (let i = 0; i < toFetch.length; i++) {
        const ids = results[i].row_ids;
        if (Array.isArray(ids)) next[toFetch[i]] = ids;
      }
      return next;
    });

    const anyTotal = results.find((r) => typeof r.total_rows === 'number')?.total_rows;
    if (typeof anyTotal === 'number' && anyTotal > 0) {
      setFullTotalRows(anyTotal);
    }
  }, [selectedId, showFullData, pageCache]);

  const getRowIdForIndex = useCallback(async (index: number): Promise<number | null> => {
    if (!showFullData) {
      const ids = rowIdCache[0];
      return ids ? (ids[index] ?? null) : null;
    }

    // For paged mode, ensure the page is loaded
    const pageStart = Math.floor(index / PAGE_SIZE) * PAGE_SIZE;
    if (!pageCache[pageStart] || !rowIdCache[pageStart]) {
      await loadMoreItems(index, index);
    }

    const ids = rowIdCache[pageStart];
    return ids ? (ids[index - pageStart] ?? null) : null;
  }, [showFullData, pageCache, rowIdCache, loadMoreItems]);

  // Auto-open paged view whenever the dataset preview changes (selection/refresh/cleaning).
  useEffect(() => {
    if (!selectedId) return;
    if (!preview?.data || !preview?.columns) return;
    void loadFullData();
  }, [selectedId, preview]);

  const ensureRowReady = useCallback(async (index: number) => {
    if (!showFullData) {
      const ids = rowIdCache[0];
      const rowId = ids ? (ids[index] ?? null) : null;
      return { row: rows[index] ?? null, rowId: rowId as number | null };
    }

    const pageStart = Math.floor(index / PAGE_SIZE) * PAGE_SIZE;
    const within = index - pageStart;

    const cachedPage = pageCache[pageStart];
    const cachedRow = cachedPage ? (cachedPage[within] ?? null) : null;
    const cachedIds = rowIdCache[pageStart];
    const cachedId = cachedIds ? (cachedIds[within] ?? null) : null;

    // If we have the row but don't have the row id yet, force a refetch of the page
    // so patch-based editing can work without requiring the user to scroll.
    const needsIdRefetch = cachedRow != null && cachedId == null;
    if (cachedRow != null && !needsIdRefetch) {
      return { row: cachedRow, rowId: cachedId };
    }

    if (!selectedId) {
      return { row: null, rowId: null };
    }

    let request = inFlightPagesRef.current[pageStart];
    if (!request) {
      request = (async () => {
        const res = await getFullData(selectedId, PAGE_SIZE, pageStart);
        const fetchedRows = (((res as any)?.data as any[]) ?? []) as DataRow[];
        const fetchedIds = Array.isArray((res as any)?.row_ids)
          ? ((res as any).row_ids as Array<number | null>)
          : [];
        const totalRows = typeof (res as any)?.total_rows === 'number' ? (res as any).total_rows : null;

        setPageCache((prev) => {
          const existing = prev[pageStart];
          if (existing && existing.length) return prev;
          return { ...prev, [pageStart]: fetchedRows };
        });

        setRowIdCache((prev) => {
          const existing = prev[pageStart];
          // If we previously cached an empty/short ids array, allow it to be replaced.
          if (existing && existing.length >= fetchedIds.length && existing.length > 0) return prev;
          return { ...prev, [pageStart]: fetchedIds };
        });
        if (typeof totalRows === 'number' && totalRows > 0) setFullTotalRows(totalRows);

        return { rows: fetchedRows, rowIds: fetchedIds, totalRows };
      })().finally(() => {
        delete inFlightPagesRef.current[pageStart];
      });

      inFlightPagesRef.current[pageStart] = request;
    }

    const fetched = await request;
    return {
      row: fetched.rows[within] ?? null,
      rowId: fetched.rowIds[within] ?? null
    };
  }, [showFullData, rows, pageCache, rowIdCache, selectedId]);

  // Compute column widths from header + small sample of loaded rows
  useEffect(() => {
    const sample: DataRow[] = [];
    if (showFullData) {
      const pageStarts = Object.keys(pageCache)
        .map((k) => Number(k))
        .filter((n) => Number.isFinite(n))
        .sort((a, b) => a - b);
      for (const ps of pageStarts) {
        const page = pageCache[ps] || [];
        for (const r of page) {
          sample.push(r);
          if (sample.length >= 50) break;
        }
        if (sample.length >= 50) break;
      }
    } else {
      for (const r of rows) {
        sample.push(r);
        if (sample.length >= 50) break;
      }
    }
    setColumnWidths(computeColumnWidths(columns, sample, { minPx: 120, maxPx: 320, maxSampleRows: 50 }));
  }, [columns, rows, pageCache, showFullData]);

  // Open paged dataset view (virtual scrolling + paging)
  const loadFullData = async () => {
    if (!selectedId) return;

    try {
      const result = await getFullData(selectedId, PAGE_SIZE, 0);

      setShowFullData(true);
      setFullTotalRows(result.total_rows || 0);
      setPageCache({ 0: (result.data as any[]) as DataRow[] });
      setRowIdCache({ 0: Array.isArray(result.row_ids) ? result.row_ids : [] });
      setPendingEdits({});
      setPagedHistory([{}]);
      setPagedHistoryIndex(0);
      setHasChanges(false);

      if (!Array.isArray(result.row_ids) || result.row_ids.length !== ((result.data as any[])?.length ?? 0)) {
        toast('Row IDs not available yet; editing may enable after the first page refresh');
      }
    } catch (e: any) {
      const msg = e?.response?.data?.detail || e?.message || 'Failed to open paged view';
      toast.error(String(msg));
    }
  };

  // (No close/minimize in Data Wrangler)

  // Save to history
  const saveToHistory = useCallback((newRows: DataRow[], action: string) => {
    const newHistory = history.slice(0, historyIndex + 1);
    newHistory.push({ rows: JSON.parse(JSON.stringify(newRows)), action });
    setHistory(newHistory);
    setHistoryIndex(newHistory.length - 1);
  }, [history, historyIndex]);

  // Save paged edits to history
  const savePagedToHistory = useCallback((newEdits: Record<string, DatasetCellPatch>, action: string) => {
    const newHistory = pagedHistory.slice(0, pagedHistoryIndex + 1);
    newHistory.push({ ...newEdits });
    setPagedHistory(newHistory);
    setPagedHistoryIndex(newHistory.length - 1);
  }, [pagedHistory, pagedHistoryIndex]);

  // Undo/Redo
  const handleUndo = () => {
    if (showFullData) {
      // Paged mode: undo using pendingEdits history
      if (pagedHistoryIndex > 0) {
        const prevState = pagedHistory[pagedHistoryIndex - 1];
        setPendingEdits({ ...prevState });
        setPagedHistoryIndex(pagedHistoryIndex - 1);
        setHasChanges(Object.keys(prevState).length > 0);
        // Refresh to show changes
        setPageCache({});
        setRowIdCache({});
        toast.success('Undid last action');
      } else {
        toast('Nothing to undo');
      }
      return;
    }

    // Non-paged mode: original undo logic
    if (historyIndex > 0) {
      const prevState = history[historyIndex - 1];
      setRows(JSON.parse(JSON.stringify(prevState.rows)));
      setHistoryIndex(historyIndex - 1);
      setHasChanges(true);
    }
  };

  const handleRedo = () => {
    if (showFullData) {
      // Paged mode: redo using pendingEdits history
      if (pagedHistoryIndex < pagedHistory.length - 1) {
        const nextState = pagedHistory[pagedHistoryIndex + 1];
        setPendingEdits({ ...nextState });
        setPagedHistoryIndex(pagedHistoryIndex + 1);
        setHasChanges(Object.keys(nextState).length > 0);
        // Refresh to show changes
        setPageCache({});
        setRowIdCache({});
        toast.success('Redid last action');
      } else {
        toast('Nothing to redo');
      }
      return;
    }

    // Non-paged mode: original redo logic
    if (historyIndex < history.length - 1) {
      const nextState = history[historyIndex + 1];
      setRows(JSON.parse(JSON.stringify(nextState.rows)));
      setHistoryIndex(historyIndex + 1);
      setHasChanges(true);
    }
  };

  const handleCellEdit = async (rowIndex: number, colName: string, value: any) => {
    if (showFullData) {
      const { row } = await ensureRowReady(rowIndex);
      if (!row) {
        toast.error('Failed to load row');
        return;
      }
      const v = (row as any)?.[colName];
      setEditingCell({ row: rowIndex, col: colName });
      setEditValue(String(v ?? ''));
      setFormulaBar(String(v ?? ''));
      return;
    }

    setEditingCell({ row: rowIndex, col: colName });
    setEditValue(String(value ?? ''));
    setFormulaBar(String(value ?? ''));
  };

  const handleCellSave = async () => {
    if (!editingCell) return;

    const { row, col } = editingCell;

    if (showFullData) {
      let { rowId } = await ensureRowReady(row);
      if (rowId == null && selectedId) {
        // Force a one-time refresh of the page to try to populate row_ids.
        const pageStart = Math.floor(row / PAGE_SIZE) * PAGE_SIZE;
        const within = row - pageStart;
        try {
          const res = await getFullData(selectedId, PAGE_SIZE, pageStart);
          const ids = Array.isArray(res.row_ids) ? res.row_ids : [];
          setRowIdCache((prev) => ({ ...prev, [pageStart]: ids }));
          rowId = (ids as Array<number | null>)[within] ?? null;
        } catch {
          // ignore; we'll surface the original error below
        }
      }

      if (rowId == null) {
        toast.error('Unable to save: row id not available (backend did not provide row_ids)');
        return;
      }

      const rowIdNum: number = rowId;

      // Update cache
      const pageStart = Math.floor(row / PAGE_SIZE) * PAGE_SIZE;
      const within = row - pageStart;
      setPageCache((prev) => {
        const page = prev[pageStart];
        if (!page || !page[within]) return prev;
        const next = { ...prev };
        const pageCopy = page.slice();
        pageCopy[within] = { ...pageCopy[within], [col]: editValue };
        next[pageStart] = pageCopy;
        return next;
      });

      // Track pending edits (sparse)
      const key = `${rowIdNum}:${col}`;
      const newEdits = {
        ...pendingEdits,
        [key]: { dataset_id: selectedId || '', row_id: rowIdNum, column: col, value: editValue }
      };
      setPendingEdits(newEdits);
      savePagedToHistory(newEdits, 'Cell edit');

      setEditingCell(null);
      setEditValue('');
      setFormulaBar('');
      setHasChanges(true);
      return;
    }

    const newRows = [...rows];
    newRows[row] = { ...newRows[row], [col]: editValue };
    setRows(newRows);
    saveToHistory(newRows, `Edit cell ${col} at row ${row + 1}`);
    setEditingCell(null);
    setEditValue('');
    setFormulaBar('');
    setHasChanges(true);
  };

  const handleCellCancel = () => {
    setEditingCell(null);
    setEditValue('');
    setFormulaBar('');
  };

  // Column name editing
  const handleColumnNameEdit = (oldName: string) => {
    setEditingColumnName({ oldName, newName: oldName });
  };

  const handleColumnNameSave = () => {
    if (!editingColumnName) return;

    const { oldName, newName } = editingColumnName;

    // Validation
    if (!newName.trim()) {
      toast.error('Column name cannot be empty');
      return;
    }

    if (newName === oldName) {
      setEditingColumnName(null);
      return;
    }

    if (columns.includes(newName)) {
      toast.error('Column name already exists');
      return;
    }

    // Rename column in columns array
    const newColumns = columns.map(col => col === oldName ? newName : col);
    setColumns(newColumns);

    // Rename column in all rows
    const newRows = rows.map(row => {
      const { [oldName]: value, ...rest } = row;
      return { ...rest, [newName]: value };
    });
    setRows(newRows);
    
    // Update original data
    if (originalData) {
      const originalColumns = originalData.columns.map(col => col === oldName ? newName : col);
      const originalRows = originalData.rows.map(row => {
        const { [oldName]: value, ...rest } = row;
        return { ...rest, [newName]: value };
      });
      setOriginalData({ rows: originalRows, columns: originalColumns });
    }

    saveToHistory(newRows, `Rename column "${oldName}" to "${newName}"`);
    setEditingColumnName(null);
    setHasChanges(true);
    toast.success('Column renamed successfully');
  };

  const handleColumnNameCancel = () => {
    setEditingColumnName(null);
  };

  // Cell selection
  const handleCellClick = (rowIndex: number, colName: string, event: React.MouseEvent) => {
    if (event.shiftKey && selectedCells) {
      const colIndex = columns.indexOf(colName);
      setSelectedCells({
        ...selectedCells,
        endRow: rowIndex,
        endCol: colIndex
      });
    } else {
      const colIndex = columns.indexOf(colName);
      setSelectedCells({
        startRow: rowIndex,
        startCol: colIndex,
        endRow: rowIndex,
        endCol: colIndex
      });
      // Double-click detection for edit mode
      if (event.detail === 2) {
        if (showFullData) {
          void handleCellEdit(rowIndex, colName, undefined);
        } else {
          void handleCellEdit(rowIndex, colName, rows[rowIndex]?.[colName]);
        }
      }
    }
  };

  const isCellSelected = (rowIndex: number, colName: string) => {
    if (!selectedCells) return false;
    const colIndex = columns.indexOf(colName);
    const minRow = Math.min(selectedCells.startRow, selectedCells.endRow);
    const maxRow = Math.max(selectedCells.startRow, selectedCells.endRow);
    const minCol = Math.min(selectedCells.startCol, selectedCells.endCol);
    const maxCol = Math.max(selectedCells.startCol, selectedCells.endCol);

    return rowIndex >= minRow && rowIndex <= maxRow && colIndex >= minCol && colIndex <= maxCol;
  };

  // Copy/Paste functionality
  const handleCopy = async () => {
    if (!selectedCells) return;

    const minRow = Math.min(selectedCells.startRow, selectedCells.endRow);
    const maxRow = Math.max(selectedCells.startRow, selectedCells.endRow);
    const minCol = Math.min(selectedCells.startCol, selectedCells.endCol);
    const maxCol = Math.max(selectedCells.startCol, selectedCells.endCol);

    const copiedData: any[][] = [];

    if (showFullData) {
      // Paged mode: ensure pages are loaded and copy from page cache
      const startPage = Math.floor(minRow / PAGE_SIZE) * PAGE_SIZE;
      const endPage = Math.floor(maxRow / PAGE_SIZE) * PAGE_SIZE;

      // Load all required pages
      for (let pageStart = startPage; pageStart <= endPage; pageStart += PAGE_SIZE) {
        if (!pageCache[pageStart]) {
          await loadMoreItems(pageStart, Math.min(pageStart + PAGE_SIZE - 1, maxRow));
        }
      }

      // Copy from page cache
      for (let r = minRow; r <= maxRow; r++) {
        const pageStart = Math.floor(r / PAGE_SIZE) * PAGE_SIZE;
        const page = pageCache[pageStart];
        if (!page) continue;

        const rowIndex = r - pageStart;
        const row = page[rowIndex];
        if (!row) continue;

        const rowData: any[] = [];
        for (let c = minCol; c <= maxCol; c++) {
          const colName = columns[c];
          rowData.push(row[colName]);
        }
        copiedData.push(rowData);
      }
    } else {
      // Non-paged mode: use rows array
      for (let r = minRow; r <= maxRow; r++) {
        const row: any[] = [];
        for (let c = minCol; c <= maxCol; c++) {
          row.push(rows[r][columns[c]]);
        }
        copiedData.push(row);
      }
    }

    setClipboard(copiedData);
    navigator.clipboard.writeText(copiedData.map(row => row.join('\t')).join('\n'));
    toast.success('Copied to clipboard');
  };

  const handlePaste = async () => {
    if (!selectedCells || clipboard.length === 0) return;

    const startRow = selectedCells.startRow;
    const startCol = selectedCells.startCol;

    if (showFullData) {
      toast('Note: Bulk paste operations cannot be undone in paged mode');

      // Paged mode: apply patches for each cell
      const patches: DatasetCellPatch[] = [];

      for (let rowOffset = 0; rowOffset < clipboard.length; rowOffset++) {
        const targetRow = startRow + rowOffset;
        const clipboardRow = clipboard[rowOffset];

        // Get row_id for this row
        const rowId = await getRowIdForIndex(targetRow);
        if (rowId === null) continue;

        for (let colOffset = 0; colOffset < clipboardRow.length; colOffset++) {
          const targetCol = startCol + colOffset;
          if (targetCol < columns.length) {
            const colName = columns[targetCol];
            const value = clipboardRow[colOffset];

            patches.push({
              dataset_id: selectedId!,
              row_id: rowId,
              column: colName,
              value: value
            });
          }
        }
      }

      if (patches.length > 0) {
        try {
          const result = await patchDatasetData(selectedId!, patches);
          if (result.status === 'success') {
            toast.success(`Pasted ${patches.length} cells`);
            // Refresh data to show changes
            await refresh();
            setPageCache({});
            setRowIdCache({});
            setHasChanges(true);
          } else {
            toast.error('Failed to paste data');
          }
        } catch (error) {
          toast.error('Failed to paste data');
        }
      }
    } else {
      // Non-paged mode: modify rows array directly
      const newRows = [...rows];

      clipboard.forEach((clipboardRow, rowOffset) => {
        const targetRow = startRow + rowOffset;
        if (targetRow >= newRows.length) return;

        clipboardRow.forEach((value, colOffset) => {
          const targetCol = startCol + colOffset;
          if (targetCol < columns.length) {
            newRows[targetRow] = { ...newRows[targetRow], [columns[targetCol]]: value };
          }
        });
      });

      setRows(newRows);
      saveToHistory(newRows, 'Paste data');
      setHasChanges(true);
      toast.success('Data pasted');
    }
  };

  // Cut functionality
  const handleCut = async () => {
    if (!selectedCells) return;

    const minRow = Math.min(selectedCells.startRow, selectedCells.endRow);
    const maxRow = Math.max(selectedCells.startRow, selectedCells.endRow);
    const minCol = Math.min(selectedCells.startCol, selectedCells.endCol);
    const maxCol = Math.max(selectedCells.startCol, selectedCells.endCol);

    const cutData: any[][] = [];

    if (showFullData) {
      toast('Note: Cut operations cannot be undone in paged mode');

      // Paged mode: copy data and then clear cells with patches
      const startPage = Math.floor(minRow / PAGE_SIZE) * PAGE_SIZE;
      const endPage = Math.floor(maxRow / PAGE_SIZE) * PAGE_SIZE;

      // Load all required pages
      for (let pageStart = startPage; pageStart <= endPage; pageStart += PAGE_SIZE) {
        if (!pageCache[pageStart]) {
          await loadMoreItems(pageStart, Math.min(pageStart + PAGE_SIZE - 1, maxRow));
        }
      }

      // Copy from page cache
      for (let r = minRow; r <= maxRow; r++) {
        const pageStart = Math.floor(r / PAGE_SIZE) * PAGE_SIZE;
        const page = pageCache[pageStart];
        if (!page) continue;

        const rowIndex = r - pageStart;
        const row = page[rowIndex];
        if (!row) continue;

        const rowData: any[] = [];
        for (let c = minCol; c <= maxCol; c++) {
          const colName = columns[c];
          rowData.push(row[colName]);
        }
        cutData.push(rowData);
      }

      // Clear cells with patches
      const patches: DatasetCellPatch[] = [];
      for (let r = minRow; r <= maxRow; r++) {
        const rowId = await getRowIdForIndex(r);
        if (rowId === null) continue;

        for (let c = minCol; c <= maxCol; c++) {
          const colName = columns[c];
          patches.push({
            dataset_id: selectedId!,
            row_id: rowId,
            column: colName,
            value: ''
          });
        }
      }

      setClipboard(cutData);
      navigator.clipboard.writeText(cutData.map(row => row.join('\t')).join('\n'));

      if (patches.length > 0) {
        try {
          const result = await patchDatasetData(selectedId!, patches);
          if (result.status === 'success') {
            toast.success(`Cut ${patches.length} cells to clipboard`);
            // Refresh data to show changes
            await refresh();
            setPageCache({});
            setRowIdCache({});
            setHasChanges(true);
          } else {
            toast.error('Failed to clear cells after cut');
          }
        } catch (error) {
          toast.error('Failed to clear cells after cut');
        }
      }
    } else {
      // Non-paged mode: copy and clear directly
      for (let r = minRow; r <= maxRow; r++) {
        const row: any[] = [];
        for (let c = minCol; c <= maxCol; c++) {
          row.push(rows[r][columns[c]]);
        }
        cutData.push(row);
      }

      setClipboard(cutData);
      navigator.clipboard.writeText(cutData.map(row => row.join('\t')).join('\n'));

      // Clear the selected cells
      const newRows = [...rows];
      for (let r = minRow; r <= maxRow; r++) {
        for (let c = minCol; c <= maxCol; c++) {
          newRows[r] = { ...newRows[r], [columns[c]]: '' };
        }
      }
      setRows(newRows);
      saveToHistory(newRows, 'Cut data');
      setHasChanges(true);
      toast.success('Cut to clipboard');
    }
  };

  // Clear selected cells
  const handleClear = async () => {
    if (!selectedCells) return;

    const minRow = Math.min(selectedCells.startRow, selectedCells.endRow);
    const maxRow = Math.max(selectedCells.startRow, selectedCells.endRow);
    const minCol = Math.min(selectedCells.startCol, selectedCells.endCol);
    const maxCol = Math.max(selectedCells.startCol, selectedCells.endCol);

    if (showFullData) {
      toast('Note: Clear operations cannot be undone in paged mode');

      // Paged mode: clear cells with patches
      const patches: DatasetCellPatch[] = [];

      for (let r = minRow; r <= maxRow; r++) {
        const rowId = await getRowIdForIndex(r);
        if (rowId === null) continue;

        for (let c = minCol; c <= maxCol; c++) {
          const colName = columns[c];
          patches.push({
            dataset_id: selectedId!,
            row_id: rowId,
            column: colName,
            value: ''
          });
        }
      }

      if (patches.length > 0) {
        try {
          const result = await patchDatasetData(selectedId!, patches);
          if (result.status === 'success') {
            toast.success(`Cleared ${patches.length} cells`);
            // Refresh data to show changes
            await refresh();
            setPageCache({});
            setRowIdCache({});
            setHasChanges(true);
          } else {
            toast.error('Failed to clear cells');
          }
        } catch (error) {
          toast.error('Failed to clear cells');
        }
      }
    } else {
      // Non-paged mode: clear directly
      const newRows = [...rows];
      for (let r = minRow; r <= maxRow; r++) {
        for (let c = minCol; c <= maxCol; c++) {
          newRows[r] = { ...newRows[r], [columns[c]]: '' };
        }
      }
      setRows(newRows);
      saveToHistory(newRows, 'Clear cells');
      setHasChanges(true);
      toast.success('Cells cleared');
    }
  };

  // Calculate average
  const calculateAverage = async () => {
    if (!selectedCells) return;

    const minRow = Math.min(selectedCells.startRow, selectedCells.endRow);
    const maxRow = Math.max(selectedCells.startRow, selectedCells.endRow);
    const minCol = Math.min(selectedCells.startCol, selectedCells.endCol);
    const maxCol = Math.max(selectedCells.startCol, selectedCells.endCol);

    let sum = 0;
    let count = 0;

    if (showFullData) {
      // Paged mode: ensure pages are loaded and calculate from page cache
      const startPage = Math.floor(minRow / PAGE_SIZE) * PAGE_SIZE;
      const endPage = Math.floor(maxRow / PAGE_SIZE) * PAGE_SIZE;

      // Load all required pages
      for (let pageStart = startPage; pageStart <= endPage; pageStart += PAGE_SIZE) {
        if (!pageCache[pageStart]) {
          await loadMoreItems(pageStart, Math.min(pageStart + PAGE_SIZE - 1, maxRow));
        }
      }

      // Calculate from page cache
      for (let r = minRow; r <= maxRow; r++) {
        const pageStart = Math.floor(r / PAGE_SIZE) * PAGE_SIZE;
        const page = pageCache[pageStart];
        if (!page) continue;

        const rowIndex = r - pageStart;
        const row = page[rowIndex];
        if (!row) continue;

        for (let c = minCol; c <= maxCol; c++) {
          const colName = columns[c];
          const value = row[colName];
          const num = parseFloat(value);
          if (!isNaN(num)) {
            sum += num;
            count++;
          }
        }
      }
    } else {
      // Non-paged mode: use rows array
      for (let r = minRow; r <= maxRow; r++) {
        for (let c = minCol; c <= maxCol; c++) {
          const value = rows[r][columns[c]];
          const num = parseFloat(value);
          if (!isNaN(num)) {
            sum += num;
            count++;
          }
        }
      }
    }

    if (count > 0) {
      toast.success(`Average: ${(sum/count).toFixed(2)} (${count} values)`);
    } else {
      toast.error('No numeric values found in selection');
    }
  };

  // Calculate sum
  const calculateSum = async () => {
    if (!selectedCells) return;

    const minRow = Math.min(selectedCells.startRow, selectedCells.endRow);
    const maxRow = Math.max(selectedCells.startRow, selectedCells.endRow);
    const minCol = Math.min(selectedCells.startCol, selectedCells.endCol);
    const maxCol = Math.max(selectedCells.startCol, selectedCells.endCol);

    let sum = 0;
    let count = 0;

    if (showFullData) {
      // Paged mode: ensure pages are loaded and calculate from page cache
      const startPage = Math.floor(minRow / PAGE_SIZE) * PAGE_SIZE;
      const endPage = Math.floor(maxRow / PAGE_SIZE) * PAGE_SIZE;

      // Load all required pages
      for (let pageStart = startPage; pageStart <= endPage; pageStart += PAGE_SIZE) {
        if (!pageCache[pageStart]) {
          await loadMoreItems(pageStart, Math.min(pageStart + PAGE_SIZE - 1, maxRow));
        }
      }

      // Calculate from page cache
      for (let r = minRow; r <= maxRow; r++) {
        const pageStart = Math.floor(r / PAGE_SIZE) * PAGE_SIZE;
        const page = pageCache[pageStart];
        if (!page) continue;

        const rowIndex = r - pageStart;
        const row = page[rowIndex];
        if (!row) continue;

        for (let c = minCol; c <= maxCol; c++) {
          const colName = columns[c];
          const value = row[colName];
          const num = parseFloat(value);
          if (!isNaN(num)) {
            sum += num;
            count++;
          }
        }
      }
    } else {
      // Non-paged mode: use rows array
      for (let r = minRow; r <= maxRow; r++) {
        for (let c = minCol; c <= maxCol; c++) {
          const value = rows[r][columns[c]];
          const num = parseFloat(value);
          if (!isNaN(num)) {
            sum += num;
            count++;
          }
        }
      }
    }

    if (count > 0) {
      toast.success(`Sum: ${sum.toLocaleString()}${count > 1 ? ` (${count} values)` : ''}`);
    } else {
      toast.error('No numeric values found in selection');
    }
  };

  // Count numeric values
  const calculateCount = async () => {
    if (!selectedCells) return;

    const minRow = Math.min(selectedCells.startRow, selectedCells.endRow);
    const maxRow = Math.max(selectedCells.startRow, selectedCells.endRow);
    const minCol = Math.min(selectedCells.startCol, selectedCells.endCol);
    const maxCol = Math.max(selectedCells.startCol, selectedCells.endCol);

    let count = 0;
    let total = 0;

    if (showFullData) {
      // Paged mode: ensure pages are loaded and calculate from page cache
      const startPage = Math.floor(minRow / PAGE_SIZE) * PAGE_SIZE;
      const endPage = Math.floor(maxRow / PAGE_SIZE) * PAGE_SIZE;

      // Load all required pages
      for (let pageStart = startPage; pageStart <= endPage; pageStart += PAGE_SIZE) {
        if (!pageCache[pageStart]) {
          await loadMoreItems(pageStart, Math.min(pageStart + PAGE_SIZE - 1, maxRow));
        }
      }

      // Calculate from page cache
      for (let r = minRow; r <= maxRow; r++) {
        const pageStart = Math.floor(r / PAGE_SIZE) * PAGE_SIZE;
        const page = pageCache[pageStart];
        if (!page) continue;

        const rowIndex = r - pageStart;
        const row = page[rowIndex];
        if (!row) continue;

        for (let c = minCol; c <= maxCol; c++) {
          const colName = columns[c];
          const value = row[colName];
          total++;
          if (value !== '' && value !== null && value !== undefined) {
            const num = parseFloat(value);
            if (!isNaN(num)) {
              count++;
            }
          }
        }
      }
    } else {
      // Non-paged mode: use rows array
      for (let r = minRow; r <= maxRow; r++) {
        for (let c = minCol; c <= maxCol; c++) {
          const value = rows[r][columns[c]];
          total++;
          if (value !== '' && value !== null && value !== undefined) {
            const num = parseFloat(value);
            if (!isNaN(num)) {
              count++;
            }
          }
        }
      }
    }

    toast.success(`Count: ${count} numbers (${total} total cells)`);
  };

  // Calculate min/max
  const calculateMinMax = async () => {
    if (!selectedCells) return;

    const minRow = Math.min(selectedCells.startRow, selectedCells.endRow);
    const maxRow = Math.max(selectedCells.startRow, selectedCells.endRow);
    const minCol = Math.min(selectedCells.startCol, selectedCells.endCol);
    const maxCol = Math.max(selectedCells.startCol, selectedCells.endCol);

    let min: number | null = null;
    let max: number | null = null;
    let count = 0;

    if (showFullData) {
      // Paged mode: ensure pages are loaded and calculate from page cache
      const startPage = Math.floor(minRow / PAGE_SIZE) * PAGE_SIZE;
      const endPage = Math.floor(maxRow / PAGE_SIZE) * PAGE_SIZE;

      // Load all required pages
      for (let pageStart = startPage; pageStart <= endPage; pageStart += PAGE_SIZE) {
        if (!pageCache[pageStart]) {
          await loadMoreItems(pageStart, Math.min(pageStart + PAGE_SIZE - 1, maxRow));
        }
      }

      // Calculate from page cache
      for (let r = minRow; r <= maxRow; r++) {
        const pageStart = Math.floor(r / PAGE_SIZE) * PAGE_SIZE;
        const page = pageCache[pageStart];
        if (!page) continue;

        const rowIndex = r - pageStart;
        const row = page[rowIndex];
        if (!row) continue;

        for (let c = minCol; c <= maxCol; c++) {
          const colName = columns[c];
          const value = row[colName];
          const num = parseFloat(value);
          if (!isNaN(num)) {
            if (min === null || num < min) min = num;
            if (max === null || num > max) max = num;
            count++;
          }
        }
      }
    } else {
      // Non-paged mode: use rows array
      for (let r = minRow; r <= maxRow; r++) {
        for (let c = minCol; c <= maxCol; c++) {
          const value = rows[r][columns[c]];
          const num = parseFloat(value);
          if (!isNaN(num)) {
            if (min === null || num < min) min = num;
            if (max === null || num > max) max = num;
            count++;
          }
        }
      }
    }

    if (count > 0) {
      toast.success(`Min: ${min?.toLocaleString()} | Max: ${max?.toLocaleString()}`);
    } else {
      toast.error('No numeric values found in selection');
    }
  };

  const handleAddRow = async () => {
    if (!selectedId) return;

    try {
      // Create empty row with null values for all columns
      const emptyRow: Record<string, any> = {};
      columns.forEach(col => {
        emptyRow[col] = null;
      });

      const result = await addDatasetRow(selectedId, emptyRow);
      
      if (result.status === 'success') {
        toast.success('Row added successfully');
        // Refresh the data to show the new row
        await refresh();
        // Clear page cache to force reload
        setPageCache({});
        setRowIdCache({});
      } else {
        throw new Error('Failed to add row');
      }
    } catch (error: any) {
      const msg = error?.response?.data?.detail || error?.message || 'Failed to add row';
      toast.error(String(msg));
    }
  };

  const handleDeleteRow = async (rowIndex: number) => {
    if (!selectedId) return;

    try {
      // Get the row_id for this row index
      const rowId = await getRowIdForIndex(rowIndex);
      if (rowId === null) {
        toast.error('Cannot delete row: row ID not available');
        return;
      }

      const result = await deleteDatasetRow(selectedId, rowId);
      
      if (result.status === 'success') {
        toast.success('Row deleted successfully');
        // Refresh the data to reflect the deletion
        await refresh();
        // Clear page cache to force reload
        setPageCache({});
        setRowIdCache({});
      } else {
        throw new Error('Failed to delete row');
      }
    } catch (error: any) {
      const msg = error?.response?.data?.detail || error?.message || 'Failed to delete row';
      toast.error(String(msg));
    }
  };

  const handleAddColumn = async () => {
    if (!selectedId || !newColumnName.trim()) return;

    try {
      const result = await addDatasetColumn(selectedId, newColumnName.trim(), newColumnType);
      
      if (result.status === 'success') {
        toast.success('Column added successfully');
        setIsAddingColumn(false);
        setNewColumnName('');
        setNewColumnType('VARCHAR');
        // Refresh the data to show the new column
        await refresh();
        // Clear page cache to force reload
        setPageCache({});
        setRowIdCache({});
      } else {
        throw new Error('Failed to add column');
      }
    } catch (error: any) {
      const msg = error?.response?.data?.detail || error?.message || 'Failed to add column';
      toast.error(String(msg));
    }
  };

  const handleDeleteColumn = async (columnName: string) => {
    if (!selectedId) return;

    try {
      const result = await deleteDatasetColumn(selectedId, columnName);
      
      if (result.status === 'success') {
        toast.success('Column deleted successfully');
        // Refresh the data to reflect the deletion
        await refresh();
        // Clear page cache to force reload
        setPageCache({});
        setRowIdCache({});
      } else {
        throw new Error('Failed to delete column');
      }
    } catch (error: any) {
      const msg = error?.response?.data?.detail || error?.message || 'Failed to delete column';
      toast.error(String(msg));
    }
  };

  const handleSaveChanges = async () => {
    if (!selectedId) return;

    try {
      // Show loading toast
      const loadingToast = toast.loading('Saving changes...');

      if (showFullData) {
        const patches = Object.values(pendingEdits || {});
        if (!patches.length) {
          toast.dismiss(loadingToast);
          toast('No changes to save');
          return;
        }

        const result = await patchDatasetData(selectedId, patches);
        toast.dismiss(loadingToast);

        if (result.status === 'success') {
          toast.success(`Saved edits for ${result.applied_rows} row(s)`);
          setPendingEdits({});
          setPagedHistory([{}]);
          setPagedHistoryIndex(0);
          setHasChanges(false);
          await refresh();
          return;
        }

        throw new Error('Failed to save changes');
      }

      // Non-paged mode: compute patches by diffing against originalData using stable preview row_ids.
      if (!originalData) {
        toast.dismiss(loadingToast);
        toast.error('Unable to save: no baseline snapshot');
        return;
      }

      const ids = rowIdCache[0] || [];
      if (!ids.length || ids.length < rows.length) {
        toast.dismiss(loadingToast);
        toast.error('Unable to save: row_ids not available for preview');
        return;
      }

      const patches: DatasetCellPatch[] = [];
      for (let i = 0; i < rows.length; i++) {
        const rid = ids[i];
        if (rid == null) continue;
        const before = originalData.rows[i] || ({} as any);
        const after = rows[i] || ({} as any);
        for (const c of columns) {
          const bv = (before as any)[c];
          const av = (after as any)[c];
          if (bv !== av) {
            patches.push({ dataset_id: selectedId, row_id: Number(rid), column: c, value: av });
          }
        }
      }

      if (!patches.length) {
        toast.dismiss(loadingToast);
        toast('No changes to save');
        return;
      }

      const result = await patchDatasetData(selectedId, patches);
      toast.dismiss(loadingToast);
      if (result.status === 'success') {
        toast.success(`Saved edits for ${result.applied_rows} row(s)`);
        setPendingEdits({});
        setHasChanges(false);
        setOriginalData({ rows: JSON.parse(JSON.stringify(rows)), columns: [...columns] });
        await refresh();
        return;
      }

      throw new Error('Failed to save changes');
    } catch (error: any) {
      console.error('Error saving changes:', error);
      toast.error(error.message || 'Failed to save changes');
    }
  };

  const handleRevertChanges = async () => {
    if (showFullData) {
      if (!selectedId) return;
      const toastId = toast.loading('Reverting unsaved edits...');
      try {
        const loaded = Object.keys(pageCache)
          .map((k) => Number(k))
          .filter((n) => Number.isFinite(n))
          .sort((a, b) => a - b);
        const toFetch = loaded.length ? loaded : [0];
        const results = await Promise.all(toFetch.map((offset) => getFullData(selectedId, PAGE_SIZE, offset)));

        const nextPages: Record<number, DataRow[]> = {};
        const nextIds: Record<number, Array<number | null>> = {};
        for (let i = 0; i < toFetch.length; i++) {
          nextPages[toFetch[i]] = (results[i].data as any[]) as DataRow[];
          if (Array.isArray(results[i].row_ids)) nextIds[toFetch[i]] = results[i].row_ids as Array<number | null>;
        }
        setPageCache(nextPages);
        setRowIdCache(nextIds);
        setPendingEdits({});
        setPagedHistory([{}]);
        setPagedHistoryIndex(0);
        setHasChanges(false);
        setEditingCell(null);
        setEditValue('');
        setFormulaBar('');
        toast.dismiss(toastId);
        toast.success('Reverted unsaved edits');
      } catch (e: any) {
        toast.dismiss(toastId);
        toast.error(e?.message || 'Failed to revert');
      }
      return;
    }

    if (originalData) {
      setRows(JSON.parse(JSON.stringify(originalData.rows)));
      setColumns([...originalData.columns]);
      setHasChanges(false);
      setHistory([{ rows: JSON.parse(JSON.stringify(originalData.rows)), action: 'Revert' }]);
      setHistoryIndex(0);
    }
  };

  // Keyboard shortcuts
  useEffect(() => {
    const handleKeyDown = async (e: KeyboardEvent) => {
      // If editing a cell
      if (editingCell) {
        if (e.key === 'Enter') {
          e.preventDefault();
          void handleCellSave();
          // Move to next row
          const nextRow = editingCell.row + 1;
          if (nextRow < effectiveRowCount) {
            setSelectedCells({
              startRow: nextRow,
              startCol: selectedCells?.startCol || 0,
              endRow: nextRow,
              endCol: selectedCells?.startCol || 0
            });
          }
        } else if (e.key === 'Escape') {
          e.preventDefault();
          handleCellCancel();
        } else if (e.key === 'Tab') {
          e.preventDefault();
          void handleCellSave();
          // Move to next column
          const nextCol = (selectedCells?.endCol || 0) + 1;
          if (nextCol < columns.length) {
            setSelectedCells({
              startRow: editingCell.row,
              startCol: nextCol,
              endRow: editingCell.row,
              endCol: nextCol
            });
          }
        }
        return;
      }

      // When not editing
      if (e.ctrlKey || e.metaKey) {
        switch (e.key) {
          case 'c':
            e.preventDefault();
            handleCopy();
            break;
          case 'x':
            e.preventDefault();
            handleCut();
            break;
          case 'v':
            e.preventDefault();
            handlePaste();
            break;
          case 'z':
            e.preventDefault();
            if (e.shiftKey) {
              handleRedo();
            } else {
              handleUndo();
            }
            break;
          case 'y':
            e.preventDefault();
            handleRedo();
            break;
        }
        return;
      }

      // Start editing on any printable character
      if (selectedCells && e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
        const { endRow, endCol } = selectedCells;
        const colName = columns[endCol];
        if (colName) {
          if (showFullData) {
            void (async () => {
              const { row } = await ensureRowReady(endRow);
              if (!row) return;
              setEditingCell({ row: endRow, col: colName });
              setEditValue(e.key);
              setFormulaBar(e.key);
            })();
          } else {
            void handleCellEdit(endRow, colName, e.key);
            setEditValue(e.key);
            setFormulaBar(e.key);
          }
          e.preventDefault();
          return;
        }
      }

      // Arrow key navigation with Shift for range selection
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key) && selectedCells) {
        e.preventDefault();
        let newRow = selectedCells.endRow;
        let newCol = selectedCells.endCol;

        switch (e.key) {
          case 'ArrowUp':
            newRow = Math.max(0, newRow - 1);
            break;
          case 'ArrowDown':
            newRow = Math.min(effectiveRowCount - 1, newRow + 1);
            break;
          case 'ArrowLeft':
            newCol = Math.max(0, newCol - 1);
            break;
          case 'ArrowRight':
            newCol = Math.min(columns.length - 1, newCol + 1);
            break;
        }

        if (e.shiftKey) {
          // Range selection with Shift+arrow
          setSelectedCells({
            startRow: selectedCells.startRow,
            startCol: selectedCells.startCol,
            endRow: newRow,
            endCol: newCol
          });
        } else {
          // Single cell selection
          setSelectedCells({
            startRow: newRow,
            startCol: newCol,
            endRow: newRow,
            endCol: newCol
          });
        }
      }

      if (e.key === 'Delete' && selectedCells) {
        const minRow = Math.min(selectedCells.startRow, selectedCells.endRow);
        const maxRow = Math.max(selectedCells.startRow, selectedCells.endRow);
        const minCol = Math.min(selectedCells.startCol, selectedCells.endCol);
        const maxCol = Math.max(selectedCells.startCol, selectedCells.endCol);

        if (showFullData) {
          toast('Note: Delete operations cannot be undone in paged mode');

          // Paged mode: clear cells with patches
          const patches: DatasetCellPatch[] = [];

          for (let r = minRow; r <= maxRow; r++) {
            const rowId = await getRowIdForIndex(r);
            if (rowId === null) continue;

            for (let c = minCol; c <= maxCol; c++) {
              const colName = columns[c];
              patches.push({
                dataset_id: selectedId!,
                row_id: rowId,
                column: colName,
                value: ''
              });
            }
          }

          if (patches.length > 0) {
            try {
              const result = await patchDatasetData(selectedId!, patches);
              if (result.status === 'success') {
                toast.success(`Cleared ${patches.length} cells`);
                // Refresh data to show changes
                await refresh();
                setPageCache({});
                setRowIdCache({});
                setHasChanges(true);
              } else {
                toast.error('Failed to clear cells');
              }
            } catch (error) {
              toast.error('Failed to clear cells');
            }
          }
        } else {
          // Non-paged mode: clear directly
          const newRows = [...rows];
          for (let r = minRow; r <= maxRow; r++) {
            for (let c = minCol; c <= maxCol; c++) {
              newRows[r] = { ...newRows[r], [columns[c]]: '' };
            }
          }
          setRows(newRows);
          saveToHistory(newRows, 'Clear cells');
          setHasChanges(true);
        }
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [editingCell, selectedCells, rows, columns, clipboard, historyIndex, history, showFullData, effectiveRowCount, ensureRowReady, getRowIdForIndex, patchDatasetData, refresh]);

  const selectedDataset = datasets.find(d => d.id === selectedId);

  // Create new dataset from scratch
  const handleCreateNewDataset = () => {
    if (!newDatasetName.trim()) {
      toast.error('Please enter a dataset name');
      return;
    }
    if (newDatasetCols < 1 || newDatasetRows < 1) {
      toast.error('Columns and rows must be at least 1');
      return;
    }

    try {
      // Generate column names
      const newCols: string[] = Array.from({ length: newDatasetCols }, (_, i) => `Column ${i + 1}`);
      
      // Generate empty rows
      const newRows: DataRow[] = Array.from({ length: newDatasetRows }, () => {
        const row: DataRow = {};
        newCols.forEach(col => {
          row[col] = '';
        });
        return row;
      });

      // Set the new data in the component state
      setColumns(newCols);
      setRows(newRows);
      setOriginalData({ rows: JSON.parse(JSON.stringify(newRows)), columns: [...newCols] });
      setHasChanges(false);
      setHistory([{ rows: JSON.parse(JSON.stringify(newRows)), action: 'Create new dataset' }]);
      setHistoryIndex(0);
      setIsCreatingNew(false);

      toast.success(`Created new dataset: "${newDatasetName}"`);
    } catch (error) {
      console.error('Error creating dataset:', error);
      toast.error('Failed to create dataset');
    }
  };

  if (!selectedDataset && !isCreatingNew) {
    return (
      <div className="flex items-center justify-center h-full bg-[#121212]">
        <div className="text-center max-w-md">
          <AlertTriangle className="w-12 h-12 mx-auto mb-4 text-yellow-500" />
          <h2 className="text-2xl font-semibold mb-2 text-white">No Dataset Selected</h2>
          <p className="text-gray-400 mb-6">Please select a dataset to edit data, or create a new one from scratch.</p>
          <button
            onClick={() => setIsCreatingNew(true)}
            className="flex items-center justify-center gap-2 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg font-medium transition-colors"
          >
            <Plus className="w-4 h-4" />
            Create New Dataset
          </button>
        </div>
      </div>
    );
  }

  // Show create new dataset modal
  if (isCreatingNew) {
    return (
      <div className="flex items-center justify-center h-full bg-[#121212]">
        <div className="bg-[#1E1E1E] border border-[#333] rounded-lg p-6 max-w-md w-full mx-4">
          <h2 className="text-xl font-bold text-white mb-4">Create New Dataset</h2>
          
          <div className="space-y-4">
            {/* Dataset Name */}
            <div>
              <label className="block text-xs font-semibold text-gray-300 mb-2">Dataset Name</label>
              <input
                type="text"
                value={newDatasetName}
                onChange={(e) => setNewDatasetName(e.target.value)}
                className="w-full px-3 py-2 bg-[#252525] border border-[#333] rounded text-white text-sm focus:outline-none focus:border-blue-500"
                placeholder="e.g., Sales Data"
              />
            </div>

            {/* Number of Columns */}
            <div>
              <label className="block text-xs font-semibold text-gray-300 mb-2">Number of Columns</label>
              <input
                type="number"
                value={newDatasetCols}
                onChange={(e) => setNewDatasetCols(Math.max(1, parseInt(e.target.value) || 1))}
                min="1"
                max="50"
                className="w-full px-3 py-2 bg-[#252525] border border-[#333] rounded text-white text-sm focus:outline-none focus:border-blue-500"
              />
              <p className="text-xs text-gray-500 mt-1">Column names will be auto-generated (Column 1, Column 2, etc.)</p>
            </div>

            {/* Number of Rows */}
            <div>
              <label className="block text-xs font-semibold text-gray-300 mb-2">Number of Rows</label>
              <input
                type="number"
                value={newDatasetRows}
                onChange={(e) => setNewDatasetRows(Math.max(1, parseInt(e.target.value) || 1))}
                min="1"
                max="1000"
                className="w-full px-3 py-2 bg-[#252525] border border-[#333] rounded text-white text-sm focus:outline-none focus:border-blue-500"
              />
            </div>
          </div>

          {/* Actions */}
          <div className="flex items-center gap-2 mt-6">
            <button
              onClick={handleCreateNewDataset}
              className="flex-1 flex items-center justify-center gap-2 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg font-medium transition-colors"
            >
              <Check className="w-4 h-4" />
              Create
            </button>
            <button
              onClick={() => setIsCreatingNew(false)}
              className="flex-1 flex items-center justify-center gap-2 px-4 py-2 bg-[#252525] hover:bg-[#2A2A2A] text-gray-300 rounded-lg font-medium transition-colors border border-[#333]"
            >
              <X className="w-4 h-4" />
              Cancel
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (isAddingColumn) {
    return (
      <div className="flex items-center justify-center h-full bg-[#121212]">
        <div className="bg-[#1E1E1E] border border-[#333] rounded-lg p-6 max-w-md w-full mx-4">
          <h2 className="text-xl font-bold text-white mb-4">Add New Column</h2>
          
          <div className="space-y-4">
            {/* Column Name */}
            <div>
              <label className="block text-xs font-semibold text-gray-300 mb-2">Column Name</label>
              <input
                type="text"
                value={newColumnName}
                onChange={(e) => setNewColumnName(e.target.value)}
                className="w-full px-3 py-2 bg-[#252525] border border-[#333] rounded text-white text-sm focus:outline-none focus:border-blue-500"
                placeholder="e.g., New Column"
              />
            </div>

            {/* Column Type */}
            <div>
              <label className="block text-xs font-semibold text-gray-300 mb-2">Column Type</label>
              <select
                value={newColumnType}
                onChange={(e) => setNewColumnType(e.target.value)}
                className="w-full px-3 py-2 bg-[#252525] border border-[#333] rounded text-white text-sm focus:outline-none focus:border-blue-500"
              >
                <option value="VARCHAR">Text (VARCHAR)</option>
                <option value="INTEGER">Integer</option>
                <option value="DOUBLE">Decimal (DOUBLE)</option>
                <option value="BOOLEAN">Boolean</option>
                <option value="DATE">Date</option>
              </select>
            </div>
          </div>

          {/* Actions */}
          <div className="flex items-center gap-2 mt-6">
            <button
              onClick={handleAddColumn}
              disabled={!newColumnName.trim()}
              className="flex-1 flex items-center justify-center gap-2 px-4 py-2 bg-blue-600 hover:bg-blue-700 disabled:bg-gray-600 disabled:cursor-not-allowed text-white rounded-lg font-medium transition-colors"
            >
              <Check className="w-4 h-4" />
              Add Column
            </button>
            <button
              onClick={() => {
                setIsAddingColumn(false);
                setNewColumnName('');
                setNewColumnType('VARCHAR');
              }}
              className="flex-1 flex items-center justify-center gap-2 px-4 py-2 bg-[#252525] hover:bg-[#2A2A2A] text-gray-300 rounded-lg font-medium transition-colors border border-[#333]"
            >
              <X className="w-4 h-4" />
              Cancel
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="h-full flex flex-col bg-[#121212]">
      {/* Compact Header */}
      <div className="px-2 py-1.5 border-b border-[#1E1E1E] flex items-center justify-between bg-[#121212] shrink-0">
        <div className="flex items-center gap-2">
          <Edit3 className="w-4 h-4 text-white" />
          <div>
            <h1 className="text-sm font-semibold text-white">Edit Data</h1>
            <p className="text-xs text-gray-400 truncate max-w-xs">
              {isCreatingNew ? newDatasetName : selectedDataset?.name || 'Unsaved Dataset'}
              {isCreatingNew && <span className="text-blue-400 ml-1">(New)</span>}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1">
          {isCreatingNew && (
            <button
              onClick={() => {
                setIsCreatingNew(false);
                setColumns([]);
                setRows([]);
                setNewDatasetName('New Dataset');
                setNewDatasetCols(3);
                setNewDatasetRows(5);
              }}
              className="flex items-center gap-1 px-2 py-1 text-xs text-gray-400 hover:text-white border border-[#333] hover:border-[#444] rounded transition-colors"
              title="Back to dataset selection"
            >
              <X className="w-3 h-3" />
              Back
            </button>
          )}
          <button
            onClick={handleUndo}
            disabled={showFullData ? pagedHistoryIndex <= 0 : historyIndex <= 0}
            className="p-1 text-gray-400 hover:text-white disabled:opacity-50 disabled:cursor-not-allowed"
            title="Undo (Ctrl+Z)"
          >
            <Undo className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={handleRedo}
            disabled={showFullData ? pagedHistoryIndex >= pagedHistory.length - 1 : historyIndex >= history.length - 1}
            className="p-1 text-gray-400 hover:text-white disabled:opacity-50 disabled:cursor-not-allowed"
            title="Redo (Ctrl+Y)"
          >
            <Redo className="w-3.5 h-3.5" />
          </button>

          {hasChanges && (
            <button
              onClick={handleRevertChanges}
              className="flex items-center gap-1 px-2 py-1 text-xs text-gray-400 hover:text-white border border-[#333] hover:border-[#444] rounded transition-colors"
            >
              <RotateCcw className="w-3 h-3" />
              Revert
            </button>
          )}

          <button
            onClick={handleSaveChanges}
            disabled={!hasChanges}
            className={`flex items-center gap-1 px-2 py-1 rounded text-xs font-medium transition-colors ${
              hasChanges
                ? 'bg-blue-600 text-white hover:bg-blue-700'
                : 'bg-[#1E1E1E] text-gray-500 cursor-not-allowed border border-[#333]'
            }`}
          >
            <Save className="w-3 h-3" />
            Save
          </button>
        </div>
      </div>

      {/* Compact Formula Bar */}
      <div className="px-2 py-1 border-b border-[#1E1E1E] bg-[#121212] shrink-0">
        <div className="flex items-center gap-2">
          <span className={`text-[10px] font-mono w-12 transition-colors ${
            editingCell ? 'text-blue-400' : 'text-gray-500'
          }`}>fx</span>
          <input
            type="text"
            value={formulaBar}
            onChange={(e) => {
              setFormulaBar(e.target.value);
              if (editingCell) {
                setEditValue(e.target.value);
              }
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && editingCell) {
                e.preventDefault();
                void handleCellSave();
              }
            }}
            onFocus={() => {
              if (editingCell) {
                // Focus on formula bar while editing
              }
            }}
            placeholder={editingCell ? 'Editing...' : 'Click a cell to edit or type formula'}
            className={`flex-1 px-2 py-0.5 bg-[#1E1E1E] border rounded text-xs text-white placeholder-gray-500 focus:outline-none transition-colors ${
              editingCell ? 'border-blue-500 focus:border-blue-400' : 'border-[#333] focus:border-blue-500/50'
            }`}
            spellCheck="false"
          />
        </div>
      </div>

      {/* Compact Toolbar */}
      <div className="px-2 py-1 border-b border-[#1E1E1E] bg-[#121212] shrink-0">
        <div className="flex items-center gap-1 flex-wrap">
          <button
            onClick={() => setIsCreatingNew(true)}
            className="flex items-center gap-1 px-2 py-1 bg-purple-600 text-white rounded text-xs font-medium hover:bg-purple-700 transition-colors"
            title="Create a new dataset from scratch"
          >
            <Plus className="w-3 h-3" />
            Create
          </button>

          <div className="h-4 w-px bg-[#333]" />

          <button
            onClick={handleAddRow}
            className="flex items-center gap-1 px-2 py-1 bg-green-600 text-white rounded text-xs font-medium hover:bg-green-700 transition-colors"
          >
            <Plus className="w-3 h-3" />
            Add Row
          </button>

          <button
            onClick={() => setIsAddingColumn(true)}
            className="flex items-center gap-1 px-2 py-1 bg-blue-600 text-white rounded text-xs font-medium hover:bg-blue-700 transition-colors"
          >
            <Plus className="w-3 h-3" />
            Add Column
          </button>

          <button
            onClick={handleCopy}
            disabled={!selectedCells}
            className="flex items-center gap-1 px-2 py-1 text-gray-400 hover:text-white border border-[#333] hover:border-[#444] rounded text-xs font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
            title="Copy (Ctrl+C)"
          >
            <Copy className="w-3 h-3" />
          </button>

          <button
            onClick={handleCut}
            disabled={!selectedCells}
            className="flex items-center gap-1 px-2 py-1 text-gray-400 hover:text-white border border-[#333] hover:border-[#444] rounded text-xs font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
            title="Cut (Ctrl+X)"
          >
            <Scissors className="w-3 h-3" />
          </button>

          <button
            onClick={handlePaste}
            disabled={clipboard.length === 0}
            className="flex items-center gap-1 px-2 py-1 text-gray-400 hover:text-white border border-[#333] hover:border-[#444] rounded text-xs font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
            title="Paste (Ctrl+V)"
          >
            <Clipboard className="w-3 h-3" />
          </button>

          <button
            onClick={handleClear}
            disabled={!selectedCells}
            className="flex items-center gap-1 px-2 py-1 text-gray-400 hover:text-white border border-[#333] hover:border-[#444] rounded text-xs font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
            title="Clear selected cells"
          >
            <X className="w-3 h-3" />
          </button>

          <div className="h-4 w-px bg-[#333]" />

          <button
            onClick={calculateSum}
            disabled={!selectedCells}
            className="flex items-center gap-1 px-2 py-1 text-gray-400 hover:text-white border border-[#333] hover:border-[#444] rounded text-xs font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
            title="Sum of selected cells"
          >
            <Calculator className="w-3 h-3" />
            Σ
          </button>

          <button
            onClick={calculateAverage}
            disabled={!selectedCells}
            className="flex items-center gap-1 px-2 py-1 text-gray-400 hover:text-white border border-[#333] hover:border-[#444] rounded text-xs font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
            title="Average of selected cells"
          >
            <BarChart3 className="w-3 h-3" />
            Avg
          </button>

          <button
            onClick={calculateCount}
            disabled={!selectedCells}
            className="flex items-center gap-1 px-2 py-1 text-gray-400 hover:text-white border border-[#333] hover:border-[#444] rounded text-xs font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
            title="Count numeric values"
          >
            <Hash className="w-3 h-3" />
            Count
          </button>

          <button
            onClick={calculateMinMax}
            disabled={!selectedCells}
            className="flex items-center gap-1 px-2 py-1 text-gray-400 hover:text-white border border-[#333] hover:border-[#444] rounded text-xs font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
            title="Min/Max of selected cells"
          >
            <TrendingUp className="w-3 h-3" />
            MinMax
          </button>

          <div className="flex-1 min-w-0" />
          <span className="text-xs text-gray-400 whitespace-nowrap">
            {effectiveRowCount}×{columns.length}
            {selectedCells && (
              <span className="text-blue-400 ml-1">
                • {Math.abs(selectedCells.endRow - selectedCells.startRow) + 1}×{Math.abs(selectedCells.endCol - selectedCells.startCol) + 1} sel
              </span>
            )}
            {hasChanges && <span className="text-orange-400 ml-1">• ✎</span>}
          </span>
        </div>
      </div>

      {/* Data Table */}
      <div className="flex-1 overflow-hidden bg-[#080808]">
        <div className="h-full overflow-x-auto overflow-y-hidden custom-scrollbar">
          <div className="w-max min-w-full h-full flex flex-col select-none">
            {/* Header */}
            <div className="flex bg-[#0A0A0A] border-b border-white/10">
              <div className="w-8 flex-shrink-0">
                <div className="h-6 flex items-center justify-center text-[9px] text-white/30 font-mono border-r border-white/5">
                  #
                </div>
              </div>
              {columns.map((col) => (
                <div
                  key={col}
                  /* eslint-disable-next-line react/forbid-dom-props */
                  style={{ width: (columnWidths?.[col] ?? DEFAULT_COL_WIDTH_PX), minWidth: (columnWidths?.[col] ?? DEFAULT_COL_WIDTH_PX) }}
                  className="flex-shrink-0 h-6 px-1 flex items-center justify-between border-r border-white/5 gap-1 hover:bg-[#0F0F0F] transition-colors group"
                >
                  {editingColumnName?.oldName === col ? (
                    <input
                      type="text"
                      value={editingColumnName.newName}
                      onChange={(e) => setEditingColumnName({ ...editingColumnName, newName: e.target.value })}
                      onBlur={handleColumnNameSave}
                      className="w-full px-1 py-0.5 bg-[#1E1E1E] border border-blue-500 text-[10px] text-white focus:outline-none h-4"
                      autoFocus
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleColumnNameSave();
                        }
                        if (e.key === 'Escape') {
                          e.preventDefault();
                          handleColumnNameCancel();
                        }
                      }}
                      title="Rename column"
                      placeholder="Column name"
                    />
                  ) : (
                    <>
                      <span
                        className="text-[10px] font-medium text-white/60 truncate flex-1 cursor-pointer hover:text-white/80 transition-colors"
                        onClick={() => handleColumnNameEdit(col)}
                        title="Click to rename column"
                      >
                        {col}
                      </span>
                      <button
                        onClick={() => handleDeleteColumn(col)}
                        className="p-0.5 rounded text-red-400 hover:text-red-300 hover:bg-red-500/10 transition-colors opacity-0 group-hover:opacity-100"
                        title="Delete column"
                        type="button"
                      >
                        <X className="w-2.5 h-2.5" />
                      </button>
                    </>
                  )}
                </div>
              ))}
              <div className="w-16 flex-shrink-0">
                <div className="h-6 flex items-center justify-center text-[9px] text-white/30 font-mono border-r border-white/5">
                  Act
                </div>
              </div>
            </div>

            {/* Body (virtualized) */}
            <div className="flex-1 min-h-0">
              {(() => {
                const RWList: any = (ReactWindow as any).List;

                const RowComponent = ({ index, style, ariaAttributes }: any) => {
                  const row = showFullData ? (getRow(index) as DataRow | null) : (rows[index] || ({} as DataRow));
                  const isLoaded = !showFullData || row != null;
                  return (
                    <div
                      {...(ariaAttributes || {})}
                      /* eslint-disable-next-line react/forbid-dom-props */
                      style={style}
                      className="flex font-mono text-xs border-b border-white/5 hover:bg-white/[0.02] transition-colors group"
                    >
                      <div className="w-8 flex-shrink-0 bg-[#0A0A0A] text-white/30 text-center border-r border-white/5 px-1 flex items-center justify-center h-6">
                        {index + 1}
                      </div>

                      {columns.map((col) => {
                        const isSelected = isCellSelected(index, col);
                        const isEditing = editingCell?.row === index && editingCell?.col === col;
                        const w = columnWidths?.[col] ?? DEFAULT_COL_WIDTH_PX;

                        return (
                          <div
                            key={`${index}-${col}`}
                            /* eslint-disable-next-line react/forbid-dom-props */
                            style={{ width: w, minWidth: w }}
                            className={`flex-shrink-0 h-6 border-r border-white/5 cursor-text transition-all duration-75 flex items-center ${
                              isSelected
                                ? `bg-blue-500/20 border-blue-500 ${isEditing ? 'ring-1 ring-blue-400/50' : ''}`
                                : 'hover:bg-white/[0.02]'
                            }`}
                            onClick={(e) => handleCellClick(index, col, e)}
                            onContextMenu={(e) => {
                              e.preventDefault();
                              setShowContextMenu({ x: e.clientX, y: e.clientY, row: index, col });
                            }}
                            title={isLoaded ? String((row as any)?.[col] ?? '') : ''}
                          >
                            {editingCell?.row === index && editingCell?.col === col ? (
                              <input
                                type="text"
                                value={editValue}
                                onChange={(e) => {
                                  setEditValue(e.target.value);
                                  setFormulaBar(e.target.value);
                                }}
                                onBlur={() => void handleCellSave()}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    e.preventDefault();
                                    void handleCellSave();
                                    const nextRow = index + 1;
                                    if (nextRow < effectiveRowCount) {
                                      setSelectedCells({
                                        startRow: nextRow,
                                        startCol: columns.indexOf(col),
                                        endRow: nextRow,
                                        endCol: columns.indexOf(col)
                                      });
                                    }
                                  } else if (e.key === 'Escape') {
                                    e.preventDefault();
                                    handleCellCancel();
                                  } else if (e.key === 'Tab') {
                                    e.preventDefault();
                                    void handleCellSave();
                                    const nextCol = columns.indexOf(col) + 1;
                                    if (nextCol < columns.length) {
                                      setSelectedCells({
                                        startRow: index,
                                        startCol: nextCol,
                                        endRow: index,
                                        endCol: nextCol
                                      });
                                    }
                                  }
                                }}
                                placeholder="Enter value"
                                className="w-full px-1 py-0.5 bg-[#1E1E1E] border border-blue-500 text-xs text-white placeholder-gray-400 focus:outline-none h-5 font-normal"
                                autoFocus
                                spellCheck="false"
                              />
                            ) : (
                              <span className="text-white/70 truncate block leading-5 px-1 w-full">
                                {isLoaded ? String((row as any)?.[col] ?? '') : ''}
                              </span>
                            )}
                          </div>
                        );
                      })}

                      <div className="w-16 flex-shrink-0 border-r border-white/5 text-center h-6 flex items-center justify-center">
                        <button
                          onClick={() => handleDeleteRow(index)}
                          className="p-0.5 rounded transition-colors text-red-400 hover:text-red-300 hover:bg-red-500/10"
                          title="Delete row"
                          type="button"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                  );
                };

                return (
                  <RWList
                    className="custom-scrollbar"
                    rowCount={effectiveRowCount}
                    rowHeight={ROW_HEIGHT_PX}
                    rowComponent={RowComponent as any}
                    // react-window v2 internally calls Object.values(rowProps); must never be null/undefined
                    rowProps={{} as any}
                    style={{ height: '100%' }}
                    onRowsRendered={(_: any, overscan: any) => {
                      void loadMoreItems(overscan?.startIndex ?? 0, overscan?.stopIndex ?? -1);
                    }}
                  />
                );
              })()}
            </div>
          </div>
        </div>
      </div>

      {/* Context Menu */}
      {showContextMenu && (
        <div
          className="fixed z-50 bg-[#1E1E1E] border border-[#333] rounded shadow-lg py-1"
          style={{ left: showContextMenu.x, top: showContextMenu.y }}
          onClick={() => setShowContextMenu(null)}
        >
          <button
            onClick={() => {
              const r = showFullData ? (getRow(showContextMenu.row) as any) : (rows[showContextMenu.row] as any);
              void handleCellEdit(showContextMenu.row, showContextMenu.col, r?.[showContextMenu.col]);
              setShowContextMenu(null);
            }}
            className="w-full px-3 py-2 text-left text-sm text-white hover:bg-[#2A2A2A] flex items-center gap-2"
          >
            <Edit3 className="w-4 h-4" />
            Edit Cell
          </button>
          <button
            onClick={() => {
              if (showFullData) return;
              handleCopy();
              setShowContextMenu(null);
            }}
            disabled={showFullData}
            className={`w-full px-3 py-2 text-left text-sm flex items-center gap-2 ${
              showFullData ? 'text-white/30 cursor-not-allowed' : 'text-white hover:bg-[#2A2A2A]'
            }`}
          >
            <Copy className="w-4 h-4" />
            Copy
          </button>
          <button
            onClick={() => {
              if (showFullData) return;
              handleCut();
              setShowContextMenu(null);
            }}
            disabled={showFullData}
            className={`w-full px-3 py-2 text-left text-sm flex items-center gap-2 ${
              showFullData ? 'text-white/30 cursor-not-allowed' : 'text-white hover:bg-[#2A2A2A]'
            }`}
          >
            <Scissors className="w-4 h-4" />
            Cut
          </button>
          <button
            onClick={() => {
              if (showFullData) return;
              handlePaste();
              setShowContextMenu(null);
            }}
            disabled={showFullData}
            className={`w-full px-3 py-2 text-left text-sm flex items-center gap-2 ${
              showFullData ? 'text-white/30 cursor-not-allowed' : 'text-white hover:bg-[#2A2A2A]'
            }`}
          >
            <Clipboard className="w-4 h-4" />
            Paste
          </button>
          <button
            onClick={() => {
              if (showFullData) return;
              handleClear();
              setShowContextMenu(null);
            }}
            disabled={showFullData}
            className={`w-full px-3 py-2 text-left text-sm flex items-center gap-2 ${
              showFullData ? 'text-white/30 cursor-not-allowed' : 'text-white hover:bg-[#2A2A2A]'
            }`}
          >
            <X className="w-4 h-4" />
            Clear
          </button>
          <div className="border-t border-[#333] my-1" />
          <button
            onClick={() => {
              if (showFullData) return;
              calculateSum();
              setShowContextMenu(null);
            }}
            disabled={showFullData}
            className={`w-full px-3 py-2 text-left text-sm flex items-center gap-2 ${
              showFullData ? 'text-white/30 cursor-not-allowed' : 'text-white hover:bg-[#2A2A2A]'
            }`}
          >
            <Calculator className="w-4 h-4" />
            Sum (Σ)
          </button>
          <button
            onClick={() => {
              if (showFullData) return;
              calculateAverage();
              setShowContextMenu(null);
            }}
            disabled={showFullData}
            className={`w-full px-3 py-2 text-left text-sm flex items-center gap-2 ${
              showFullData ? 'text-white/30 cursor-not-allowed' : 'text-white hover:bg-[#2A2A2A]'
            }`}
          >
            <BarChart3 className="w-4 h-4" />
            Average
          </button>
          <button
            onClick={() => {
              if (showFullData) return;
              calculateCount();
              setShowContextMenu(null);
            }}
            disabled={showFullData}
            className={`w-full px-3 py-2 text-left text-sm flex items-center gap-2 ${
              showFullData ? 'text-white/30 cursor-not-allowed' : 'text-white hover:bg-[#2A2A2A]'
            }`}
          >
            <Hash className="w-4 h-4" />
            Count
          </button>
          <button
            onClick={() => {
              if (showFullData) return;
              calculateMinMax();
              setShowContextMenu(null);
            }}
            disabled={showFullData}
            className={`w-full px-3 py-2 text-left text-sm flex items-center gap-2 ${
              showFullData ? 'text-white/30 cursor-not-allowed' : 'text-white hover:bg-[#2A2A2A]'
            }`}
          >
            <TrendingUp className="w-4 h-4" />
            Min/Max
          </button>
        </div>
      )}

      {/* Click outside to close context menu */}
      {showContextMenu && (
        <div
          className="fixed inset-0 z-40"
          onClick={() => setShowContextMenu(null)}
        />
      )}

      {(!showFullData ? rows.length === 0 : fullTotalRows === 0) && (
        <div className="flex-1 flex items-center justify-center text-white/40 bg-[#080808]">
          <div className="text-center">
            <AlertTriangle className="w-12 h-12 mx-auto mb-4 text-gray-600" />
            <p>No data available to edit</p>
          </div>
        </div>
      )}
    </div>
  );
};