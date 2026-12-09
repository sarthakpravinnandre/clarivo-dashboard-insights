import React, { useState } from 'react';
import { UploadZone } from '../shared/UploadZone';
import { DiscoverDatasetsModal } from './DiscoverDatasetsModal';
import toast from 'react-hot-toast';
import {
  FiUploadCloud,
  FiLayers,
  FiActivity,
  FiPieChart,
  FiZap,
  FiCpu,
  FiLifeBuoy,
  FiSettings,
  FiFileText,
  FiShare2,
  FiSearch,
  FiDatabase
} from 'react-icons/fi';
import type { TabKey } from '../types/tabs';

type IconComponent = React.ComponentType<React.SVGProps<SVGSVGElement>>;

const ICONS = {
  upload: FiUploadCloud as IconComponent,
  layers: FiLayers as IconComponent,
  activity: FiActivity as IconComponent,
  pie: FiPieChart as IconComponent,
  spark: FiZap as IconComponent,
  cpu: FiCpu as IconComponent,
  help: FiLifeBuoy as IconComponent,
  settings: FiSettings as IconComponent,
  file: FiFileText as IconComponent,
  share: FiShare2 as IconComponent,
  search: FiSearch as IconComponent,
  database: FiDatabase as IconComponent
} as const;

type ActionDescriptor = {
  key: TabKey;
  label: string;
  description: string;
  icon: IconComponent;
};

type ActionSection = {
  title: string;
  items: ActionDescriptor[];
};

type CollapsedNavItem =
  | { type: 'upload'; id: 'upload'; icon: IconComponent; label: string }
  | { type: 'tab'; key: TabKey; icon: IconComponent; label: string };

const ACTION_SECTIONS: ActionSection[] = [
  {
    title: 'Data Workflows',
    items: [
      { key: 'view', label: 'Data Wrangler', description: '', icon: ICONS.layers },
      { key: 'edit', label: 'Edit Data', description: '', icon: ICONS.file },
      { key: 'cleaning', label: 'Smart Cleaning', description: '', icon: ICONS.activity }
    ]
  },
  {
    title: 'Analytics & AI',
    items: [
      { key: 'visualize', label: 'Visualization Studio', description: '', icon: ICONS.pie },
      { key: 'dashboard-insights', label: 'Dashboard Insights', description: '', icon: ICONS.activity },
      { key: 'insights', label: 'AI Insights', description: '', icon: ICONS.spark },
      { key: 'ai-auto', label: 'AI Auto Processor', description: '', icon: ICONS.cpu },
      { key: 'realtime', label: 'Real-Time Data', description: '', icon: ICONS.database }
    ]
  },
  {
    title: 'Support',
    items: [
      { key: 'help', label: 'Help Center', description: '', icon: ICONS.help },
      { key: 'settings', label: 'Workspace Settings', description: '', icon: ICONS.settings }
    ]
  }
];

const COLLAPSED_NAV: CollapsedNavItem[] = [
  { type: 'upload', id: 'upload', icon: ICONS.upload, label: 'Upload dataset' },
  { type: 'tab', key: 'view', icon: ICONS.layers, label: 'Data Wrangler' },
  { type: 'tab', key: 'edit', icon: ICONS.file, label: 'Edit Data' },
  { type: 'tab', key: 'cleaning', icon: ICONS.activity, label: 'Smart Cleaning' },
  { type: 'tab', key: 'visualize', icon: ICONS.pie, label: 'Visualization Studio' },
  { type: 'tab', key: 'dashboard-insights', icon: ICONS.activity, label: 'Dashboard Insights' },
  { type: 'tab', key: 'insights', icon: ICONS.spark, label: 'AI Insights' },
  { type: 'tab', key: 'ai-auto', icon: ICONS.cpu, label: 'AI Auto Processor' },
  { type: 'tab', key: 'realtime', icon: ICONS.database, label: 'Real-Time Data' },
  { type: 'tab', key: 'help', icon: ICONS.help, label: 'Help Center' },
  { type: 'tab', key: 'settings', icon: ICONS.settings, label: 'Workspace Settings' }
];

const friendlyNames: Record<TabKey, string> = {
  home: 'Home Dashboard',
  view: 'Data Wrangler',
  edit: 'Edit Data',
  visualize: 'Visualization Studio',
  'dashboard-insights': 'Dashboard Insights',
  insights: 'AI Insights',
  cleaning: 'Smart Cleaning',
  'ai-auto': 'AI Auto Processor',
  realtime: 'Real-Time Data',
  help: 'Help Center',
  settings: 'Workspace Settings'
};

type ActionsSidebarProps = {
  isCollapsed?: boolean;
  activeView: TabKey;
  onNavigate: (view: TabKey) => void;
};

export const ActionsSidebar: React.FC<ActionsSidebarProps> = ({ isCollapsed = false, activeView, onNavigate }) => {
  const [isUploadModalOpen, setIsUploadModalOpen] = useState(false);
  const [isDiscoverModalOpen, setIsDiscoverModalOpen] = useState(false);

  const handleAction = (viewName: TabKey) => {
    onNavigate(viewName);
    const label = friendlyNames[viewName] ?? viewName;
    toast.success(`Switched to ${label}`);
  };

  const handleCollapsedClick = (item: CollapsedNavItem) => {
    if (item.type === 'upload') {
      setIsUploadModalOpen(true);
      return;
    }
    handleAction(item.key);
  };

  const renderActionButton = (item: ActionDescriptor) => {
    const Icon = item.icon;
    const isActive = activeView === item.key;

    return (
      <button
        key={item.key}
        onClick={() => handleAction(item.key)}
        className={`flex w-full items-center justify-between rounded-lg border px-2.5 py-1.5 text-xs transition-colors ${
          isActive
            ? 'border-primary/60 bg-primary/10 text-white'
            : 'border-graphite-700 bg-graphite-900/60 text-text-main hover:border-primary/40'
        }`}
      >
        <span className="flex items-center gap-2.5 min-w-0">
          <span className={`flex h-7 w-7 items-center justify-center rounded-lg bg-graphite-800 ${isActive ? 'text-primary' : 'text-text-secondary'}`}>
            <Icon className="h-3.5 w-3.5" />
          </span>
          <span className="truncate text-xs font-semibold">{item.label}</span>
        </span>
      </button>
    );
  };

  const renderUploadModal = () => (
    isUploadModalOpen && (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
        <div className="w-full max-w-2xl overflow-hidden rounded-2xl border border-white/10 bg-[#141414] shadow-2xl">
          <div className="flex items-center justify-between border-b border-white/5 px-5 py-4">
            <div>
              <p className="text-[11px] uppercase tracking-[0.3em] text-gray-500">Upload</p>
              <h3 className="text-lg font-semibold text-white">Add a new dataset</h3>
            </div>
            <button
              onClick={() => setIsUploadModalOpen(false)}
              className="text-gray-400 transition-colors hover:text-white"
              aria-label="Close upload dialog"
            >
              ✕
            </button>
          </div>
          <div className="bg-[#101010] px-6 py-6">
            <UploadZone onUploadComplete={() => setIsUploadModalOpen(false)} />
          </div>
        </div>
      </div>
    )
  );

  if (isCollapsed) {
    return (
      <>
        <div className="flex h-full w-full flex-col items-center border-r border-graphite-700 bg-graphite-800 py-4 text-text-secondary">
          <div className="mb-5 flex h-9 w-9 items-center justify-center rounded-2xl bg-graphite-900 text-primary">
            <ICONS.activity className="h-4 w-4" />
          </div>
          <div className="flex-1 space-y-3">
            {COLLAPSED_NAV.map((item) => {
              const Icon = item.icon;
              const isActive = item.type === 'tab' && activeView === item.key;
              return (
                <button
                  key={item.type === 'upload' ? item.id : item.key}
                  onClick={() => handleCollapsedClick(item)}
                  className={`flex h-11 w-11 items-center justify-center rounded-2xl border border-transparent transition-colors ${
                    isActive ? 'border-primary bg-primary/10 text-primary' : 'hover:border-graphite-600 text-text-secondary'
                  }`}
                  title={item.label}
                  aria-label={item.label}
                >
                  <Icon className="h-5 w-5" />
                </button>
              );
            })}
            <button
              onClick={() => setIsDiscoverModalOpen(true)}
              className="flex h-11 w-11 items-center justify-center rounded-2xl border border-transparent transition-colors hover:border-graphite-600 text-text-secondary"
              title="Discover datasets"
              aria-label="Discover datasets"
            >
              <ICONS.search className="h-5 w-5" />
            </button>
          </div>
        </div>
        {renderUploadModal()}
        <DiscoverDatasetsModal isOpen={isDiscoverModalOpen} onClose={() => setIsDiscoverModalOpen(false)} />
      </>
    );
  }

  return (
    <>
      <div className="flex h-full flex-col border-r border-graphite-700 bg-graphite-800 text-text-main">
        <header className="border-b border-graphite-700 px-3 py-3">
          <p className="text-[9px] uppercase tracking-[0.35em] text-text-secondary">Actions</p>
          <h2 className="mt-0.5 text-lg font-semibold text-white">Workflow Console</h2>
        </header>

        <div className="flex-1 space-y-3 px-3 py-3">
          <section className="rounded-lg border border-graphite-700 bg-graphite-900/60 p-3">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-white truncate">Upload or discover datasets</p>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  onClick={() => setIsUploadModalOpen(true)}
                  className="flex h-9 w-9 items-center justify-center rounded-lg border border-graphite-600 text-text-secondary transition-colors hover:border-primary/60 hover:text-primary"
                  title="Launch uploader"
                  aria-label="Launch uploader"
                >
                  <ICONS.upload className="h-3.5 w-3.5" />
                </button>
                <button
                  onClick={() => setIsDiscoverModalOpen(true)}
                  className="flex h-9 w-9 items-center justify-center rounded-lg border border-graphite-600 text-text-secondary transition-colors hover:border-primary/60 hover:text-primary"
                  title="Discover datasets on device"
                  aria-label="Discover datasets on device"
                >
                  <ICONS.search className="h-3.5 w-3.5" />
                </button>
                <button
                  onClick={() => toast('Direct bucket sync is coming soon!')}
                  className="flex h-9 w-9 items-center justify-center rounded-lg border border-graphite-600 text-text-secondary transition-colors hover:border-primary/60 hover:text-primary"
                  title="Connect bucket"
                  aria-label="Connect bucket"
                >
                  <ICONS.share className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          </section>

          {ACTION_SECTIONS.map((section) => (
            <section key={section.title} className="space-y-1.5">
              <div className="flex items-center justify-between text-[9px] uppercase tracking-[0.35em] text-text-secondary">
                <span>{section.title}</span>
                <span className="h-px flex-1 ml-2 bg-graphite-700" />
              </div>
              <div className="space-y-1.5">
                {section.items.map(renderActionButton)}
              </div>
            </section>
          ))}
        </div>
      </div>
      {renderUploadModal()}
      <DiscoverDatasetsModal isOpen={isDiscoverModalOpen} onClose={() => setIsDiscoverModalOpen(false)} />
    </>
  );
};
