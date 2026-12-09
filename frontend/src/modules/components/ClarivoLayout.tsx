import React, { useState, useEffect } from 'react';
import { GlobalChrome } from './GlobalChrome';
import type { TabKey } from '../types/tabs';
import { CaretDoubleLeft, CaretDoubleRight, ArrowSquareOut } from '@phosphor-icons/react';

interface ClarivoLayoutProps {
    children: React.ReactNode;
    activeTab: TabKey;
    onTabChange: (tab: TabKey) => void;
    leftSidebar?: React.ReactNode;
    rightSidebar?: React.ReactNode;
}

export const ClarivoLayout: React.FC<ClarivoLayoutProps> = ({ 
    children, 
    activeTab, 
    onTabChange,
    leftSidebar,
    rightSidebar
}) => {
    const [leftCollapsed, setLeftCollapsed] = useState(false);
    const [rightCollapsed, setRightCollapsed] = useState(false);

    // Keyboard shortcuts for collapsing sidebars
    useEffect(() => {
        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.ctrlKey && e.key === '[') {
                e.preventDefault();
                setLeftCollapsed(prev => !prev);
            }
            if (e.ctrlKey && e.key === ']') {
                e.preventDefault();
                setRightCollapsed(prev => !prev);
            }
        };
        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, []);

    const enhancedLeftSidebar = leftSidebar && React.isValidElement(leftSidebar)
        ? React.cloneElement(leftSidebar as React.ReactElement<{ isCollapsed?: boolean }>, { isCollapsed: leftCollapsed })
        : leftSidebar;

    // Use CSS variables to drive the grid column widths for collapse behavior
    const layoutStyle = {
        // Narrow icon rail when collapsed - reduced from 260px to 240px normal, 50px collapsed
        '--sidebar-w': leftCollapsed ? '50px' : '240px',
        // Slim rail for collapsed right sidebar - reduced from 320px to 280px normal, 50px collapsed
        '--context-w': rightCollapsed ? '50px' : '280px'
    } as React.CSSProperties;

    return (
        <div
            className="app bg-[#121212] text-gray-100 overflow-hidden font-sans selection:bg-white selection:text-black"
            style={layoutStyle}
        >
            {/* Top Chrome / Header */}
            <header>
                <GlobalChrome activeTab={activeTab} onTabChange={onTabChange} />
            </header>

            {/* Left Sidebar */}
            {leftSidebar && (
                <aside className="sidebar border-r border-white/10 bg-[#121212] overflow-hidden flex flex-col">
                    <div className="flex-1 overflow-hidden">
                        {enhancedLeftSidebar ?? leftSidebar}
                    </div>
                    <button
                        onClick={() => setLeftCollapsed(prev => !prev)}
                        className="h-9 border-t border-white/10 flex items-center justify-center hover:bg-[#1E1E1E] text-gray-200 transition-colors"
                        title="Toggle Explorer (Ctrl+[)"
                    >
                        {leftCollapsed ? (
                            <CaretDoubleRight size={18} weight="duotone" />
                        ) : (
                            <CaretDoubleLeft size={18} weight="duotone" />
                        )}
                    </button>
                </aside>
            )}

            {/* Main Canvas */}
            <main className="main bg-[#121212] overflow-hidden flex flex-col">
                <div className="flex-1 overflow-auto bg-[#121212] scrollbar-thin scrollbar-thumb-gray-700 scrollbar-track-transparent">
                    {children}
                </div>
            </main>

            {/* Right Sidebar / Context */}
            {rightSidebar && (
                <aside className="context border-l border-white/10 bg-[#1E1E1E] overflow-hidden flex flex-col">
                    <div className="flex-1 overflow-hidden relative">
                        {/* When collapsed, dim the sidebar content and show a central expand affordance */}
                        <div
                            className={`absolute inset-0 transition-opacity duration-200 ${
                                rightCollapsed ? 'opacity-0 pointer-events-none' : 'opacity-100'
                            }`}
                        >
                            {rightSidebar}
                        </div>
                        {rightCollapsed && (
                            <div
                                className="relative z-10 flex flex-col items-center justify-start h-full gap-4 cursor-pointer pt-4"
                                onClick={() => setRightCollapsed(false)}
                                title="Expand Sidebar"
                            >
                                <div className="w-8 h-8 rounded-full bg-[#252525] border border-white/10 flex items-center justify-center text-white hover:bg-primary/20 hover:text-primary transition-colors">
                                    <ArrowSquareOut size={18} weight="duotone" />
                                </div>
                            </div>
                        )}
                    </div>
                    <button
                        onClick={() => setRightCollapsed(prev => !prev)}
                        className="h-9 border-t border-white/10 flex items-center justify-center hover:bg-[#252525] text-gray-200 transition-colors"
                        title="Toggle AI Assistant (Ctrl+])"
                    >
                        {rightCollapsed ? (
                            <CaretDoubleLeft size={18} weight="duotone" />
                        ) : (
                            <CaretDoubleRight size={18} weight="duotone" />
                        )}
                    </button>
                </aside>
            )}
        </div>
    );
};
