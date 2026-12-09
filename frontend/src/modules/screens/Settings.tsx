import React from 'react';
import toast from 'react-hot-toast';
import { API_BASE } from '../services/api';
import RealTimeDataPanel from '../components/RealTimeDataPanel';
import {
    FiUser,
    FiSettings,
    FiCpu,
    FiDatabase,
    FiSave,
    FiTrash2,
    FiEye,
    FiEyeOff,
    FiUpload,
    FiX,
    FiCheck,
    FiMoon,
    FiBell
} from 'react-icons/fi';

type IconComponent = React.ComponentType<React.SVGProps<SVGSVGElement>>;

const ICONS = {
    User: FiUser as IconComponent,
    Settings: FiSettings as IconComponent,
    Cpu: FiCpu as IconComponent,
    Database: FiDatabase as IconComponent,
    Save: FiSave as IconComponent,
    Trash: FiTrash2 as IconComponent,
    Eye: FiEye as IconComponent,
    EyeOff: FiEyeOff as IconComponent,
    Upload: FiUpload as IconComponent,
    X: FiX as IconComponent,
    Check: FiCheck as IconComponent,
    Moon: FiMoon as IconComponent,
    Bell: FiBell as IconComponent
};

export const Settings: React.FC = () => {
    const [name, setName] = React.useState<string>(() => {
        try { return localStorage.getItem('clarivo_profile_name') || ''; } catch { return ''; }
    });
    const [avatar, setAvatar] = React.useState<string | null>(() => {
        try { return localStorage.getItem('clarivo_profile_avatar'); } catch { return null; }
    });
    const [email, setEmail] = React.useState<string>(() => {
        try { return localStorage.getItem('clarivo_profile_email') || ''; } catch { return ''; }
    });
    const [organization, setOrganization] = React.useState<string>(() => {
        try { return localStorage.getItem('clarivo_profile_org') || ''; } catch { return ''; }
    });
    const [showTips, setShowTips] = React.useState<boolean>(() => {
        try { return (localStorage.getItem('clarivo_show_tips') ?? 'true') === 'true'; } catch { return true; }
    });
    const [previewLimit, setPreviewLimit] = React.useState<number>(() => {
        try { return parseInt(localStorage.getItem('clarivo_preview_limit') || '500', 10); } catch { return 500; }
    });
    // Gemini API key (never stored in frontend; sent to backend credential store)
    const [apiKey, setApiKey] = React.useState<string>('');
    const [maskKey, setMaskKey] = React.useState<boolean>(true);
    
    // New Mock Settings
    const [theme, setTheme] = React.useState('dark');
    const [notifications, setNotifications] = React.useState(true);

    const fileInput = React.useRef<HTMLInputElement | null>(null);

    const save = async () => {
        try {
            localStorage.setItem('clarivo_profile_name', name.trim());
            if (avatar) localStorage.setItem('clarivo_profile_avatar', avatar);
            localStorage.setItem('clarivo_profile_email', email.trim());
            localStorage.setItem('clarivo_profile_org', organization.trim());
            localStorage.setItem('clarivo_show_tips', String(showTips));
            localStorage.setItem('clarivo_preview_limit', String(previewLimit || 500));
            toast.success('Settings saved successfully');

            const trimmed = apiKey.trim();
            if (trimmed) {
                const resp = await fetch(`${API_BASE}/security/gemini-key`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ api_key: trimmed })
                });
                if (!resp.ok) {
                    const text = await resp.text().catch(() => '');
                    throw new Error(text || 'Failed to store Gemini API key');
                }
                toast.success('Gemini API key stored securely');
                setApiKey('');
            }
        } catch {
            toast.error('Failed to save settings');
        }
    };

    const clearLocalData = () => {
        if (!window.confirm('Are you sure? This will reset all settings and clear your profile data.')) return;
        try {
            Object.keys(localStorage)
                .filter(k => k.startsWith('clarivo_'))
                .forEach(k => localStorage.removeItem(k));
            setName('');
            setAvatar(null);
            setEmail('');
            setOrganization('');
            setShowTips(true);
            setPreviewLimit(500);
            setApiKey('');
            toast.success('Local data cleared');
        } catch {
            toast.error('Failed to clear data');
        }
    };

    const onPickFile = () => fileInput.current?.click();
    const onFile = (e: React.ChangeEvent<HTMLInputElement>) => {
        const f = e.target.files?.[0];
        if (!f) return;
        const reader = new FileReader();
        reader.onload = () => {
            setAvatar(reader.result as string);
        };
        reader.readAsDataURL(f);
    };

    return (
        <div className="h-full flex flex-col bg-graphite-800 p-6 text-text-main overflow-hidden">
            {/* Header */}
            <div className="flex-none mb-4">
                <div className="flex items-center justify-between">
                    <div className="flex items-center gap-4">
                        <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary/10 text-primary">
                            <ICONS.Settings className="h-5 w-5" />
                        </div>
                        <div>
                            <h2 className="text-xl font-bold text-white">Settings</h2>
                            <p className="text-sm text-text-secondary">
                                Manage your profile, preferences, and AI configurations.
                            </p>
                        </div>
                    </div>
                    <button 
                        onClick={save}
                        className="flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-bold text-black transition-colors hover:bg-primary/90"
                    >
                        <ICONS.Save className="h-4 w-4" />
                        Save Changes
                    </button>
                </div>
            </div>

            {/* Content Grid - Fixed Height */}
            <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-2 gap-4 overflow-y-auto pr-2 custom-scrollbar">
                
                {/* Left Column */}
                <div className="space-y-4">
                    {/* Profile Section */}
                    <section className="rounded-xl border border-graphite-700 bg-graphite-900 p-5">
                        <div className="mb-4 flex items-center gap-3 border-b border-graphite-700 pb-3">
                            <ICONS.User className="h-4 w-4 text-blue-400" />
                            <h3 className="font-semibold text-white">Profile & Identity</h3>
                        </div>
                        
                        <div className="flex gap-6">
                            {/* Avatar */}
                            <div className="flex flex-col items-center gap-2">
                                <div className="relative h-20 w-20 overflow-hidden rounded-full border-2 border-graphite-700 bg-graphite-800">
                                    {avatar ? (
                                        <img src={avatar} alt="Avatar" className="h-full w-full object-cover" />
                                    ) : (
                                        <div className="flex h-full w-full items-center justify-center text-text-secondary">
                                            <ICONS.User className="h-8 w-8" />
                                        </div>
                                    )}
                                    <button 
                                        onClick={onPickFile}
                                        className="absolute bottom-0 left-0 right-0 bg-black/60 py-1 text-[10px] text-white backdrop-blur-sm hover:bg-black/80"
                                    >
                                        Change
                                    </button>
                                </div>
                                <input ref={fileInput} type="file" accept="image/*" className="hidden" onChange={onFile} title="Upload avatar" />
                                {avatar && (
                                    <button 
                                        onClick={() => setAvatar(null)}
                                        className="text-[10px] text-red-400 hover:text-red-300"
                                    >
                                        Remove
                                    </button>
                                )}
                            </div>

                            {/* Fields */}
                            <div className="flex-1 space-y-3">
                                <div className="space-y-1">
                                    <label className="text-[10px] font-medium text-text-secondary uppercase tracking-wider">Display Name</label>
                                    <input
                                        className="w-full rounded-lg border border-graphite-700 bg-graphite-800 px-3 py-1.5 text-sm text-white focus:border-primary focus:outline-none"
                                        value={name}
                                        onChange={(e) => setName(e.target.value)}
                                        placeholder="e.g. Alex Chen"
                                    />
                                </div>
                                <div className="space-y-1">
                                    <label className="text-[10px] font-medium text-text-secondary uppercase tracking-wider">Email Address</label>
                                    <input
                                        className="w-full rounded-lg border border-graphite-700 bg-graphite-800 px-3 py-1.5 text-sm text-white focus:border-primary focus:outline-none"
                                        type="email"
                                        value={email}
                                        onChange={(e) => setEmail(e.target.value)}
                                        placeholder="e.g. alex@company.com"
                                    />
                                </div>
                                <div className="space-y-1">
                                    <label className="text-[10px] font-medium text-text-secondary uppercase tracking-wider">Organization</label>
                                    <input
                                        className="w-full rounded-lg border border-graphite-700 bg-graphite-800 px-3 py-1.5 text-sm text-white focus:border-primary focus:outline-none"
                                        value={organization}
                                        onChange={(e) => setOrganization(e.target.value)}
                                        placeholder="e.g. Data Science Institute"
                                    />
                                </div>
                            </div>
                        </div>
                    </section>

                    {/* Data Management */}
                    <section className="rounded-xl border border-red-900/30 bg-graphite-900 p-5">
                        <div className="mb-4 flex items-center gap-3 border-b border-graphite-700 pb-3">
                            <ICONS.Database className="h-4 w-4 text-red-400" />
                            <h3 className="font-semibold text-white">Data Management</h3>
                        </div>
                        
                        <div className="flex items-center justify-between">
                            <div>
                                <h4 className="text-sm font-medium text-white">Clear Local Data</h4>
                                <p className="text-xs text-text-secondary mt-0.5">
                                    Remove all locally stored settings and cache.
                                </p>
                            </div>
                            <button 
                                onClick={clearLocalData}
                                className="flex items-center gap-2 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-1.5 text-xs font-medium text-red-400 transition-colors hover:bg-red-500/20"
                            >
                                <ICONS.Trash className="h-3 w-3" />
                                Clear Data
                            </button>
                        </div>
                    </section>
                </div>

                {/* Right Column */}
                <div className="space-y-4">
                    {/* AI Configuration */}
                    <section className="rounded-xl border border-graphite-700 bg-graphite-900 p-5">
                        <div className="mb-4 flex items-center gap-3 border-b border-graphite-700 pb-3">
                            <ICONS.Cpu className="h-4 w-4 text-purple-400" />
                            <h3 className="font-semibold text-white">AI Intelligence</h3>
                        </div>
                        
                        <div className="space-y-3">
                            <div className="space-y-1">
                                <label className="text-[10px] font-medium text-text-secondary uppercase tracking-wider">Gemini API Key</label>
                                <div className="flex gap-2">
                                    <div className="relative flex-1">
                                        <input
                                            type={maskKey ? 'password' : 'text'}
                                            className="w-full rounded-lg border border-graphite-700 bg-graphite-800 px-3 py-1.5 text-sm text-white focus:border-primary focus:outline-none pr-10"
                                            value={apiKey}
                                            onChange={(e) => setApiKey(e.target.value)}
                                            placeholder="Paste your Google Gemini API key here"
                                        />
                                        <button 
                                            onClick={() => setMaskKey(!maskKey)}
                                            className="absolute right-3 top-1/2 -translate-y-1/2 text-text-secondary hover:text-white"
                                        >
                                            {maskKey ? <ICONS.Eye className="h-4 w-4" /> : <ICONS.EyeOff className="h-4 w-4" />}
                                        </button>
                                    </div>
                                </div>
                                <p className="text-[10px] text-text-muted">
                                    Required for online Gemini features. Stored in the system credential store (backend).
                                </p>
                            </div>
                        </div>
                    </section>

                    {/* App Preferences */}
                    <section className="rounded-xl border border-graphite-700 bg-graphite-900 p-5">
                        <div className="mb-4 flex items-center gap-3 border-b border-graphite-700 pb-3">
                            <ICONS.Settings className="h-4 w-4 text-green-400" />
                            <h3 className="font-semibold text-white">Preferences</h3>
                        </div>
                        
                        <div className="grid grid-cols-2 gap-4">
                            <div className="space-y-3">
                                <div className="flex items-center justify-between rounded-lg border border-graphite-700 bg-graphite-800 p-2.5">
                                    <div className="flex items-center gap-2">
                                        <ICONS.Moon className="h-3 w-3 text-text-secondary" />
                                        <span className="text-xs text-white">Theme</span>
                                    </div>
                                    <select 
                                        value={theme}
                                        onChange={(e) => setTheme(e.target.value)}
                                        className="bg-transparent text-xs text-primary focus:outline-none"
                                        title="Select theme"
                                        aria-label="Select theme"
                                    >
                                        <option value="dark">Dark</option>
                                        <option value="light">Light</option>
                                        <option value="system">System</option>
                                    </select>
                                </div>

                                <div className="flex items-center justify-between rounded-lg border border-graphite-700 bg-graphite-800 p-2.5">
                                    <div className="flex items-center gap-2">
                                        <ICONS.Bell className="h-3 w-3 text-text-secondary" />
                                        <span className="text-xs text-white">Notifications</span>
                                    </div>
                                    <button 
                                        onClick={() => setNotifications(!notifications)}
                                        className={`relative h-4 w-8 rounded-full transition-colors ${notifications ? 'bg-primary' : 'bg-graphite-600'}`}
                                        title="Toggle notifications"
                                        aria-label="Toggle notifications"
                                    >
                                        <span className={`absolute top-0.5 left-0.5 h-3 w-3 rounded-full bg-black transition-transform ${notifications ? 'translate-x-4' : 'translate-x-0'}`} />
                                    </button>
                                </div>
                            </div>

                            <div className="space-y-3">
                                <div className="space-y-1">
                                    <label className="text-[10px] font-medium text-text-secondary uppercase tracking-wider">Preview Limit</label>
                                    <input
                                        type="number"
                                        min={50}
                                        max={5000}
                                        step={50}
                                        className="w-full rounded-lg border border-graphite-700 bg-graphite-800 px-3 py-1.5 text-sm text-white focus:border-primary focus:outline-none"
                                        value={previewLimit}
                                        onChange={(e) => setPreviewLimit(parseInt(e.target.value || '500', 10))}
                                        title="Preview row limit"
                                        placeholder="500"
                                    />
                                </div>

                                <div className="flex items-center gap-2 pt-1">
                                    <input 
                                        id="tips" 
                                        type="checkbox" 
                                        className="h-3.5 w-3.5 rounded border-graphite-600 bg-graphite-800 text-primary focus:ring-primary" 
                                        checked={showTips} 
                                        onChange={(e) => setShowTips(e.target.checked)} 
                                    />
                                    <label htmlFor="tips" className="text-xs text-text-secondary select-none cursor-pointer">
                                        Show tooltips
                                    </label>
                                </div>
                            </div>
                        </div>
                    </section>

                    {/* Real-Time Data */}  
                    <section className="rounded-xl border border-graphite-700 bg-graphite-900 p-5">
                        <div className="mb-4 flex items-center gap-3 border-b border-graphite-700 pb-3">
                            <ICONS.Database className="h-4 w-4 text-blue-400" />
                            <h3 className="font-semibold text-white">Real-Time Data</h3>
                        </div>
                        
                        <RealTimeDataPanel />
                    </section>
                </div>
            </div>
        </div>
    );
};


