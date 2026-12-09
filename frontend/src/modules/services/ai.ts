export type GeminiInsights = {
    keyTrends?: string[];
    summaryStatistics?: string[];
    correlations?: string[];
    rawText?: string;
};

type Preview = {
    columns: string[];
    data: Array<Record<string, any>>;
    total_rows: number;
    showing_rows: number;
};

function buildPrompt(userPrompt: string, preview?: Preview): string {
    const base = `You are a data analyst. Produce concise, actionable insights.
Return JSON with keys: keyTrends (array of strings), summaryStatistics (array of strings), correlations (array of strings).
Avoid markdown. 3-5 bullets per section.`;
    if (!preview) return `${base}\n\nUser question: ${userPrompt}`;

    const sampleRows = (preview.data || []).slice(0, 20);
    const datasetContext = JSON.stringify({
        columns: preview.columns,
        sample: sampleRows,
        total_rows: preview.total_rows,
        showing_rows: preview.showing_rows,
    });
    return `${base}\n\nDataset context (JSON): ${datasetContext}\n\nUser question: ${userPrompt}`;
}

export async function generateInsightsWithGemini(userPrompt: string, preview?: Preview): Promise<GeminiInsights> {
    // Frontend must not call Gemini directly or handle API keys.
    // Keep a deterministic local fallback so the UI remains useful offline.
    return generateLocalInsights(userPrompt, preview);
}

// Simple local insights generator for offline/FAILED API scenarios.
export async function generateLocalInsights(userPrompt: string, preview?: Preview): Promise<GeminiInsights> {
    const sample = (preview?.data || []).slice(0, 500);
    const cols = preview?.columns || [];

    const keyTrends: string[] = [];
    const summaryStatistics: string[] = [];
    const correlations: string[] = [];

    // Basic summary
    summaryStatistics.push(`Columns: ${cols.length}`);
    summaryStatistics.push(`Sample rows: ${sample.length}`);

    // helpers
    const numericStats = (arr: number[]) => {
        const n = arr.length;
        if (n === 0) return null;
        const sorted = [...arr].sort((a, b) => a - b);
        const sum = arr.reduce((a, b) => a + b, 0);
        const mean = sum / n;
        const q = (p: number) => {
            const idx = (n - 1) * p;
            const lo = Math.floor(idx);
            const hi = Math.ceil(idx);
            if (lo === hi) return sorted[lo];
            return sorted[lo] * (hi - idx) + sorted[hi] * (idx - lo);
        };
        const median = q(0.5);
        const q1 = q(0.25);
        const q3 = q(0.75);
        const min = sorted[0];
        const max = sorted[sorted.length - 1];
        const zeros = arr.filter(x => x === 0).length;
        const sd = Math.sqrt(arr.reduce((s, v) => s + Math.pow(v - mean, 2), 0) / n);
        return { n, mean, median, q1, q3, min, max, zeros, sd };
    };

    cols.forEach((col) => {
        const valsAll = sample.map(r => r?.[col]).filter(v => v != null);
        if (valsAll.length === 0) return;

        // numeric
        const nums = valsAll.filter(v => typeof v === 'number') as number[];
        if (nums.length > 0) {
            const s = numericStats(nums)!;
            const percentZeros = Math.round((s.zeros / s.n) * 100);
            keyTrends.push(`${col}: mean ${s.mean.toFixed(2)}, median ${Number.isFinite(s.median) ? s.median.toFixed(2) : '—'}, range ${s.min}–${s.max}`);
            // suggestions for anomalies
            if (percentZeros > 5) keyTrends.push(`${col}: ${percentZeros}% zeros — check for missing or placeholder values`);
            if (s.min === 0 && col.toLowerCase().includes('latitude') || col.toLowerCase().includes('longitude')) {
                keyTrends.push(`${col}: contains 0 values — verify coordinates and missing data`);
            }
            return;
        }

        // categorical
        const strs = valsAll.map(v => String(v));
        const map = new Map<string, number>();
        strs.forEach(v => map.set(v, (map.get(v) || 0) + 1));
        const top = Array.from(map.entries()).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([v, c]) => `${v} (${c})`);
        if (top.length > 0) {
            keyTrends.push(`${col}: top values ${top.join(', ')}`);
        }
    });

    // Column-level suggestions: detect index-like or id columns
    cols.forEach((col) => {
        if (/^unnamed|^id$|_id$|index/i.test(col)) {
            keyTrends.push(`${col} looks like an index/ID column — consider dropping if not needed for analysis`);
        }
    });

    if (keyTrends.length === 0) keyTrends.push('No immediate highlights detected in the sample.');

    // keep results concise
    const trimmedKeyTrends = keyTrends.slice(0, 10);

    return {
        keyTrends: trimmedKeyTrends,
        summaryStatistics: summaryStatistics.slice(0, 5),
        correlations,
        rawText: `Local fallback insights generated for prompt: ${userPrompt}`
    };
}

export type ChatMessage = { role: 'user' | 'model' | 'system'; content: string };

// Route chat through backend to avoid surfacing raw Gemini errors to the UI
import { chatWithDataset } from '../services/api';

export async function chatWithAssistant(datasetId: string | null, messages: ChatMessage[], preview?: Preview): Promise<ChatMessage> {
    if (!datasetId) {
        return { role: 'system', content: 'Select a dataset first.' };
    }
    
    // Get the last user message (current question)
    const lastUser = [...messages].reverse().find(m => m.role === 'user');
    if (!lastUser) return { role: 'system', content: 'No question found.' };

    // Construct conversation history (last 6 messages, excluding the very last one which is the current question)
    // We want to give the AI context of what was just discussed.
    const historyMessages = messages.slice(0, -1).slice(-6); 
    const historyContext = historyMessages.length > 0 
        ? `\n\nPREVIOUS CONVERSATION:\n${historyMessages.map(m => `${m.role === 'user' ? 'User' : 'Assistant'}: ${m.content}`).join('\n')}`
        : '';

    const base = lastUser.content;
    const context = preview ? `\n\nDATASET CONTEXT: ${JSON.stringify({ columns: preview.columns, sample: (preview.data||[]).slice(0,10) }).slice(0, 20000)}` : '';
    
    // Combine everything into the prompt
    const fullQuery = `${base}${historyContext}${context}`;
    
    try {
        const resp = await chatWithDataset(datasetId, fullQuery);
        return { role: 'model', content: resp.response || 'No response' };
    } catch (e: any) {
        return { role: 'system', content: e?.message || 'Backend unavailable. Please try again.' };
    }
}


