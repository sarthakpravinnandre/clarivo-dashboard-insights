import React, { useEffect, useMemo, useRef, useState, useCallback } from 'react';
import { useDatasets } from '../state/DatasetsContext';
import { AIInsightsEngine, DataInsight, VisualizationRecommendation } from '../shared/utils/aiInsightsEngine';
import { API_BASE, getPreview, PreviewResponse } from '../services/api';
import { 
    Sparkles, 
    Play, 
    FileText, 
    BarChart2, 
    Database, 
    CheckCircle2, 
    Loader2, 
    AlertCircle,
    Download,
    Share2,
    RefreshCw,
    Cpu,
    Layers,
    Zap,
    GitMerge,
    Info,
    Lightbulb,
    LineChart,
    PieChart,
    ExternalLink,
    Bot,
    AlignLeft
} from 'lucide-react';
import toast from 'react-hot-toast';
import jsPDF from 'jspdf';
import html2canvas from 'html2canvas';
import { AreaChart } from '../shared/charts/AreaChart';
import { HistogramChart } from '../shared/charts/HistogramChart';
import { ScatterChart } from '../shared/charts/ScatterChart';
import { BarChart } from '../shared/charts/BarChart';

interface ProcessingStep {
  id: string;
  name: string;
  status: 'pending' | 'running' | 'completed' | 'error';
  description: string;
  progress?: number;
  details?: string;
}

interface Correlation {
  col1: string;
  col2: string;
  correlation: number;
}

interface Insight extends DataInsight {}

interface Visualization extends VisualizationRecommendation {
  y_column: string;
  data?: any[];
}

interface Analysis {
  executive_summary?: string;
  basic_stats?: {
    total_rows?: number;
    total_columns?: number;
    numerical_columns?: number;
    binary_numeric_columns?: number;
    continuous_numeric_columns?: number;
    categorical_columns?: number;
    memory_usage_mb?: number;
    completeness?: number;
    uniqueness?: number;
    consistency?: number;
    statistical_summary?: string;
    numerical_summary?: Record<string, any>;
    categorical_summary?: Record<string, any>;
  };
  correlations?: {
    strong_correlations?: Correlation[];
    computed_on?: string;
  };
  data_quality?: {
    completeness?: number;
    uniqueness?: number;
    row_uniqueness?: number;
    avg_column_uniqueness?: number;
    missing_values?: number;
    duplicate_rows?: number;
    consistency?: number;
  };
}

interface AIResult {
  dataset_id: string;
  processing_steps: ProcessingStep[];
  analysis: Analysis;
  visualizations: Visualization[];
  insights: Insight[];
  export_data: any;
}

type RunEvent = { t: number; msg: string };

const stripMarkdownBoldMarkers = (text: string): string => {
  // Keep content but remove ** markers for plain-text contexts (PDF/share).
  return (text || '').replace(/\*\*/g, '');
};

const renderInlineBold = (text: string, keyPrefix: string): React.ReactNode[] => {
  const raw = (text ?? '').toString();
  if (!raw.includes('**')) return [raw];

  const parts = raw.split('**');
  const nodes: React.ReactNode[] = [];
  for (let i = 0; i < parts.length; i += 1) {
    const part = parts[i];
    if (!part) continue;
    if (i % 2 === 1) {
      nodes.push(
        <strong key={`${keyPrefix}-b-${i}`} className="text-white font-medium">
          {part}
        </strong>
      );
    } else {
      nodes.push(<React.Fragment key={`${keyPrefix}-t-${i}`}>{part}</React.Fragment>);
    }
  }
  return nodes.length ? nodes : [raw.replace(/\*\*/g, '')];
};

const renderExecutiveSummaryReport = (summary: string): React.ReactNode => {
  const text = (summary ?? '').toString().replace(/\r\n/g, '\n');
  const lines = text.split('\n');

  const blocks: React.ReactNode[] = [];
  let list: string[] = [];
  let keyCounter = 0;

  const flushList = () => {
    if (!list.length) return;
    const key = `list-${keyCounter++}`;
    blocks.push(
      <ul key={key} className="list-disc pl-5 space-y-1">
        {list.map((item, idx) => (
          <li key={`${key}-i-${idx}`} className="text-[#cccccc]">
            {renderInlineBold(item, `${key}-li-${idx}`)}
          </li>
        ))}
      </ul>
    );
    list = [];
  };

  for (let i = 0; i < lines.length; i += 1) {
    const raw = (lines[i] ?? '').toString();
    const trimmed = raw.trim();

    if (!trimmed) {
      flushList();
      continue;
    }

    const bulletMatch = trimmed.match(/^[-*•]\s+(.*)$/);
    if (bulletMatch) {
      list.push(bulletMatch[1].trim());
      continue;
    }

    flushList();

    const detect = trimmed.replace(/\*\*/g, '').trim();
    const isSectionHeading = /^[A-L]\.[\s\S]+/.test(detect);
    const isMainHeading = /^dataset executive summary\b/i.test(detect) || /^executive summary\b/i.test(detect);

    if (isMainHeading) {
      const key = `h2-${keyCounter++}`;
      blocks.push(
        <div key={key} className="text-white font-medium text-base">
          {renderInlineBold(trimmed, key)}
        </div>
      );
      continue;
    }

    if (isSectionHeading) {
      const key = `h4-${keyCounter++}`;
      blocks.push(
        <div key={key} className="text-white font-medium text-sm mt-2">
          {renderInlineBold(trimmed, key)}
        </div>
      );
      continue;
    }

    const key = `p-${keyCounter++}`;
    blocks.push(
      <p key={key} className="text-[#cccccc]">
        {renderInlineBold(trimmed, key)}
      </p>
    );
  }

  flushList();
  return <div className="space-y-3">{blocks}</div>;
};

const DEFAULT_STEPS: ProcessingStep[] = [
  {
    id: 'clean',
    name: 'Data Cleaning',
    status: 'pending',
    description: 'Automatically cleaning and preprocessing your data'
  },
  {
    id: 'analyze',
    name: 'Data Analysis',
    status: 'pending',
    description: 'Performing statistical analysis and pattern detection'
  },
  {
    id: 'visualize',
    name: 'Visualization Generation',
    status: 'pending',
    description: 'Creating intelligent visualizations'
  },
  {
    id: 'insights',
    name: 'Insight Generation',
    status: 'pending',
    description: 'Generating human-readable insights and recommendations'
  },
  {
    id: 'export',
    name: 'Export Preparation',
    status: 'pending',
    description: 'Preparing comprehensive reports and export options'
  }
];

export const AIAutoProcessor: React.FC = () => {
  const { datasets, selectedId, preview } = useDatasets();
  const [isProcessing, setIsProcessing] = useState(false);
  const [results, setResults] = useState<AIResult | null>(null);
  const [processingTimeSec, setProcessingTimeSec] = useState<number | null>(null);

  const [top5, setTop5] = useState<PreviewResponse | null>(null);
  const [bottom5, setBottom5] = useState<PreviewResponse | null>(null);

  const [stageText, setStageText] = useState<string>('');
  const [elapsedSec, setElapsedSec] = useState(0);
  const [receivedBytes, setReceivedBytes] = useState<number | null>(null);
  const [events, setEvents] = useState<RunEvent[]>([]);

  const startedAtRef = useRef<number>(0);
  const pdfAreaChartRef = useRef<HTMLDivElement | null>(null);
  const pdfHistogramRef = useRef<HTMLDivElement | null>(null);
  const pdfScatterRef = useRef<HTMLDivElement | null>(null);

  const pushEvent = useCallback((msg: string) => {
    const entry: RunEvent = { t: Date.now(), msg };
    setEvents(prev => {
      const next = [...prev, entry];
      return next.length > 4 ? next.slice(next.length - 4) : next;
    });
  }, []);

  useEffect(() => {
    if (!isProcessing) return;
    const id = window.setInterval(() => {
      const started = startedAtRef.current;
      if (!started) return;
      const sec = Math.max(0, Math.floor((Date.now() - started) / 1000));
      setElapsedSec(sec);
    }, 1000);
    return () => window.clearInterval(id);
  }, [isProcessing]);

  const fetchAllRows = useCallback(async (datasetId: string, expectedRows: number | null): Promise<any[]> => {
    const all: any[] = [];
    const pageSize = 10000;
    let offset = 0;
    let totalRows: number | null = expectedRows;

    // Safety cap for client-side processing
    const hardCap = 50000;

    while (all.length < (totalRows ?? Number.POSITIVE_INFINITY)) {
      if (all.length >= hardCap) break;
      const url = `${API_BASE}/datasets/${datasetId}/full-data?limit=${pageSize}&offset=${offset}`;
      const resp = await fetch(url);
      if (!resp.ok) break;
      const page = await resp.json();
      const rows: any[] = Array.isArray(page?.data) ? page.data : [];
      if (typeof page?.total_rows === 'number') totalRows = page.total_rows;
      if (rows.length === 0) break;
      all.push(...rows);
      offset += rows.length;
      if (rows.length < pageSize) break;
    }

    return all;
  }, []);

  const selectedDataset = datasets.find(d => d.id === selectedId);

  const datasetSize = useMemo(() => {
    const rows = results?.analysis?.basic_stats?.total_rows ?? selectedDataset?.rows ?? preview?.total_rows ?? 0;
    const cols = results?.analysis?.basic_stats?.total_columns ?? selectedDataset?.columns ?? preview?.columns?.length ?? 0;
    return {
      rows: Number.isFinite(rows) ? Math.max(0, Math.floor(rows)) : 0,
      cols: Number.isFinite(cols) ? Math.max(0, Math.floor(cols)) : 0,
    };
  }, [results, selectedDataset, preview]);

  const numericMinMaxAvg = useMemo(() => {
    const summary = results?.analysis?.basic_stats?.numerical_summary;
    if (!summary || typeof summary !== 'object') return null;

    let globalMin: number | null = null;
    let globalMax: number | null = null;
    let meanSum = 0;
    let meanCount = 0;

    for (const val of Object.values(summary)) {
      if (!val || typeof val !== 'object') continue;
      const v: any = val;

      const min = Number(v.min);
      if (Number.isFinite(min)) {
        globalMin = globalMin === null ? min : Math.min(globalMin, min);
      }

      const max = Number(v.max);
      if (Number.isFinite(max)) {
        globalMax = globalMax === null ? max : Math.max(globalMax, max);
      }

      const mean = Number(v.mean ?? v.avg);
      if (Number.isFinite(mean)) {
        meanSum += mean;
        meanCount += 1;
      }
    }

    if (globalMin === null && globalMax === null && meanCount === 0) return null;
    const avg = meanCount > 0 ? meanSum / meanCount : null;
    return { min: globalMin, max: globalMax, avg };
  }, [results]);

  useEffect(() => {
    let cancelled = false;
    const run = async () => {
      if (!selectedDataset || !results) {
        setTop5(null);
        setBottom5(null);
        return;
      }
      try {
        const top = await getPreview(selectedDataset.id, 5, { offset: 0 });
        if (!cancelled) setTop5(top);
      } catch {
        if (!cancelled) setTop5(null);
      }

      const totalRows = datasetSize.rows;
      const tailOffset = Math.max(0, totalRows - 5);
      try {
        const bottom = await getPreview(selectedDataset.id, 5, { offset: tailOffset });
        if (!cancelled) setBottom5(bottom);
      } catch {
        if (!cancelled) setBottom5(null);
      }
    };
    run();
    return () => {
      cancelled = true;
    };
  }, [selectedDataset?.id, results, datasetSize.rows]);

  const MiniTable = useCallback(({ title, pv }: { title: string; pv: PreviewResponse | null }) => {
    const cols = pv?.columns || [];
    const rows = pv?.data || [];
    return (
      <div className="bg-[#1e1e1e] border border-[#333] rounded-xl p-5 overflow-hidden">
        <div className="text-[10px] text-[#969696] uppercase font-medium tracking-wider mb-3">{title}</div>
        {cols.length === 0 || rows.length === 0 ? (
          <div className="text-xs text-[#6e6e6e]">No preview available.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full text-xs font-mono">
              <thead>
                <tr className="border-b border-[#333]">
                  {cols.map((c) => (
                    <th key={c} className="text-left font-medium text-[#969696] py-2 pr-4 whitespace-nowrap">
                      {c}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((r, idx) => (
                  <tr key={idx} className="border-b border-[#252526] last:border-b-0">
                    {cols.map((c) => (
                      <td key={c} className="py-2 pr-4 text-[#cccccc] whitespace-nowrap max-w-[280px] truncate" title={String(r?.[c] ?? '')}>
                        {r?.[c] === null || r?.[c] === undefined ? '' : String(r?.[c])}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    );
  }, []);

  const previewColumns = useMemo(() => {
    const previewData = Array.isArray(preview?.data) ? (preview?.data ?? []) : [];
    const first = previewData.length > 0 ? previewData[0] : null;
    if (!first || typeof first !== 'object') return [] as string[];
    return Object.keys(first).filter(c => c && c !== '_row_id');
  }, [preview?.data]);

  const chartSourceRows = useMemo(() => {
    const rows = (preview?.data && Array.isArray(preview.data)) ? preview.data : [];
    return rows.slice(0, 500);
  }, [preview?.data]);

  const numericColumns = useMemo(() => {
    const cols = previewColumns;
    if (!cols.length || !chartSourceRows.length) return [] as string[];

    const isNumericLike = (v: any) => {
      if (v === null || v === undefined) return false;
      if (typeof v === 'number') return Number.isFinite(v);
      if (typeof v === 'string') {
        const s = v.trim();
        if (!s) return false;
        const n = Number(s);
        return Number.isFinite(n);
      }
      return false;
    };

    const pick: string[] = [];
    for (const c of cols) {
      let seen = 0;
      let numeric = 0;
      for (const r of chartSourceRows) {
        const v = (r as any)?.[c];
        if (v === null || v === undefined || v === '') continue;
        seen += 1;
        if (isNumericLike(v)) numeric += 1;
      }
      if (seen >= 8 && numeric / seen >= 0.7) pick.push(c);
    }
    return pick;
  }, [previewColumns, chartSourceRows]);

  const categoricalColumns = useMemo(() => {
    const cols = previewColumns;
    if (!cols.length || !chartSourceRows.length) return [] as string[];

    const pick: string[] = [];
    for (const c of cols) {
      const values: string[] = [];
      for (const r of chartSourceRows) {
        const v = (r as any)?.[c];
        if (v === null || v === undefined) continue;
        const s = String(v).trim();
        if (!s) continue;
        values.push(s);
        if (values.length >= 150) break;
      }
      if (values.length < 10) continue;
      const uniq = new Set(values);
      // heuristics: categorical if not too high-cardinality
      if (uniq.size <= 25) pick.push(c);
    }
    return pick;
  }, [previewColumns, chartSourceRows]);

  const histogramData = useMemo(() => {
    const col = numericColumns[0];
    if (!col) return [] as any[];
    const pts: any[] = [];
    for (const r of chartSourceRows) {
      const v = (r as any)?.[col];
      const n = typeof v === 'number' ? v : Number(String(v ?? '').trim());
      if (!Number.isFinite(n)) continue;
      pts.push({ value: n, category: col });
      if (pts.length >= 1000) break;
    }
    return pts;
  }, [numericColumns, chartSourceRows]);

  const scatterData = useMemo(() => {
    const xCol = numericColumns[0];
    const yCol = numericColumns[1];
    if (!xCol || !yCol) return [] as any[];
    const pts: any[] = [];
    for (const r of chartSourceRows) {
      const xv = (r as any)?.[xCol];
      const yv = (r as any)?.[yCol];
      const x = typeof xv === 'number' ? xv : Number(String(xv ?? '').trim());
      const y = typeof yv === 'number' ? yv : Number(String(yv ?? '').trim());
      if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
      pts.push({ category: x, value: y, x, y });
      if (pts.length >= 800) break;
    }
    return pts;
  }, [numericColumns, chartSourceRows]);

  const areaData = useMemo(() => {
    const col = numericColumns[0];
    if (!col) return [] as any[];
    const pts: any[] = [];
    let idx = 0;
    for (const r of chartSourceRows) {
      const v = (r as any)?.[col];
      const n = typeof v === 'number' ? v : Number(String(v ?? '').trim());
      if (!Number.isFinite(n)) continue;
      idx += 1;
      pts.push({ category: idx, value: n });
      if (pts.length >= 300) break;
    }
    return pts;
  }, [numericColumns, chartSourceRows]);

  const categoryCountData = useMemo(() => {
    const col = categoricalColumns[0];
    if (!col) return [] as any[];
    const counts = new Map<string, number>();
    for (const r of chartSourceRows) {
      const v = (r as any)?.[col];
      if (v === null || v === undefined) continue;
      const s = String(v).trim();
      if (!s) continue;
      counts.set(s, (counts.get(s) || 0) + 1);
    }
    const rows = Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 12)
      .map(([k, v]) => ({ category: k, value: v }));
    return rows;
  }, [categoricalColumns, chartSourceRows]);

  const formattedElapsed = useMemo(() => {
    const m = Math.floor(elapsedSec / 60);
    const s = elapsedSec % 60;
    return `${m}:${s.toString().padStart(2, '0')}`;
  }, [elapsedSec]);

  // Export functions
  const exportPDFReport = useCallback(async () => {
    if (!results || !selectedDataset) return;
    
    try {
        const doc = new jsPDF();
        const pageWidth = doc.internal.pageSize.getWidth();
        let yPos = 20;

        // Title
        doc.setFontSize(20);
        doc.text("AI Analysis Report", 20, yPos);
        yPos += 10;
        
        doc.setFontSize(12);
        doc.text(`Dataset: ${selectedDataset.name}`, 20, yPos);
        yPos += 7;
        doc.text(`Generated: ${new Date().toLocaleString()}`, 20, yPos);
        yPos += 15;

        // Overview
        doc.setFontSize(16);
        doc.text("Dataset Overview", 20, yPos);
        yPos += 10;
        doc.setFontSize(10);
        doc.text(`Rows: ${datasetSize.rows.toLocaleString() || 'N/A'}`, 20, yPos);
        yPos += 7;
        doc.text(`Columns: ${datasetSize.cols || 'N/A'}`, 20, yPos);
        yPos += 7;
        doc.text(`Size: ${((selectedDataset.size || 0) / (1024 * 1024)).toFixed(1)}MB`, 20, yPos);
        yPos += 15;

        // Correlations + Min/Max/Avg
        doc.setFontSize(16);
        doc.text("Correlations & Numeric Summary", 20, yPos);
        yPos += 10;
        doc.setFontSize(10);
        doc.text(`Strong correlations: ${results.analysis.correlations?.strong_correlations?.length || 0}`, 20, yPos);
        yPos += 7;
        doc.text(
          `Min/Max/Avg (across numeric cols): Min=${numericMinMaxAvg?.min ?? 'N/A'}  Max=${numericMinMaxAvg?.max ?? 'N/A'}  Avg=${typeof numericMinMaxAvg?.avg === 'number' ? numericMinMaxAvg.avg.toFixed(4) : 'N/A'}`,
          20,
          yPos
        );
        yPos += 15;

        // Data Quality
        doc.setFontSize(16);
        doc.text("Data Quality", 20, yPos);
        yPos += 10;
        doc.setFontSize(10);
        doc.text(`Completeness: ${results.analysis.data_quality?.completeness?.toFixed(1) || 'N/A'}%`, 20, yPos);
        yPos += 7;
        doc.text(`Uniqueness: ${results.analysis.data_quality?.uniqueness?.toFixed(1) || 'N/A'}%`, 20, yPos);
        yPos += 15;

        // Top/Bottom 5 previews
        const writePreviewBlock = (title: string, pv: PreviewResponse | null) => {
          if (yPos > 240) { doc.addPage(); yPos = 20; }
          doc.setFontSize(16);
          doc.text(title, 20, yPos);
          yPos += 10;
          doc.setFontSize(9);

          const cols = (pv?.columns || []).slice(0, 6);
          const rows = pv?.data || [];
          if (cols.length === 0 || rows.length === 0) {
            doc.text('No preview available.', 20, yPos);
            yPos += 10;
            return;
          }

          const header = cols.join(' | ');
          for (const line of doc.splitTextToSize(header, pageWidth - 40)) {
            if (yPos > 285) { doc.addPage(); yPos = 20; }
            doc.text(String(line), 20, yPos);
            yPos += 4.5;
          }
          yPos += 2;

          for (const r of rows.slice(0, 5)) {
            const rowText = cols.map((c) => {
              const v = r?.[c];
              const s = v === null || v === undefined ? '' : String(v);
              return s.length > 28 ? s.slice(0, 28) + '…' : s;
            }).join(' | ');
            for (const line of doc.splitTextToSize(rowText, pageWidth - 40)) {
              if (yPos > 285) { doc.addPage(); yPos = 20; }
              doc.text(String(line), 20, yPos);
              yPos += 4.5;
            }
          }
          yPos += 12;
        };

        writePreviewBlock('Top 5 Rows (Preview)', top5);
        writePreviewBlock('Bottom 5 Rows (Preview)', bottom5);

        // Executive Summary
        const addChartBlock = async (title: string, el: HTMLElement | null) => {
          if (!el) return;
          try {
            // Capture what the user sees (including dark styling)
            const canvas = await html2canvas(el, {
              backgroundColor: null,
              scale: 2,
              useCORS: true,
            });
            const imgData = canvas.toDataURL('image/png');

            const maxWidth = pageWidth - 40;
            const imgWidth = maxWidth;
            const imgHeight = (canvas.height * imgWidth) / canvas.width;

            // Title
            if (yPos > 260) { doc.addPage(); yPos = 20; }
            doc.setFontSize(12);
            doc.text(title, 20, yPos);
            yPos += 6;

            // Image
            if (yPos + imgHeight > 285) { doc.addPage(); yPos = 20; }
            doc.addImage(imgData, 'PNG', 20, yPos, imgWidth, imgHeight);
            yPos += imgHeight + 10;
            doc.setFontSize(10);
          } catch (e) {
            // Non-fatal: PDF can still be generated without charts
            console.warn('Chart capture failed for PDF:', e);
          }
        };

        // Visualizations
        await addChartBlock('Area Chart', pdfAreaChartRef.current);
        await addChartBlock('Histogram', pdfHistogramRef.current);
        await addChartBlock('Scatter Plot', pdfScatterRef.current);

        // Executive Summary
        if (yPos > 240) { doc.addPage(); yPos = 20; }
        doc.setFontSize(16);
        doc.text("Executive Summary", 20, yPos);
        yPos += 10;
        doc.setFontSize(10);

        const summaryText = (results.analysis?.executive_summary || '').toString().trim() || 'N/A';
        const summaryLines = doc.splitTextToSize(stripMarkdownBoldMarkers(summaryText), pageWidth - 40);
        for (const line of summaryLines) {
          if (yPos > 285) {
            doc.addPage();
            yPos = 20;
          }
          doc.text(String(line), 20, yPos);
          yPos += 5;
        }

        doc.save(`${selectedDataset.name}_AI_Report.pdf`);
        toast.success("PDF Report exported successfully");

    } catch (error) {
      console.error('PDF generation failed', error);
      toast.error("Failed to generate PDF report");
    }
  }, [results, selectedDataset, datasetSize, numericMinMaxAvg, top5, bottom5]);

  const exportExcel = useCallback(async () => {
    if (!selectedDataset) return;

    const tryDownload = async (url: string, filename: string) => {
      const resp = await fetch(url);
      if (!resp.ok) {
        const text = await resp.text().catch(() => '');
        const msg = (text || '').toString().trim();
        const short = msg ? msg.slice(0, 240) : '';
        throw new Error(short ? `HTTP ${resp.status}: ${short}` : `download failed: ${resp.status}`);
      }
      const blob = await resp.blob();
      const objectUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = objectUrl;
      a.download = filename;
      a.click();
      URL.revokeObjectURL(objectUrl);
    };

    try {
      await tryDownload(
        `${API_BASE}/ai-auto/download/${selectedDataset.id}/cleaned_data.xlsx`,
        `${selectedDataset.name}_cleaned_data.xlsx`
      );
      toast.success('Cleaned dataset exported (XLSX)');
    } catch (e) {
      try {
        await tryDownload(
          `${API_BASE}/ai-auto/download/${selectedDataset.id}/cleaned_data.csv`,
          `${selectedDataset.name}_cleaned_data.csv`
        );
        toast.success('Cleaned dataset exported (CSV)');
      } catch (e2) {
        console.error('Cleaned export failed', e2);
        const msg = (e2 as any)?.message ? String((e2 as any).message) : '';
        toast.error(msg || 'Failed to export cleaned dataset');
      }
    }
  }, [selectedDataset]);

  const shareResults = useCallback(async () => {
    if (!results || !selectedDataset) return;

    const summary = (results.analysis?.executive_summary || '').toString().trim();
    const text = [
      `AI Analysis Results`,
      `Dataset: ${selectedDataset.name}`,
      `Generated: ${new Date().toLocaleString()}`,
      `Rows: ${(results.analysis.basic_stats?.total_rows ?? selectedDataset.rows ?? 0).toLocaleString()}`,
      `Columns: ${results.analysis.basic_stats?.total_columns ?? selectedDataset.columns ?? 0}`,
      `Completeness: ${results.analysis.data_quality?.completeness?.toFixed(1) ?? 'N/A'}%`,
      `Uniqueness: ${results.analysis.data_quality?.uniqueness?.toFixed(1) ?? 'N/A'}%`,
      '',
      `Executive Summary:`,
      stripMarkdownBoldMarkers(summary || 'N/A'),
    ].join('\n');

    try {
      await navigator.clipboard.writeText(text);
      toast.success('Results copied to clipboard');
    } catch (e) {
      console.error('Share failed', e);
      toast.error('Failed to copy results');
    }
  }, [results, selectedDataset]);

  const startAIProcessing = useCallback(async () => {
    if (!selectedDataset) return;

    setIsProcessing(true);
    setResults(null);
    setProcessingTimeSec(null);
    setStageText('Starting…');
    setElapsedSec(0);
    setReceivedBytes(null);
    setEvents([]);
    startedAtRef.current = Date.now();

    const opStart = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
    pushEvent('Starting');

    try {
      const url = `${API_BASE}/ai-auto/analyze/${selectedDataset.id}`;

      setStageText('Analyzing dataset…');
      pushEvent('Requesting backend analysis');

      const resp = await fetch(url, { method: 'POST' });
      if (!resp.ok) {
        const text = await resp.text().catch(() => '');
        const msg = (text || '').toString().trim();
        const short = msg ? msg.slice(0, 240) : '';
        throw new Error(short ? `HTTP ${resp.status}: ${short}` : `Request failed (${resp.status})`);
      }

      // Stream the response so we can show real received bytes.
      const reader = resp.body?.getReader?.();
      if (!reader) {
        const data = await resp.json();
        const analysisResult = (data as any).result || data;
        setResults(analysisResult);
        setStageText('Complete');
        pushEvent('Complete');
        return;
      }

      const chunks: Uint8Array[] = [];
      let total = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          chunks.push(value);
          total += value.byteLength;
          setReceivedBytes(total);
        }
      }

      setStageText('Parsing response…');
      pushEvent('Parsing response');
      const all = new Uint8Array(total);
      let offset = 0;
      for (const c of chunks) {
        all.set(c, offset);
        offset += c.byteLength;
      }
      const text = new TextDecoder('utf-8').decode(all);
      const data = JSON.parse(text);
      const analysisResult = (data as any).result || data;
      setResults(analysisResult);
      setStageText('Complete');
      pushEvent('Complete');
    } catch (error) {
      console.error('AI processing failed:', error);

      const backendErr = (error as any)?.message ? String((error as any).message) : '';
      if (backendErr) {
        toast.error(backendErr.length > 260 ? backendErr.slice(0, 260) + '…' : backendErr);
      }

      // Fallback to client-side processing if backend fails
      console.log('🔄 Backend failed, falling back to client-side processing');
      setStageText('Backend failed — running local analysis…');
      pushEvent('Backend failed; switching to local');

      let datasetData: any[] = [];
      const expectedRows = typeof selectedDataset.rows === 'number' ? selectedDataset.rows : null;
      try {
        datasetData = await fetchAllRows(selectedDataset.id, expectedRows);
      } catch {
        datasetData = [];
      }

      if (datasetData.length === 0 && preview?.data && Array.isArray(preview.data) && preview.data.length > 0) {
        datasetData = preview.data;
      }

      if (datasetData.length === 0) {
        toast.error('Backend analysis failed and no data is available for local analysis.');
        return;
      }

      const totalExpected = selectedDataset.rows ?? null;
      const sampleNote = (totalExpected && datasetData.length && datasetData.length < totalExpected)
        ? ` (using only ${datasetData.length} loaded rows out of ${totalExpected})`
        : ` (${datasetData.length} rows)`;
      toast.error(`Backend analysis failed; using local analysis${sampleNote} (not Ollama).`);

      const aiEngine = new AIInsightsEngine(datasetData);
      const insights = aiEngine.generateInsights();
      const visualizations = aiEngine.generateVisualizationRecommendations();
      const basicStats = aiEngine.getBasicStats();

      const finalResult: AIResult = {
        dataset_id: selectedDataset.id,
        processing_steps: DEFAULT_STEPS.map(step => ({ ...step, status: 'completed' as const })),
        analysis: {
          basic_stats: basicStats,
          data_quality: {
            completeness: basicStats.completeness,
            uniqueness: basicStats.uniqueness,
            consistency: basicStats.consistency
          },
          correlations: {
            strong_correlations: insights
              .filter(insight => insight.type === 'correlation' && (insight as any).data)
              .map((insight: any) => ({
                col1: insight.data.col1,
                col2: insight.data.col2,
                correlation: insight.data.correlation
              }))
          }
        },
        visualizations: visualizations.map(viz => ({
          ...viz,
          y_column: (viz as any).y_column || 'count'
        })),
        insights: insights,
        export_data: {
          processed_data: datasetData,
          insights_summary: insights,
          visualization_recommendations: visualizations
        }
      };

      // Provide a richer executive summary even in local fallback
      try {
        const cols = Object.keys(datasetData[0] || {});
        const totalRows = datasetData.length || 0;
        const datasetLabel = selectedDataset?.name ? `'${selectedDataset.name}'` : 'this dataset';
        const missingByCol: Array<{ col: string; pct: number }> = cols
          .map(col => {
            let miss = 0;
            for (const row of datasetData) {
              const v = row?.[col];
              if (v === null || v === undefined || (typeof v === 'string' && v.trim() === '')) miss++;
            }
            return { col, pct: totalRows ? (miss / totalRows) * 100 : 0 };
          })
          .sort((a, b) => b.pct - a.pct);

        const topMissing = missingByCol.filter(x => x.pct > 0).slice(0, 5);
        const topMissingText = topMissing.length
          ? `${topMissing.map(x => `${x.col} (${x.pct.toFixed(1)}%)`).join(', ')}`
          : 'None detected in loaded rows';

        const sizeLabel = totalRows < 10_000 ? 'small' : totalRows < 1_000_000 ? 'medium' : 'large';
        const shapeLabel = (cols.length >= 50 && totalRows < 50_000) ? 'wide' : (totalRows >= 50_000 && cols.length < 50) ? 'tall' : 'balanced';

        const nextSteps = [
          'address missingness (impute or fix upstream extraction)',
          'identify a stable key and deduplicate',
          'parse numeric/date-like text columns into correct types',
          'validate business rules (allowed statuses, non-negative amounts)',
          'start with totals/rates broken down by time/category'
        ];

        const a = `A. Dataset identity & meaning: ${datasetLabel} contains ${totalRows.toLocaleString()} rows and ${cols.length} columns. One row corresponds to a single record/observation; each column is an attribute about that record. Time period and generating process cannot be confirmed from the data alone.`;
        const b = `B. Purpose & intended use: Not explicitly stated in the data. Practically, this dataset can support profiling, monitoring, and breakdowns (counts/totals/rates) if you identify the key measure(s), categories, and any time fields.`;
        const c = `C. Structure & scale: Shape is ${totalRows.toLocaleString()}×${cols.length} (${sizeLabel} dataset; ${shapeLabel} shape). This appears to be one logical table.`;
        const d = `D. Key variables (signal vs noise): Identifiers, time fields, and primary measures must be confirmed by column semantics; treat free-text columns as secondary unless doing text analysis.`;
        const e = `E. Data quality & completeness: Completeness is ${(basicStats.completeness ?? 0).toFixed(1)}% and row uniqueness is ${(basicStats.uniqueness ?? 0).toFixed(1)}% (based on loaded rows). Columns with most missing data: ${topMissingText}. Missingness mechanism (random vs systematic) cannot be proven here—assume systematic until validated.`;
        const f = `F. Coverage & representativeness: Population/domain coverage cannot be inferred without external context (sampling rules, geography, timeframe, inclusion criteria).`;
        const g = `G. High-level patterns & anomalies: Validate any outliers/skews against domain constraints and expected ranges. Prefer business-rule checks over purely statistical flags.`;
        const h = `H. Limitations & risks: Biggest risk is assuming meaning/causality without a data dictionary. Sampling/partial loading can hide rare categories and tail events; avoid overconfident conclusions.`;
        const i = `I. Suitability for analysis: Good for descriptive/exploratory analysis now. Statistical inference and ML/prediction require a clear target label, stable definitions, and careful leakage control. Mandatory preprocessing: types, missing values, dedupe, category normalization.`;
        const j = `J. Dependencies & integration: If analysis needs enrichment, you’ll likely join to reference tables (customers/merchants/products/calendars) using ID-like columns. Join keys must be confirmed.`;
        const k = `K. Freshness & maintenance: Last-updated cadence and owner are unknown from the data in the app; use dataset metadata/ingestion pipeline as the source of truth.`;
        const l = `L. Actionability & next steps: You can proceed with profiling and dashboarding after basic readiness checks. You cannot conclude business impact or representativeness without external context. Recommended next steps: ${nextSteps.join('; ')}.`;

        finalResult.analysis.executive_summary = [a, b, c, d, e, f, g, h, i, j, k, l].join('\n\n');
      } catch {}

      setResults(finalResult);
      setStageText('Complete (local)');
      pushEvent('Complete (local)');
    } finally {
      const opEnd = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
      setProcessingTimeSec((opEnd - opStart) / 1000);
      setIsProcessing(false);
    }
  }, [selectedDataset, preview, fetchAllRows, pushEvent]);

  return (
    <div className="h-full flex flex-col bg-[#1e1e1e] text-[#cccccc] font-sans overflow-hidden">
      {/* Header Row */}
      <div className="bg-[#121212] border-b border-[#333] p-4 shrink-0">
        <div>
            <h2 className="text-sm font-bold text-white tracking-tight mb-1">AI Auto Processor</h2>
            <p className="text-xs text-[#969696]">Intelligent data transformation engine. Automatically clean, analyze, and visualize your datasets with one click.</p>
        </div>
      </div>

      {/* Main Content */}
      <div className="flex-1 overflow-y-auto custom-scrollbar p-6">
        
        {/* No Dataset Selected */}
        {!selectedDataset && (
            <div className="h-full flex flex-col items-center justify-center text-center opacity-50">
                <div className="w-16 h-16 bg-[#252526] rounded-2xl flex items-center justify-center mb-4 border border-[#333]">
                    <Database size={32} className="text-[#007acc]" />
                </div>
                <h3 className="text-lg font-bold text-[#cccccc] mb-2">No Dataset Selected</h3>
                <p className="text-sm text-[#969696] max-w-xs">
                    Select a dataset from the sidebar to start the AI processing pipeline.
                </p>
            </div>
        )}

        {/* Ready to Process */}
        {selectedDataset && !isProcessing && !results && (
            <div className="h-full flex flex-col items-center justify-center p-6">
                <div className="w-full max-w-3xl bg-[#1e1e1e] border border-[#333] rounded-xl shadow-2xl overflow-hidden flex flex-col md:flex-row">
                    
                    {/* Left Side: Dataset Info */}
                    <div className="p-8 bg-[#252526] border-r border-[#333] flex flex-col items-center justify-center md:w-1/3 relative overflow-hidden">
                        <div className="absolute inset-0 bg-[url('https://grainy-gradients.vercel.app/noise.svg')] opacity-5"></div>
                        <div className="relative z-10 flex flex-col items-center w-full">
                            <div className="w-20 h-20 bg-[#007acc]/10 rounded-2xl flex items-center justify-center mb-6 border border-[#007acc]/20 shadow-[0_0_15px_rgba(0,122,204,0.1)]">
                                <Database size={32} className="text-[#007acc]" />
                            </div>
                            <h3 className="text-lg font-bold text-white mb-1 text-center break-all line-clamp-2" title={selectedDataset.name}>{selectedDataset.name}</h3>
                            <div className="px-2 py-0.5 rounded-full bg-[#333] text-[10px] text-[#969696] font-mono mb-6">CSV Dataset</div>
                            
                            <div className="flex flex-col gap-3 w-full">
                                <div className="flex justify-between items-center p-3 bg-[#1e1e1e] rounded border border-[#333] hover:border-[#444] transition-colors">
                                    <span className="text-[10px] text-[#969696] uppercase font-bold tracking-wider">Rows</span>
                                    <span className="text-sm font-mono text-white">{selectedDataset.rows.toLocaleString()}</span>
                                </div>
                                <div className="flex justify-between items-center p-3 bg-[#1e1e1e] rounded border border-[#333] hover:border-[#444] transition-colors">
                                    <span className="text-[10px] text-[#969696] uppercase font-bold tracking-wider">Columns</span>
                                    <span className="text-sm font-mono text-white">{selectedDataset.columns}</span>
                                </div>
                                <div className="flex justify-between items-center p-3 bg-[#1e1e1e] rounded border border-[#333] hover:border-[#444] transition-colors">
                                    <span className="text-[10px] text-[#969696] uppercase font-bold tracking-wider">Size</span>
                                    <span className="text-sm font-mono text-white">{((selectedDataset.size || 0) / (1024 * 1024)).toFixed(1)}MB</span>
                                </div>
                            </div>
                        </div>
                    </div>

                    {/* Right Side: Action & Description */}
                    <div className="p-8 flex flex-col justify-between md:w-2/3 bg-[#1e1e1e] relative">
                        <div>
                            <div className="flex items-center gap-2 mb-2">
                                <Cpu size={18} className="text-[#007acc]" />
                                <h2 className="text-xl font-bold text-white">AI Processing Engine</h2>
                            </div>
                            <p className="text-sm text-[#969696] mb-8 leading-relaxed">
                                Initiate the automated data intelligence pipeline. This process will transform your raw data into actionable insights using advanced statistical analysis.
                            </p>

                            <div className="space-y-5 mb-8">
                                <div className="flex items-start gap-4 group">
                                    <div className="w-8 h-8 rounded bg-[#3fb950]/10 flex items-center justify-center shrink-0 mt-0.5 border border-[#3fb950]/20 group-hover:bg-[#3fb950]/20 transition-colors">
                                        <Sparkles size={14} className="text-[#3fb950]" />
                                    </div>
                                    <div>
                                        <h4 className="text-sm font-bold text-[#cccccc] group-hover:text-white transition-colors">Smart Cleaning</h4>
                                        <p className="text-xs text-[#6e6e6e]">Auto-detects and fixes missing values, outliers, and inconsistencies.</p>
                                    </div>
                                </div>
                                <div className="flex items-start gap-4 group">
                                    <div className="w-8 h-8 rounded bg-[#d2a8ff]/10 flex items-center justify-center shrink-0 mt-0.5 border border-[#d2a8ff]/20 group-hover:bg-[#d2a8ff]/20 transition-colors">
                                        <BarChart2 size={14} className="text-[#d2a8ff]" />
                                    </div>
                                    <div>
                                        <h4 className="text-sm font-bold text-[#cccccc] group-hover:text-white transition-colors">Pattern Recognition</h4>
                                        <p className="text-xs text-[#6e6e6e]">Identifies correlations, trends, and statistical anomalies.</p>
                                    </div>
                                </div>
                                <div className="flex items-start gap-4 group">
                                    <div className="w-8 h-8 rounded bg-[#f97583]/10 flex items-center justify-center shrink-0 mt-0.5 border border-[#f97583]/20 group-hover:bg-[#f97583]/20 transition-colors">
                                        <FileText size={14} className="text-[#f97583]" />
                                    </div>
                                    <div>
                                        <h4 className="text-sm font-bold text-[#cccccc] group-hover:text-white transition-colors">Automated Reporting</h4>
                                        <p className="text-xs text-[#6e6e6e]">Generates comprehensive reports and visualization dashboards.</p>
                                    </div>
                                </div>
                            </div>
                        </div>

                        <button
                            onClick={startAIProcessing}
                            className="w-full py-3.5 bg-[#007acc] hover:bg-[#0062a3] text-white rounded-lg font-bold text-sm transition-all flex items-center justify-center gap-3 shadow-lg shadow-[#007acc]/20 hover:shadow-[#007acc]/40 hover:-translate-y-0.5 group"
                        >
                            <div className="w-5 h-5 bg-white/20 rounded-full flex items-center justify-center group-hover:scale-110 transition-transform">
                                <Play size={10} fill="currentColor" />
                            </div>
                            Start Processing Pipeline
                        </button>
                    </div>
                </div>
            </div>
        )}

        {/* Processing (minimal + real signals only) */}
        {isProcessing && selectedDataset && (
          <div className="h-full flex flex-col items-center justify-center p-6">
            <div className="w-full max-w-xl bg-[#1e1e1e] border border-[#333] rounded-xl shadow-2xl overflow-hidden">
              <div className="p-6">
                <div className="flex items-center gap-3">
                  <Loader2 className="animate-spin text-[#007acc]" size={18} />
                  <div>
                    <div className="text-sm font-bold text-white">Processing…</div>
                    <div className="text-xs text-[#969696]">{selectedDataset.name}</div>
                  </div>
                </div>

                <div className="mt-5 grid grid-cols-2 gap-3">
                  <div className="rounded border border-[#333] bg-[#252526] p-3">
                    <div className="text-[10px] text-[#969696] font-mono">STATUS</div>
                    <div className="mt-1 text-sm text-white">{stageText || 'Working…'}</div>
                  </div>
                  <div className="rounded border border-[#333] bg-[#252526] p-3">
                    <div className="text-[10px] text-[#969696] font-mono">ELAPSED</div>
                    <div className="mt-1 text-sm text-white">{formattedElapsed}</div>
                  </div>
                  <div className="rounded border border-[#333] bg-[#252526] p-3 col-span-2">
                    <div className="flex items-center justify-between gap-3">
                      <div>
                        <div className="text-[10px] text-[#969696] font-mono">RECEIVED</div>
                        <div className="mt-1 text-sm text-white">
                          {receivedBytes == null ? '—' : `${(receivedBytes / 1024).toFixed(0)} KB`}
                        </div>
                      </div>
                      <div className="text-right">
                        <div className="text-[10px] text-[#969696] font-mono">LIVE</div>
                        <div className="mt-1 text-xs text-[#969696]">Real events only (no fake %)</div>
                      </div>
                    </div>
                    {events.length ? (
                      <div className="mt-3 space-y-1">
                        {events.map((e, idx) => (
                          <div key={idx} className="flex items-center justify-between gap-3 text-xs">
                            <div className="text-[#cccccc] truncate">{e.msg}</div>
                            <div className="text-[#666] font-mono shrink-0">{new Date(e.t).toLocaleTimeString()}</div>
                          </div>
                        ))}
                      </div>
                    ) : null}
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Results Dashboard */}
        {results && (
            <div className="max-w-6xl mx-auto space-y-6 pb-20 animate-in fade-in slide-in-from-bottom-4 duration-700">
                
                {/* Header & Actions */}
                <div className="bg-[#1e1e1e] border border-[#333] rounded-xl p-6 flex flex-col md:flex-row items-center justify-between gap-4 shadow-2xl relative overflow-hidden">
                    <div className="absolute inset-0 bg-[url('https://grainy-gradients.vercel.app/noise.svg')] opacity-5"></div>
                    <div className="absolute top-0 left-0 w-full h-1 bg-[#333]"></div>
                    
                    <div className="flex items-center gap-5 relative z-10">
                        <div>
                            <h2 className="text-2xl font-light text-white tracking-tight">Analysis Complete</h2>
                            <div className="flex items-center gap-3 mt-1">
                                <span className="text-xs text-[#969696] font-mono bg-[#252526] px-2 py-0.5 rounded border border-[#333]">
                                  {processingTimeSec === null
                                    ? '—'
                                    : `${processingTimeSec < 0.05 ? '<0.1' : processingTimeSec.toFixed(1)}s`} processing time
                                </span>
                                <span className="text-xs text-[#969696]">Successfully analyzed {(results.analysis?.basic_stats?.total_rows ?? selectedDataset?.rows ?? 0).toLocaleString()} rows</span>
                            </div>
                        </div>
                    </div>

                    <div className="flex gap-3 relative z-10">
                        <button onClick={exportPDFReport} className="px-4 py-2 bg-[#252526] hover:bg-[#333] border border-[#3e3e42] hover:border-[#ccc] rounded-lg text-xs font-medium text-white flex items-center gap-2 transition-all group">
                            <FileText size={14} className="text-[#969696] group-hover:text-white transition-colors" /> 
                            Export PDF
                        </button>
                        <button onClick={exportExcel} className="px-4 py-2 bg-[#252526] hover:bg-[#333] border border-[#3e3e42] hover:border-[#ccc] rounded-lg text-xs font-medium text-white flex items-center gap-2 transition-all group">
                            <Download size={14} className="text-[#969696] group-hover:text-white transition-colors" /> 
                          Export Excel
                        </button>
                        <button onClick={shareResults} className="px-4 py-2 bg-[#007acc] hover:bg-[#0062a3] text-white rounded-lg text-xs font-bold flex items-center gap-2 transition-all shadow-lg shadow-[#007acc]/20 hover:shadow-[#007acc]/40 hover:-translate-y-0.5">
                            <Share2 size={14} /> 
                            Share Results
                        </button>
                    </div>
                </div>

                {/* KPI Grid */}
                <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
                    {/* Data Quality */}
                    <div className="bg-[#1e1e1e] border border-[#333] rounded-xl p-5 hover:border-[#444] transition-colors group relative overflow-hidden">
                        <div className="relative z-10">
                            <div className="text-[10px] text-[#969696] uppercase font-medium tracking-wider mb-1">Data Quality</div>
                            <div className="flex items-baseline gap-1">
                                <span className="text-3xl font-light text-white">{results.analysis.data_quality?.completeness?.toFixed(0)}</span>
                                <span className="text-sm text-[#666] font-medium">%</span>
                            </div>
                        <progress
                          className="mt-2 h-2 w-full"
                          max={100}
                          value={Math.max(0, Math.min(100, results.analysis.data_quality?.completeness ?? 0))}
                        />
                            <p className="text-[10px] text-[#6e6e6e] mt-2">Completeness Score</p>
                        </div>
                    </div>

                    {/* Correlations */}
                    <div className="bg-[#1e1e1e] border border-[#333] rounded-xl p-5 hover:border-[#444] transition-colors group relative overflow-hidden">
                        <div className="relative z-10">
                            <div className="text-[10px] text-[#969696] uppercase font-medium tracking-wider mb-1">Correlations</div>
                            <div className="text-3xl font-light text-white">{results.analysis.correlations?.strong_correlations?.length || 0}</div>
                            <div className="flex items-center gap-1 mt-2">
                                <span className="w-2 h-2 rounded-full bg-[#007acc]"></span>
                                <p className="text-[10px] text-[#6e6e6e]">Strong Relationships</p>
                            </div>
                        </div>
                    </div>

                    {/* Min / Max / Avg */}
                    <div className="bg-[#1e1e1e] border border-[#333] rounded-xl p-5 hover:border-[#444] transition-colors group relative overflow-hidden">
                        <div className="relative z-10">
                            <div className="text-[10px] text-[#969696] uppercase font-medium tracking-wider mb-1">Min / Max / Avg</div>
                            <div className="text-sm text-white font-mono leading-6">
                              <div>
                                <span className="text-[#6e6e6e]">Min:</span>{' '}
                                <span className="text-white">{numericMinMaxAvg?.min ?? '—'}</span>
                              </div>
                              <div>
                                <span className="text-[#6e6e6e]">Max:</span>{' '}
                                <span className="text-white">{numericMinMaxAvg?.max ?? '—'}</span>
                              </div>
                              <div>
                                <span className="text-[#6e6e6e]">Avg:</span>{' '}
                                <span className="text-white">
                                  {typeof numericMinMaxAvg?.avg === 'number' && Number.isFinite(numericMinMaxAvg.avg)
                                    ? numericMinMaxAvg.avg.toFixed(4)
                                    : '—'}
                                </span>
                              </div>
                            </div>
                            <p className="text-[10px] text-[#6e6e6e] mt-2">Across numeric columns</p>
                        </div>
                    </div>

                    {/* Dataset Size */}
                    <div className="bg-[#1e1e1e] border border-[#333] rounded-xl p-5 hover:border-[#444] transition-colors group relative overflow-hidden">
                        <div className="relative z-10">
                            <div className="text-[10px] text-[#969696] uppercase font-medium tracking-wider mb-1">Dataset Size</div>
                            <div className="text-sm text-white font-mono leading-6">
                              <div>
                                <span className="text-[#6e6e6e]">Rows:</span>{' '}
                                <span className="text-white">{datasetSize.rows.toLocaleString()}</span>
                              </div>
                              <div>
                                <span className="text-[#6e6e6e]">Cols:</span>{' '}
                                <span className="text-white">{datasetSize.cols.toLocaleString()}</span>
                              </div>
                            </div>
                            <p className="text-[10px] text-[#6e6e6e] mt-2">Selected dataset</p>
                        </div>
                    </div>
                </div>

                {/* Top/Bottom 5 preview */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <MiniTable title="Top 5 rows" pv={top5} />
                  <MiniTable title="Bottom 5 rows" pv={bottom5} />
                </div>

                {/* Visualizations (3-col) */}
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div ref={pdfAreaChartRef} className="bg-[#1e1e1e] border border-[#333] rounded-xl p-5 overflow-hidden">
                    <div className="text-[10px] text-[#969696] uppercase font-medium tracking-wider mb-3">Area Chart</div>
                    <div className="h-64">
                      {areaData.length > 0 ? (
                        <AreaChart data={areaData as any} compact />
                      ) : categoryCountData.length > 0 ? (
                        <BarChart data={categoryCountData as any} compact />
                      ) : (
                        <div className="text-xs text-[#6e6e6e]">No chart data available.</div>
                      )}
                    </div>
                  </div>

                  <div ref={pdfHistogramRef} className="bg-[#1e1e1e] border border-[#333] rounded-xl p-5 overflow-hidden">
                    <div className="text-[10px] text-[#969696] uppercase font-medium tracking-wider mb-3">Histogram</div>
                    <div className="h-64">
                      {histogramData.length > 0 ? (
                        <HistogramChart data={histogramData as any} compact />
                      ) : categoryCountData.length > 0 ? (
                        <BarChart data={categoryCountData as any} compact />
                      ) : (
                        <div className="text-xs text-[#6e6e6e]">No chart data available.</div>
                      )}
                    </div>
                  </div>

                  <div ref={pdfScatterRef} className="bg-[#1e1e1e] border border-[#333] rounded-xl p-5 overflow-hidden">
                    <div className="text-[10px] text-[#969696] uppercase font-medium tracking-wider mb-3">Scatter Plot</div>
                    <div className="h-64">
                      {scatterData.length > 0 ? (
                        <ScatterChart data={scatterData as any} compact />
                      ) : categoryCountData.length > 0 ? (
                        <BarChart data={categoryCountData as any} compact />
                      ) : (
                        <div className="text-xs text-[#6e6e6e]">No chart data available.</div>
                      )}
                    </div>
                  </div>
                </div>

                {/* Dataset Executive Summary */}
                <div className="bg-[#1e1e1e] border border-[#333] rounded-xl p-6 shadow-lg relative overflow-hidden">
                    <div className="absolute top-0 right-0 p-4 opacity-5">
                        <FileText size={100} />
                    </div>
                    <div className="relative z-10">
                        <div className="flex items-center gap-2 mb-4">
                            <AlignLeft size={18} className="text-[#d2a8ff]" />
                            <h3 className="text-lg font-light text-white">Dataset Executive Summary</h3>
                        </div>
                        
                        <div className="space-y-4 text-base text-[#cccccc] leading-relaxed font-light max-w-none">
                          {results.analysis?.executive_summary ? (
                            renderExecutiveSummaryReport(results.analysis.executive_summary)
                          ) : (
                            <>
                              <p>
                                This dataset contains{' '}
                                <span className="text-white font-medium">{(results.analysis.basic_stats?.total_rows ?? selectedDataset?.rows ?? 0).toLocaleString()}</span> rows
                                and <span className="text-white font-medium">{results.analysis.basic_stats?.total_columns ?? selectedDataset?.columns ?? 0}</span> columns.
                                It includes{' '}
                                <span className="text-white font-medium">{results.analysis.basic_stats?.numerical_columns ?? 0}</span> numerical features
                                and <span className="text-white font-medium">{results.analysis.basic_stats?.categorical_columns ?? 0}</span> categorical features
                                {typeof results.analysis.basic_stats?.memory_usage_mb === 'number'
                                  ? (
                                    <> , with a total memory usage of <span className="text-white font-medium">{results.analysis.basic_stats.memory_usage_mb.toFixed(2)} MB</span>.</>
                                  )
                                  : '.'}
                              </p>

                              <p>
                                The overall data completeness is <span className="text-white font-medium">{results.analysis.data_quality?.completeness?.toFixed(1)}%</span>.
                                {results.analysis.data_quality?.completeness && results.analysis.data_quality.completeness < 95
                                  ? " Attention is required for missing values in some columns."
                                  : " The data is largely complete and ready for analysis."}
                                {" "}
                                Row uniqueness is <span className="text-white font-medium">{(results.analysis.data_quality?.row_uniqueness ?? results.analysis.data_quality?.uniqueness)?.toFixed(1)}%</span>
                                {" "}(percentage of distinct rows).
                              </p>

                              <p>
                                Our analysis detected <span className="text-white font-medium">{results.analysis.correlations?.strong_correlations?.length || 0}</span> strong correlations
                                between continuous numeric variables.
                                {' '}This summary is grounded in computed dataset statistics.
                              </p>
                            </>
                          )}
                        </div>
                    </div>
                </div>
            </div>
        )}
      </div>
    </div>
  );
};