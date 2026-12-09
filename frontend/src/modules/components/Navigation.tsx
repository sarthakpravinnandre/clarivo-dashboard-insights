import React from 'react';
import type { TabKey } from '../types/tabs';

export const Navigation: React.FC<{ active: TabKey; onChange: (t: TabKey) => void }> = ({ active, onChange }) => {
	const [avatar, setAvatar] = React.useState<string | null>(null);
	const [name, setName] = React.useState<string>('');

	React.useEffect(() => {
		try {
			setAvatar(localStorage.getItem('clarivo_profile_avatar'));
			setName(localStorage.getItem('clarivo_profile_name') || '');
		} catch {}
	}, []);

	const initials = React.useMemo(() => {
		const parts = name.trim().split(/\s+/).filter(Boolean);
		if (parts.length === 0) return '';
		const first = parts[0]?.[0] || '';
		const second = parts[1]?.[0] || '';
		return (first + second).toUpperCase();
	}, [name]);
	return (
		<div className="h-14 flex items-center justify-between px-4 border-b border-white/10 relative overflow-hidden">
			<div className="absolute inset-x-0 top-0 h-[2px] gradient-accent opacity-80" />
			<div className="flex items-center gap-3">
				<img src="/logo.jpg" alt="Clarivo logo" className="w-8 h-8 rounded-md object-contain" />
				<div className="font-semibold">Clarivo</div>
			</div>
			<div className="flex items-center gap-1">
				<TabButton label="Home" active={active === 'home'} onClick={() => onChange('home')} />
				<TabButton label="View Dataset" active={active === 'view'} onClick={() => onChange('view')} />
				<TabButton label="Edit Data" active={active === 'edit'} onClick={() => onChange('edit')} />
				<TabButton label="Visualize" active={active === 'visualize'} onClick={() => onChange('visualize')} />
				<TabButton label="Insights" active={active === 'insights'} onClick={() => onChange('insights')} />
				<TabButton label="Cleaning" active={active === 'cleaning'} onClick={() => onChange('cleaning')} />
				<TabButton 
					label="Do it with AI" 
					active={active === 'ai-auto'} 
					onClick={() => onChange('ai-auto')} 
				/>
			</div>
			<div className="flex items-center gap-3 text-sm text-gray-300">
				<button className="hover:text-white" onClick={() => onChange('help')}>Help</button>
				<button className="hover:text-white" onClick={() => onChange('settings')}>Settings</button>
				<button className="w-8 h-8 rounded-full overflow-hidden bg-white/20 flex items-center justify-center" onClick={() => onChange('settings')} title={name || 'Profile'}>
					{avatar ? (
						<img src={avatar} alt="Avatar" className="w-full h-full object-cover" />
					) : (
						<span className="text-xs text-black bg-white/80 w-full h-full flex items-center justify-center">{initials || 'U'}</span>
					)}
				</button>
			</div>
		</div>
	);
};

const TabButton: React.FC<{ label: string; active?: boolean } & React.ButtonHTMLAttributes<HTMLButtonElement>> = ({ label, active, className, ...props }) => (
	<button
		className={className || `px-3 h-9 rounded-md text-sm font-medium transition-colors ${
			active ? 'bg-white/15 text-white' : 'text-gray-300 hover:text-white hover:bg-white/10'
		}`}
		{...props}
	>
		{label}
	</button>
);


