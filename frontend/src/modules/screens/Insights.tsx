import React from 'react';
import { useDatasets } from '../state/DatasetsContext';
import { chatWithAssistant, ChatMessage } from '../services/ai';
import { useApp } from '../state/AppContext';
import { 
    Sparkles, 
    Send, 
    Trash2, 
    Key, 
    Database, 
    User, 
    Bot, 
    ExternalLink, 
    Save, 
    Eye, 
    EyeOff, 
    MessageSquare,
    Plus,
    History,
    ChevronRight,
    MessageSquarePlus,
    PanelLeftClose,
    PanelLeftOpen,
    BarChart2
} from 'lucide-react';
import toast from 'react-hot-toast';
import { aiGenerateCharts, AIGeneratedChartSuggestion, API_BASE } from '../services/api';

type ChatSession = {
    id: string;
    title: string;
    date: number;
    messages: ChatMessage[];
};

// Function to render formatted text with bold, italic, and bullet points
const renderFormattedText = (text: string) => {
	// Convert markdown-like formatting to HTML
	const formattedText = text
		// Bold text: **text** -> <strong>text</strong>
		.replace(/\*\*(.*?)\*\*/g, '<strong class="text-white font-semibold">$1</strong>')
		// Bullet points: * text -> <li>text</li>
		.replace(/^\*\s+(.*?)$/gm, '<li class="ml-4 list-disc marker:text-[#007acc]">$1</li>')
		// Wrap bullet points in ul tags
		.replace(/(<li.*?>.*?<\/li>)/g, '<ul class="my-2 space-y-1">$1</ul>')
		// Italic text: *text* -> <em>text</em> (after handling bullets)
		.replace(/\*(.*?)\*/g, '<em class="text-gray-300">$1</em>')
        // Code blocks
        .replace(/```([\s\S]*?)```/g, '<pre class="bg-[#1e1e1e] p-2 rounded border border-[#333] overflow-x-auto my-2 text-xs font-mono text-[#9cdcfe]">$1</pre>')
        // Inline code
        .replace(/`([^`]+)`/g, '<code class="bg-[#1e1e1e] px-1 py-0.5 rounded border border-[#333] text-xs font-mono text-[#ce9178]">$1</code>')
		// Reduce excessive line breaks to single breaks
		.replace(/\n\s*\n/g, '<br />')
		.replace(/\n/g, ' ');

	return <div dangerouslySetInnerHTML={{ __html: formattedText }} />;
};

export const Insights: React.FC = () => {
	const { previewFiltered, isLoading, datasets, selectedId, select } = useDatasets();
	
    // Session State
    const [sessions, setSessions] = React.useState<ChatSession[]>(() => {
        try {
            const savedSessions = localStorage.getItem('clarivo_chat_sessions');
            if (savedSessions) {
                return JSON.parse(savedSessions);
            }
            // Migration
            const oldHistory = localStorage.getItem('clarivo_chat_history');
            if (oldHistory) {
                const msgs = JSON.parse(oldHistory);
                if (msgs.length > 0) {
                    return [{
                        id: Date.now().toString(),
                        title: 'Previous Chat',
                        date: Date.now(),
                        messages: msgs
                    }];
                }
            }
            return [];
        } catch {
            return [];
        }
    });

    const [currentSessionId, setCurrentSessionId] = React.useState<string | null>(null);
    const [showSidebar, setShowSidebar] = React.useState(true);

    // Derived state for current messages
    const [messages, setMessages] = React.useState<ChatMessage[]>([]);
    const [input, setInput] = React.useState('');
    const [isSending, setIsSending] = React.useState(false);

    // Parse simple chart suggestions from assistant text.
    const parseChartSuggestions = (text: string) => {
        const lines = text.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
        const suggestions: Array<{ title: string; xColumn?: string; yColumn?: string; type?: string; description?: string; }> = [];

        for (let i = 0; i < lines.length; i++) {
            const line = lines[i];
            // Look for a line with X: ... · Y: ...
            if (/^X:\s*/i.test(line)) {
                // previous non-percent line is title
                const prev = (i > 0) ? lines[i-1] : 'Suggestion';
                const match = line.match(/X:\s*([^·]+)·?\s*Y:\s*(.+)/i);
                if (match) {
                    const x = match[1].trim();
                    const y = match[2].trim();
                    const title = prev;
                    // optional description next line
                    const desc = (i+1 < lines.length && !/^\d+%$/.test(lines[i+1])) ? lines[i+1] : undefined;
                    suggestions.push({ title, xColumn: x, yColumn: y, description: desc });
                }
            }
        }

        return suggestions;
    };

    const { requestChartFromSuggestion } = useApp();
    const [chartSuggestions, setChartSuggestions] = React.useState<AIGeneratedChartSuggestion[]>([]);
    const [isGeneratingCharts, setIsGeneratingCharts] = React.useState(false);

    // Check for pending prompt from sidebar
    React.useEffect(() => {
        const pending = localStorage.getItem('clarivo_pending_prompt');
        if (pending) {
            setInput(pending);
            localStorage.removeItem('clarivo_pending_prompt');
        }
    }, []);

    // Load messages when session changes
    React.useEffect(() => {
        if (currentSessionId) {
            const session = sessions.find(s => s.id === currentSessionId);
            if (session) {
                setMessages(session.messages);
            }
        } else {
            setMessages([]);
        }
    }, [currentSessionId]);

    // Save sessions
    React.useEffect(() => {
        localStorage.setItem('clarivo_chat_sessions', JSON.stringify(sessions));
    }, [sessions]);

    const messagesEndRef = React.useRef<HTMLDivElement>(null);
    const scrollToBottom = () => {
        messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
    };
    React.useEffect(scrollToBottom, [messages, isSending]);

    const createNewChat = () => {
        setCurrentSessionId(null);
        setMessages([]);
        setInput('');
    };

    const deleteSession = (e: React.MouseEvent, id: string) => {
        e.stopPropagation();
        const newSessions = sessions.filter(s => s.id !== id);
        setSessions(newSessions);
        if (currentSessionId === id) {
            setCurrentSessionId(null);
            setMessages([]);
        }
        toast.success('Chat deleted');
    };

	const sendMessage = React.useCallback(async () => {
		const trimmed = input.trim();
		if (!trimmed) return;

        let activeSessionId = currentSessionId;
        let currentMessages = messages;

        // If no active session, create one
        if (!activeSessionId) {
            const newId = Date.now().toString();
            const newSession: ChatSession = {
                id: newId,
                title: trimmed.slice(0, 30) + (trimmed.length > 30 ? '...' : ''),
                date: Date.now(),
                messages: []
            };
            setSessions(prev => [newSession, ...prev]);
            setCurrentSessionId(newId);
            activeSessionId = newId;
            // currentMessages is empty
        }

		const newMessages: ChatMessage[] = [...currentMessages, { role: 'user' as const, content: trimmed }];
		setMessages(newMessages);
        
        // Update session
        setSessions(prev => prev.map(s => s.id === activeSessionId ? { ...s, messages: newMessages } : s));

		setInput('');
		setIsSending(true);
		try {
			const reply = await chatWithAssistant(selectedId || null, newMessages, previewFiltered || undefined);
            const finalMessages = [...newMessages, reply];
			setMessages(finalMessages);
            setSessions(prev => prev.map(s => s.id === activeSessionId ? { ...s, messages: finalMessages } : s));
		} catch (e: any) {
            const errorMsg = { role: 'system' as const, content: e?.message || 'Failed to get response' };
			setMessages((prev) => [...prev, errorMsg]);
            setSessions(prev => prev.map(s => s.id === activeSessionId ? { ...s, messages: [...prev.find(ps => ps.id === activeSessionId)?.messages || [], errorMsg] } : s));
            toast.error('Failed to get response from AI');
		} finally {
			setIsSending(false);
		}
	}, [input, messages, previewFiltered, selectedId, currentSessionId, sessions]);

    const runNlToCharts = React.useCallback(async () => {
        const trimmed = input.trim();
        if (!trimmed) return;
        if (!selectedId) {
            toast.error('Select a dataset first.');
            return;
        }

        setIsGeneratingCharts(true);
        try {
            const resp = await aiGenerateCharts(selectedId, trimmed, 'auto-generate');
            const suggestions = Array.isArray(resp.suggestions) ? resp.suggestions : [];
            setChartSuggestions(suggestions);
            if (suggestions.length === 0) {
                toast('No chart suggestions could be generated for this question.');
            } else {
                toast.success(`Generated ${suggestions.length} chart suggestion${suggestions.length > 1 ? 's' : ''}.`);
            }
        } catch (e: any) {
            console.error('NL→Charts error', e);
            toast.error(e?.message || 'Failed to generate chart suggestions.');
        } finally {
            setIsGeneratingCharts(false);
        }
    }, [input, selectedId]);

    const selectedDataset = datasets.find(d => d.id === selectedId);

	return (
		<div className="h-full flex flex-col bg-[#1e1e1e] text-[#cccccc] font-sans overflow-hidden">
            {/* Header Row */}
            <div className="bg-[#121212] border-b border-[#333] p-2 shrink-0 flex items-center justify-between gap-4">
                <div className="flex items-center gap-4 overflow-x-auto no-scrollbar">
                    {/* Sidebar Toggle */}
                    <button
                        onClick={() => setShowSidebar(!showSidebar)}
                        className="shrink-0 p-2 rounded hover:bg-[#2a2d2e] text-[#969696] hover:text-[#cccccc] transition-colors"
                        title={showSidebar ? 'Hide Sidebar' : 'Show Sidebar'}
                    >
                        {showSidebar ? <PanelLeftClose size={16} /> : <PanelLeftOpen size={16} />}
                    </button>

                    <div className="h-6 w-px bg-[#333] shrink-0" />

                    {/* Dataset Selection */}
                    <div className="flex items-center gap-3 shrink-0">
                        <div className="flex items-center gap-2 text-xs font-bold text-[#cccccc] uppercase tracking-wider">
                            Dataset
                        </div>
                        <div className="relative">
                            <select
                                title="Select Dataset"
                                className="w-48 bg-[#1e1e1e] border border-[#3e3e42] rounded px-2 py-1.5 text-xs text-white focus:border-[#007acc] outline-none appearance-none cursor-pointer"
                                value={selectedId || ''}
                                onChange={(e) => select(e.target.value || null)}
                            >
                                <option value="" className="text-[#969696]">Select a dataset...</option>
                                {datasets.map(d => (
                                    <option key={d.id} value={d.id}>{d.name}</option>
                                ))}
                            </select>
                            <div className="absolute right-2 top-1/2 -translate-y-1/2 pointer-events-none">
                                <ChevronRight size={12} className="text-[#969696] rotate-90" />
                            </div>
                        </div>
                        {selectedDataset && (
                            <div className="flex items-center gap-2 px-2 py-1 bg-[#3fb950]/10 border border-[#3fb950]/20 rounded h-7" title="Ready to Analyze">
                                <div className="w-1.5 h-1.5 bg-[#3fb950] rounded-full animate-pulse"></div>
                            </div>
                        )}
                    </div>

                    <div className="h-6 w-px bg-[#333] shrink-0" />

                    {/* API Key */}
                    <ApiKeyControl />
                </div>
                
                <div className="flex items-center gap-3 shrink-0">
                    {/* User Profile (Compact) */}
                    {localStorage.getItem('clarivo_profile_name') && (
                        <div className="w-6 h-6 rounded bg-[#007acc] flex items-center justify-center text-white font-bold text-[10px]">
                            {localStorage.getItem('clarivo_profile_name')?.charAt(0).toUpperCase()}
                        </div>
                    )}
                </div>
            </div>

            {/* Main Content with Sidebar */}
            <div className="flex-1 flex flex-row overflow-hidden">
                {/* Sidebar */}
                {showSidebar && (
                    <div className="w-64 bg-[#121212] border-r border-[#333] flex flex-col shrink-0 transition-all">
                        <div className="p-3">
                            <button 
                                onClick={createNewChat}
                                className="w-full flex items-center gap-2 px-3 py-2 bg-[#252526] hover:bg-[#2a2d2e] border border-[#333] rounded text-sm text-white transition-colors"
                            >
                                <MessageSquarePlus size={16} className="text-[#007acc]" />
                                <span>New Chat</span>
                            </button>
                        </div>
                        
                        <div className="flex-1 overflow-y-auto custom-scrollbar px-3 pb-3 space-y-1">
                            <div className="text-[10px] font-bold text-[#6e6e6e] uppercase tracking-wider px-2 py-1">History</div>
                            {sessions.length === 0 ? (
                                <div className="text-xs text-[#6e6e6e] px-2 italic">No history yet</div>
                            ) : (
                                sessions.map(session => (
                                    <div 
                                        key={session.id}
                                        onClick={() => setCurrentSessionId(session.id)}
                                        className={`group flex items-center justify-between px-3 py-2 rounded cursor-pointer transition-colors ${
                                            currentSessionId === session.id 
                                                ? 'bg-[#37373d] text-white' 
                                                : 'text-[#969696] hover:bg-[#2a2d2e] hover:text-[#cccccc]'
                                        }`}
                                    >
                                        <div className="flex items-center gap-2 overflow-hidden">
                                            <MessageSquare size={14} className="shrink-0" />
                                            <span className="text-xs truncate">{session.title}</span>
                                        </div>
                                        <button 
                                            onClick={(e) => deleteSession(e, session.id)}
                                            className="opacity-0 group-hover:opacity-100 p-1 hover:text-red-400 transition-opacity"
                                            title="Delete Chat"
                                        >
                                            <Trash2 size={12} />
                                        </button>
                                    </div>
                                ))
                            )}
                        </div>
                    </div>
                )}

                {/* Chat + NL→Charts Area */}
                <div className="flex-1 flex flex-col bg-[#1e1e1e] relative min-h-0">
                    {/* Messages */}
                    <div className="flex-1 overflow-y-auto custom-scrollbar p-4 space-y-6">
                        {messages.length === 0 ? (
                            <div className="h-full flex flex-col items-center justify-center text-center opacity-50">
                                <div className="w-16 h-16 bg-[#252526] rounded-2xl flex items-center justify-center mb-4 border border-[#333]">
                                    <Sparkles size={32} className="text-[#007acc]" />
                                </div>
                                <h3 className="text-lg font-bold text-[#cccccc] mb-2">Start Analyzing</h3>
                                <p className="text-sm text-[#969696] max-w-xs mb-6">
                                    Select a dataset and ask questions to get AI-powered insights.
                                </p>
                                <div className="grid grid-cols-2 gap-2 w-full max-w-md">
                                    {[
                                        "What are the key trends?",
                                        "Summarize main findings",
                                        "Find outliers in data",
                                        "Correlations between columns"
                                    ].map((q, i) => (
                                        <button 
                                            key={i}
                                            onClick={() => setInput(q)}
                                            className="text-left px-3 py-2 rounded bg-[#252526] border border-[#3e3e42] hover:border-[#007acc] hover:bg-[#2a2d2e] transition-all group"
                                        >
                                            <span className="text-xs text-[#cccccc] group-hover:text-white transition-colors">{q}</span>
                                        </button>
                                    ))}
                                </div>
                            </div>
                        ) : (
                            <div className="max-w-3xl mx-auto space-y-6">
                                {messages.map((m, idx) => (
                                    <React.Fragment key={idx}>
                                        <div className={`flex items-start gap-4 ${m.role === 'user' ? 'flex-row-reverse' : 'flex-row'} animate-fadeIn`}>
                                            <div className={`w-8 h-8 rounded flex-shrink-0 flex items-center justify-center border ${
                                                m.role === 'user'
                                                    ? 'bg-[#007acc] border-[#007acc] text-white'
                                                    : 'bg-[#252526] border-[#333] text-[#007acc]'
                                            }`}>
                                                {m.role === 'user' ? <User size={16} /> : <Bot size={16} />}
                                            </div>

                                            <div className={`flex flex-col max-w-[85%] ${m.role === 'user' ? 'items-end' : 'items-start'}`}>
                                                <div className={`px-4 py-3 rounded text-sm leading-relaxed shadow-sm ${
                                                    m.role === 'user'
                                                        ? 'bg-[#007acc] text-white rounded-tr-none'
                                                        : 'bg-[#252526] border border-[#333] text-[#cccccc] rounded-tl-none'
                                                }`}>
                                                    {m.role === 'user' ? m.content : renderFormattedText(m.content)}
                                                </div>
                                                <span className="text-[10px] text-[#6e6e6e] mt-1 px-1 font-medium uppercase tracking-wider">
                                                    {m.role === 'user' ? 'You' : 'Clarivo AI'}
                                                </span>
                                            </div>
                                        </div>

                                        {/* If assistant message contains chart suggestions, render quick cards */}
                                        {m.role !== 'user' && (() => {
                                            const suggestions = parseChartSuggestions(m.content || '');
                                            if (!suggestions || suggestions.length === 0) return null;
                                            return (
                                                <div className="max-w-3xl mx-auto mt-3 grid grid-cols-1 gap-3">
                                                    {suggestions.map((s, sidx) => {
                                                        const inferType = () => {
                                                            const x = (s.xColumn || '').toLowerCase();
                                                            const y = (s.yColumn || '').toLowerCase();
                                                            if (x === 'index') return 'line';
                                                            if (y.includes('count') || y.includes('frequency')) return 'bar';
                                                            if (!isNaN(Number(x)) && !isNaN(Number(y))) return 'scatter';
                                                            return 'bar';
                                                        };
                                                        const suggestionPayload = { type: inferType(), title: s.title, xColumn: s.xColumn, yColumn: s.yColumn };
                                                        return (
                                                            <div key={sidx} className="flex items-center justify-between bg-[#252526] border border-[#333] rounded-lg px-4 py-3">
                                                                <div>
                                                                    <div className="text-sm font-semibold text-white">{s.title}</div>
                                                                    <div className="text-xs text-[#9aa2b2] mt-1">X: {s.xColumn} · Y: {s.yColumn}</div>
                                                                    {s.description && <div className="text-xs text-[#8f9398] mt-1">{s.description}</div>}
                                                                </div>
                                                                <div className="flex items-center gap-2">
                                                                    <button
                                                                        onClick={() => {
                                                                            requestChartFromSuggestion && requestChartFromSuggestion(suggestionPayload);
                                                                        }}
                                                                        className="px-3 py-1 rounded bg-indigo-600 hover:bg-indigo-700 text-white text-sm"
                                                                    >
                                                                        Visualize
                                                                    </button>
                                                                    <button
                                                                        onClick={() => setInput(`${s.title} — Visualize X:${s.xColumn} Y:${s.yColumn}`)}
                                                                        className="px-3 py-1 rounded border border-[#444] text-sm text-[#cfcfcf] hover:bg-[#2b2b2b]"
                                                                    >
                                                                        Insert
                                                                    </button>
                                                                </div>
                                                            </div>
                                                        );
                                                    })}
                                                </div>
                                            );
                                        })()}
                                </React.Fragment>
                                ))}
                                {isSending && (
                                    <div className="flex items-start gap-4 animate-fadeIn">
                                        <div className="w-8 h-8 rounded bg-[#252526] border border-[#333] flex items-center justify-center text-[#007acc]">
                                            <Bot size={16} />
                                        </div>
                                        <div className="bg-[#252526] border border-[#333] px-4 py-3 rounded rounded-tl-none flex items-center gap-2">
                                            <div className="flex space-x-1">
                                                <div className="w-1.5 h-1.5 bg-[#007acc] rounded-full animate-bounce"></div>
                                                <div className="w-1.5 h-1.5 bg-[#007acc] rounded-full animate-bounce [animation-delay:0.1s]"></div>
                                                <div className="w-1.5 h-1.5 bg-[#007acc] rounded-full animate-bounce [animation-delay:0.2s]"></div>
                                            </div>
                                            <span className="text-xs text-[#969696] font-medium">Thinking...</span>
                                        </div>
                                    </div>
                                )}
                                <div ref={messagesEndRef} />
                            </div>
                        )}
                    </div>
                    
                    {/* Input + Actions Area */}
                    <div className="p-4 bg-[#1e1e1e] border-t border-[#333]">
                        <div className="max-w-3xl mx-auto space-y-1.5">
                            <div className="relative">
                                <input
                                    className="w-full h-12 bg-[#252526] border border-[#3e3e42] rounded pl-4 pr-12 text-sm text-[#cccccc] placeholder-[#6e6e6e] focus:outline-none focus:border-[#007acc] focus:ring-1 focus:ring-[#007acc] transition-all shadow-sm"
                                    placeholder="Ask a question about your data..."
                                    value={input}
                                    onChange={(e) => setInput(e.target.value)}
                                    onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendMessage(); } }}
                                    disabled={isSending || isLoading}
                                />
                                <button
                                    className="absolute right-2 top-1/2 -translate-y-1/2 p-2 rounded hover:bg-[#3e3e42] text-[#007acc] disabled:opacity-50 disabled:hover:bg-transparent transition-colors"
                                    onClick={sendMessage}
                                    disabled={isSending || isLoading || !input.trim()}
                                    title="Send Message"
                                >
                                    <Send size={18} />
                                </button>
                            </div>

                            {/* Secondary row: NL→SQL / chart suggestions */}
                            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 text-[11px] text-[#6e6e6e] pt-1">
                                <div className="flex items-center gap-2">
                                    <button
                                        type="button"
                                        onClick={runNlToCharts}
                                        disabled={isGeneratingCharts || isLoading || !input.trim()}
                                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded border border-[#3e3e42] bg-[#252526] hover:bg-[#2f3133] text-[11px] text-[#e5e5e5] disabled:opacity-50 disabled:hover:bg-[#252526] transition-colors whitespace-nowrap"
                                        title="Use natural language to get chart suggestions for this dataset"
                                    >
                                        <BarChart2 size={12} className="text-[#60a5fa]" />
                                        <span>{isGeneratingCharts ? 'Generating charts…' : 'NL → Charts'}</span>
                                    </button>
                                <span className="text-[#6e6e6e] sm:text-right">
                                    Get lightweight NL-to-SQL-style chart suggestions from the same question.
                                </span>
                                </div>
                            </div>
                        </div>
                        <div className="text-center mt-2">
                            <p className="text-[10px] text-[#6e6e6e]">AI can make mistakes. Please verify important information.</p>
                        </div>
                    </div>
                </div>

                {/* Right-side panel for chart suggestions (when available) */}
                {chartSuggestions.length > 0 && (
                    <aside className="w-64 shrink-0 border-l border-[#333] bg-[#151515] flex flex-col">
                        <div className="px-3 py-3 border-b border-[#333] flex items-center justify-between">
                            <div className="flex items-center gap-2">
                                <BarChart2 size={14} className="text-[#60a5fa]" />
                                <span className="text-[11px] font-semibold uppercase tracking-wider text-[#9ca3af]">
                                    Chart Suggestions
                                </span>
                            </div>
                            <button
                                className="text-[#6e6e6e] hover:text-[#e5e5e5] text-xs"
                                onClick={() => setChartSuggestions([])}
                                title="Clear suggestions"
                            >
                                Clear
                            </button>
                        </div>
                        <div className="flex-1 overflow-y-auto custom-scrollbar p-3 space-y-2">
                            {chartSuggestions.map((s, idx) => (
                                <div
                                    key={idx}
                                    className="rounded-lg border border-[#333] bg-[#1e1e1e] px-3 py-2.5 text-xs text-[#e5e5e5] space-y-2"
                                >
                                    <div className="flex items-start justify-between gap-2">
                                        <div className="flex-1 min-w-0">
                                            <div className="font-semibold truncate text-white">
                                                {s.title || s.chart_type || 'Suggested chart'}
                                            </div>
                                            <div className="text-[10px] text-[#9ca3af] mt-1">
                                                {s.chart_type && <span className="inline-block mr-2 px-1.5 py-0.5 rounded bg-[#252526] border border-[#3e3e42]">{s.chart_type.toUpperCase()}</span>}
                                                {typeof s.confidence === 'number' && (
                                                    <span className="inline-block">
                                                        {(s.confidence * 100).toFixed(0)}% match
                                                    </span>
                                                )}
                                            </div>
                                        </div>
                                    </div>
                                    <div className="text-[10px] text-[#9ca3af] space-y-1">
                                        <div>
                                            {s.x_column && <span>📊 X: <strong className="text-white">{s.x_column}</strong></span>}
                                        </div>
                                        <div>
                                            {s.y_column && <span>📈 Y: <strong className="text-white">{s.y_column}</strong></span>}
                                        </div>
                                    </div>
                                    {s.reason && (
                                        <p className="text-[10px] text-[#9ca3af] line-clamp-2 italic border-l-2 border-[#3e3e42] pl-2">
                                            {s.reason}
                                        </p>
                                    )}
                                    <button
                                        onClick={() => {
                                            if (requestChartFromSuggestion && s.x_column && s.y_column) {
                                                requestChartFromSuggestion({
                                                    type: s.chart_type || 'bar',
                                                    title: s.title || 'Chart',
                                                    xColumn: s.x_column,
                                                    yColumn: s.y_column
                                                });
                                                toast.success(`Creating ${s.chart_type} chart...`);
                                            }
                                        }}
                                        className="w-full mt-2 px-2 py-1.5 rounded bg-[#007acc] hover:bg-[#005a9e] text-white text-[10px] font-semibold transition-colors disabled:opacity-50"
                                    >
                                        Generate Chart
                                    </button>
                                </div>
                            ))}
                        </div>
                    </aside>
                )}
            </div>
        </div>
    );
};

const ApiKeyControl: React.FC = () => {
    const [value, setValue] = React.useState<string>('');
	const [masked, setMasked] = React.useState(true);
	const [saved, setSaved] = React.useState(false);
    const [configured, setConfigured] = React.useState(false);

    React.useEffect(() => {
        let cancelled = false;
        (async () => {
            try {
                const resp = await fetch(`${API_BASE}/security/openrouter-key/status`);
                if (!resp.ok) return;
                const data = await resp.json();
                if (!cancelled) setConfigured(Boolean(data?.configured));
            } catch {
                // ignore
            }
        })();
        return () => {
            cancelled = true;
        };
    }, []);
	
    const save = async () => {
        try {
            const trimmed = value.trim();
            if (trimmed) {
                const resp = await fetch(`${API_BASE}/security/openrouter-key`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ api_key: trimmed })
                });
                if (!resp.ok) {
                    const text = await resp.text().catch(() => '');
                    throw new Error(text || 'Failed to store OpenRouter API key');
                }
                setConfigured(true);
                setValue('');
                toast.success('OpenRouter API Key stored');
            } else {
                const resp = await fetch(`${API_BASE}/security/openrouter-key`, { method: 'DELETE' });
                if (resp.ok) {
                    setConfigured(false);
                    toast.success('OpenRouter API Key removed');
                }
            }
            setSaved(true);
            setTimeout(() => setSaved(false), 2000);
        } catch (e: any) {
            toast.error(e?.message || 'Failed to update API key');
        }
    };
	
    const hasApiKey = configured;
	
	return (
		<div className="flex items-center gap-3 shrink-0">
            <div className="flex items-center gap-2 text-xs font-bold text-[#cccccc] uppercase tracking-wider shrink-0">
                OpenRouter API Key
            </div>
            
            <div className="relative">
                <input
                    type={masked ? 'password' : 'text'}
                    className="w-48 h-7 bg-[#1e1e1e] border border-[#3e3e42] rounded px-2 pr-8 text-xs text-[#cccccc] placeholder-[#6e6e6e] focus:border-[#007acc] outline-none transition-all"
                    placeholder={hasApiKey ? 'Configured (paste to update)...' : 'Paste OpenRouter key...'}
                    value={value}
                    onChange={(e) => setValue(e.target.value)}
                />
                <button 
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-[#969696] hover:text-[#cccccc] transition-colors" 
                    onClick={() => setMasked((m) => !m)}
                    title={masked ? 'Show API Key' : 'Hide API Key'}
                >
                    {masked ? <Eye size={12} /> : <EyeOff size={12} />}
                </button>
            </div>
            
            <button 
                className={`h-7 px-3 rounded text-[10px] font-bold uppercase tracking-wide transition-all flex items-center justify-center gap-1 ${
                    saved 
                        ? 'bg-[#3fb950] text-white' 
                        : 'bg-[#007acc] hover:bg-[#0062a3] text-white'
                }`}
                onClick={save}
            >
                {saved ? 'Saved' : 'Save Key'}
            </button>
            
            {hasApiKey && (
                <div className="flex items-center gap-1.5 px-2 py-1 bg-[#3fb950]/10 border border-[#3fb950]/20 rounded">
                    <div className="w-1.5 h-1.5 bg-[#3fb950] rounded-full"></div>
                    <span className="text-[10px] font-bold text-[#3fb950] uppercase tracking-wide">Active</span>
                </div>
            )}
		</div>
	);
};


