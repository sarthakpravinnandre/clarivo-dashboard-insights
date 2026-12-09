import React from 'react';
import type { TabKey } from '../types/tabs';

interface GlobalChromeProps {
    activeTab: TabKey;
    onTabChange: (tab: TabKey) => void;
}

const CHROME_TABS: Array<{ label: string; key: TabKey }> = [
    { label: 'Home', key: 'home' },
    { label: 'View', key: 'view' },
    { label: 'Visualize', key: 'visualize' },
    { label: 'Dashboard Insights', key: 'dashboard-insights' },
    { label: 'Insights', key: 'insights' },
    { label: 'AI-Auto', key: 'ai-auto' }
];

export const GlobalChrome: React.FC<GlobalChromeProps> = ({ activeTab, onTabChange }) => {
    return (
        <div className="h-7 bg-[#121212] border-b border-white/5 flex items-center px-4 justify-between select-none shrink-0 z-50">
            <div className="flex items-center gap-3">
                <div className="flex items-center gap-1.5 text-white font-bold text-xs tracking-tight">
                    <div className="w-3.5 h-3.5 rounded bg-[#252525] border border-white/10 flex items-center justify-center text-white text-[8px]">C</div>
                    <span className="text-white text-xs">Clarivo</span>
                </div>
                
                {/* Navigation Tabs - Minimal */}
                <div className="flex items-center gap-0.5 ml-6">
                    {CHROME_TABS.map(({ label, key }) => (
                            <button
                                key={key}
                                onClick={() => onTabChange(key)}
                                className={`px-2 py-0 text-xs rounded transition-all duration-200 ${
                                    activeTab === key 
                                        ? 'text-black bg-white font-medium' 
                                        : 'text-gray-400'
                                }`}
                            >
                                {label}
                            </button>
                        ))}
                </div>
            </div>

            <div className="flex items-center gap-2">
                <div className="flex items-center gap-1 px-2 py-0 rounded border border-white/10 bg-[#1E1E1E]">
                    <div className="w-1 h-1 rounded-full bg-white"></div>
                    <span className="text-[9px] text-gray-400 font-mono">DuckDB Active</span>
                </div>
            </div>
        </div>
    );
};
