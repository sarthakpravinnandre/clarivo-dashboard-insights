import React, { useState, useEffect } from 'react';
import { UploadZone } from '../shared/UploadZone';
import { useDatasets } from '../state/DatasetsContext';
import { testConnection, API_BASE } from '../services/api';

export const Home: React.FC = () => {
	const { datasets } = useDatasets();
	const recentDatasets = datasets.slice(0, 3);
	const [backendStatus, setBackendStatus] = useState<'checking' | 'connected' | 'disconnected'>('checking');

	useEffect(() => {
		const checkBackend = async () => {
			try {
				const isConnected = await testConnection();
				setBackendStatus(isConnected ? 'connected' : 'disconnected');
			} catch (error) {
				setBackendStatus('disconnected');
			}
		};
		
		checkBackend();
		const interval = setInterval(checkBackend, 10000);
		return () => clearInterval(interval);
	}, []);

	return (
		<div className="h-full flex flex-col gap-6 p-8 bg-[#121212] text-gray-100 overflow-y-auto">
			{/* Header Area */}
			<div className="flex items-end justify-between mb-6 pb-6 border-b border-[#1E1E1E]">
				<div>
					<h1 className="text-3xl font-bold text-white tracking-tight mb-1">Welcome Back</h1>
					<p className="text-gray-500 text-sm">Manage your datasets and start analyzing</p>
				</div>
				
				{/* Backend Status - Minimal */}
				<div className="flex items-center gap-4">
					<div className="text-xs text-gray-600 font-mono hidden sm:block">
						{new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}
					</div>
					<div className="flex items-center gap-2 px-3 py-1.5 rounded-full bg-[#1E1E1E] border border-[#333]">
						<div className={`w-1.5 h-1.5 rounded-full ${
							backendStatus === 'connected' ? 'bg-emerald-500 shadow-[0_0_8px_rgba(16,185,129,0.4)]' :
							backendStatus === 'disconnected' ? 'bg-red-500' :
							'bg-amber-500 animate-pulse'
						}`} />
						<span className={`text-xs font-medium ${
							backendStatus === 'connected' ? 'text-emerald-500' : 
							backendStatus === 'disconnected' ? 'text-red-500' : 'text-amber-500'
						}`}>
							{backendStatus === 'connected' ? 'System Online' : 
							 backendStatus === 'disconnected' ? 'Offline' : 'Connecting...'}
						</span>
					</div>
				</div>
			</div>

			{/* Main Upload Area */}
			<div className="flex-1 bg-[#1E1E1E] border border-[#333] rounded-xl p-8 shadow-sm flex flex-col justify-center">
				<div className="flex items-center justify-between mb-6">
					<h2 className="text-lg font-medium text-white">Upload Dataset</h2>
				</div>
				<div className="bg-[#121212] rounded-lg border border-[#333] border-dashed hover:border-gray-500 transition-colors flex-1 flex flex-col">
					<UploadZone />
				</div>
			</div>
		</div>
	);
};


