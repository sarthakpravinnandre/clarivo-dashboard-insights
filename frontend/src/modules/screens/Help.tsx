import React from 'react';
import { 
    FiHelpCircle, 
    FiPlay, 
    FiFileText, 
    FiMessageSquare, 
    FiAlertTriangle, 
    FiCommand, 
    FiShield,
    FiPhone,
    FiTool,
    FiPieChart,
    FiDownload
} from 'react-icons/fi';

type IconComponent = React.ComponentType<React.SVGProps<SVGSVGElement>>;

const ICONS = {
    Help: FiHelpCircle as IconComponent,
    Play: FiPlay as IconComponent,
    File: FiFileText as IconComponent,
    Message: FiMessageSquare as IconComponent,
    Alert: FiAlertTriangle as IconComponent,
    Command: FiCommand as IconComponent,
    Shield: FiShield as IconComponent,
    Phone: FiPhone as IconComponent,
    Tool: FiTool as IconComponent,
    Chart: FiPieChart as IconComponent,
    Download: FiDownload as IconComponent
};

export const Help: React.FC = () => {
    return (
        <div className="h-full flex flex-col bg-graphite-800 p-6 text-text-main overflow-hidden">
            {/* Header */}
            <div className="flex-none mb-6">
                <div className="flex items-center gap-4">
                    <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary/10 text-primary">
                        <ICONS.Help className="h-5 w-5" />
                    </div>
                    <div>
                        <h2 className="text-xl font-bold text-white">Help & Guide</h2>
                        <p className="text-sm text-text-secondary">
                            Quick tips to get productive with Clarivo.
                        </p>
                    </div>
                </div>
            </div>

            {/* Content Grid */}
            <div className="flex-1 min-h-0 overflow-y-auto pr-2 custom-scrollbar">
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 pb-6">
                    
                    {/* Getting Started */}
                    <div className="rounded-xl border border-graphite-700 bg-graphite-900 p-5 transition-colors hover:border-graphite-600">
                        <div className="mb-3 flex items-center gap-2">
                            <ICONS.Play className="h-4 w-4 text-primary" />
                            <h3 className="font-semibold text-white">Getting started</h3>
                        </div>
                        <ol className="list-decimal list-inside space-y-1.5 text-xs text-text-secondary">
                            <li>Upload your dataset in CSV, Excel, or JSON.</li>
                            <li>Open <span className="font-medium text-white">View</span> to preview data.</li>
                            <li>Use <span className="font-medium text-white">Visualize</span> for charts.</li>
                            <li>Ask questions in <span className="font-medium text-white">Insights</span> chat.</li>
                        </ol>
                    </div>

                    {/* Supported Formats */}
                    <div className="rounded-xl border border-graphite-700 bg-graphite-900 p-5 transition-colors hover:border-graphite-600">
                        <div className="mb-3 flex items-center gap-2">
                            <ICONS.File className="h-4 w-4 text-blue-400" />
                            <h3 className="font-semibold text-white">Supported formats</h3>
                        </div>
                        <ul className="space-y-1.5 text-xs text-text-secondary">
                            <li className="flex items-center gap-2">
                                <span className="rounded bg-graphite-800 px-1.5 py-0.5 font-mono text-white">CSV</span> .csv
                            </li>
                            <li className="flex items-center gap-2">
                                <span className="rounded bg-graphite-800 px-1.5 py-0.5 font-mono text-white">Excel</span> .xls, .xlsx
                            </li>
                            <li className="flex items-center gap-2">
                                <span className="rounded bg-graphite-800 px-1.5 py-0.5 font-mono text-white">JSON</span> .json
                            </li>
                        </ul>
                    </div>

                    {/* AI Chat Tips */}
                    <div className="rounded-xl border border-graphite-700 bg-graphite-900 p-5 transition-colors hover:border-graphite-600">
                        <div className="mb-3 flex items-center gap-2">
                            <ICONS.Message className="h-4 w-4 text-purple-400" />
                            <h3 className="font-semibold text-white">AI chat tips</h3>
                        </div>
                        <ul className="space-y-2 text-xs text-text-secondary">
                            <li>
                                <span className="font-medium text-white">Be specific:</span> "Top 5 by count"
                            </li>
                            <li>
                                <span className="font-medium text-white">Reference cols:</span> "Analyze X by Y"
                            </li>
                            <li>
                                <span className="font-medium text-white">Filter:</span> "Only for status=Active"
                            </li>
                        </ul>
                    </div>

                    {/* Smart Cleaning */}
                    <div className="rounded-xl border border-graphite-700 bg-graphite-900 p-5 transition-colors hover:border-graphite-600">
                        <div className="mb-3 flex items-center gap-2">
                            <ICONS.Tool className="h-4 w-4 text-green-400" />
                            <h3 className="font-semibold text-white">Smart Cleaning</h3>
                        </div>
                        <p className="text-xs text-text-secondary mb-2">
                            Automatically detect and fix data quality issues.
                        </p>
                        <ul className="list-disc list-inside space-y-1.5 text-xs text-text-secondary">
                            <li>Remove duplicates & empty rows.</li>
                            <li>Standardize date formats.</li>
                            <li>Fill missing values (mean/mode).</li>
                        </ul>
                    </div>

                    {/* Visualization Tips */}
                    <div className="rounded-xl border border-graphite-700 bg-graphite-900 p-5 transition-colors hover:border-graphite-600">
                        <div className="mb-3 flex items-center gap-2">
                            <ICONS.Chart className="h-4 w-4 text-pink-400" />
                            <h3 className="font-semibold text-white">Visualization</h3>
                        </div>
                        <ul className="space-y-1.5 text-xs text-text-secondary">
                            <li><span className="font-medium text-white">Bar:</span> Comparing categories.</li>
                            <li><span className="font-medium text-white">Line:</span> Trends over time.</li>
                            <li><span className="font-medium text-white">Scatter:</span> Relationships (X vs Y).</li>
                            <li><span className="font-medium text-white">Heatmap:</span> Correlation matrix.</li>
                        </ul>
                    </div>

                    {/* Export & Share */}
                    <div className="rounded-xl border border-graphite-700 bg-graphite-900 p-5 transition-colors hover:border-graphite-600">
                        <div className="mb-3 flex items-center gap-2">
                            <ICONS.Download className="h-4 w-4 text-cyan-400" />
                            <h3 className="font-semibold text-white">Export & Share</h3>
                        </div>
                        <ul className="list-disc list-inside space-y-1.5 text-xs text-text-secondary">
                            <li>Download cleaned CSV/Excel.</li>
                            <li>Export charts as PNG/JPG.</li>
                            <li>Generate PDF reports in <span className="text-white">AI Auto Processor</span>.</li>
                        </ul>
                    </div>

                    {/* Troubleshooting */}
                    <div className="rounded-xl border border-graphite-700 bg-graphite-900 p-5 transition-colors hover:border-graphite-600">
                        <div className="mb-3 flex items-center gap-2">
                            <ICONS.Alert className="h-4 w-4 text-yellow-400" />
                            <h3 className="font-semibold text-white">Troubleshooting</h3>
                        </div>
                        <ul className="list-disc list-inside space-y-1.5 text-xs text-text-secondary">
                            <li>Missing API key? Check <span className="text-white">Settings</span>.</li>
                            <li>File rejected? Check extension.</li>
                            <li>Large files? Use Visualize for summaries.</li>
                            <li>Connection issues? Test in Settings.</li>
                        </ul>
                    </div>

                    {/* Keyboard Shortcuts */}
                    <div className="rounded-xl border border-graphite-700 bg-graphite-900 p-5">
                        <div className="mb-3 flex items-center gap-2">
                            <ICONS.Command className="h-4 w-4 text-gray-400" />
                            <h3 className="font-semibold text-white">Shortcuts</h3>
                        </div>
                        <div className="space-y-2 text-xs">
                            <div className="flex items-center justify-between rounded bg-graphite-800 px-2 py-1.5">
                                <span className="text-text-secondary">Send</span>
                                <kbd className="rounded border border-graphite-600 bg-graphite-700 px-1.5 font-mono text-white">Enter</kbd>
                            </div>
                            <div className="flex items-center justify-between rounded bg-graphite-800 px-2 py-1.5">
                                <span className="text-text-secondary">New line</span>
                                <kbd className="rounded border border-graphite-600 bg-graphite-700 px-1.5 font-mono text-white">Shift+Enter</kbd>
                            </div>
                        </div>
                    </div>

                    {/* Workspace & Documentation */}
                    <div className="rounded-xl border border-primary/30 bg-gradient-to-br from-primary/10 to-graphite-900 p-5">
                        <div className="mb-3 flex items-center gap-2">
                            <ICONS.File className="h-4 w-4 text-primary" />
                            <h3 className="font-semibold text-white">Local-First Analytics</h3>
                        </div>
                        <p className="mb-3 text-xs text-text-secondary">
                            All datasets, visualizations, and AI-powered dashboard insights run locally on your machine with full data privacy.
                        </p>
                        <div className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-graphite-800 border border-graphite-600 px-3 py-2 text-xs font-semibold text-gray-200">
                            <ICONS.Shield className="h-3 w-3 text-primary" />
                            Clarivo Analytics Workspace
                        </div>
                    </div>

                    {/* Privacy Footer - Spans full width on larger screens */}
                    <div className="md:col-span-2 lg:col-span-3 rounded-xl border border-graphite-700 bg-graphite-900/50 p-4">
                        <div className="mb-2 flex items-center gap-2 text-text-secondary">
                            <ICONS.Shield className="h-3 w-3" />
                            <h3 className="text-xs font-semibold uppercase tracking-wider">AI & Privacy</h3>
                        </div>
                        <p className="text-xs leading-relaxed text-text-muted">
                            Your data is processed locally. When a Gemini API key is provided and you are online,
                            small contextual samples may be sent to Google Gemini strictly to generate insights.
                            No full datasets are uploaded. Remove the key to keep processing local.
                        </p>
                    </div>
                </div>
            </div>
        </div>
    );
};


