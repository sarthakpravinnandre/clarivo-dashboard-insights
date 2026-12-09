import React from 'react';
import { useDropzone } from 'react-dropzone';
import axios from 'axios';
import toast from 'react-hot-toast';
import { uploadFile, testConnection } from '../services/api';
import { useDatasets } from '../state/DatasetsContext';

type UploadZoneProps = {
	onUploadComplete?: () => void;
};

export const UploadZone: React.FC<UploadZoneProps> = ({ onUploadComplete }) => {
	const { refresh, select } = useDatasets();
	const [uploading, setUploading] = React.useState(false);
	const onDrop = React.useCallback(async (acceptedFiles: File[]) => {
		setUploading(true);
		let lastUploadedId: string | null = null;
		
		// Test connection first
		console.log(`[UploadZone] Testing connection before upload...`);
		const isConnected = await testConnection();
		if (!isConnected) {
			toast.error('Cannot connect to backend. Please ensure the backend is running and try again.');
			setUploading(false);
			return;
		}
		
		for (const file of acceptedFiles) {
			try {
				console.log(`[UploadZone] Starting upload for ${file.name} (${file.size} bytes)`);
				const ds = await uploadFile(file);
				lastUploadedId = ds.id;
				console.log(`[UploadZone] Upload successful for ${file.name}, dataset ID: ${ds.id}`);
				toast.success(`Uploaded ${file.name}`);
			} catch (e: any) {
				console.error(`[UploadZone] Upload failed for ${file.name}:`, e);
				let errorMsg = 'Unknown error';
				
				if (e?.code === 'NETWORK_ERROR' || e?.message?.includes('Network Error')) {
					errorMsg = 'Network connection failed. Please check if the backend is running and try again.';
				} else if (e?.response?.status === 413) {
					errorMsg = 'File too large. Please try a smaller file.';
				} else if (e?.response?.status === 400) {
					errorMsg = e?.response?.data?.detail || 'Invalid file format.';
				} else if (e?.response?.status >= 500) {
					errorMsg = 'Server error. Please try again later.';
				} else if (e?.response?.data?.detail) {
					errorMsg = e.response.data.detail;
				} else if (e?.message) {
					errorMsg = e.message;
				}
				
				toast.error(`Upload failed for ${file.name}: ${errorMsg}`);
			}
		}
		await refresh();
		if (lastUploadedId) {
			select(lastUploadedId);
		}
		setUploading(false);
		onUploadComplete?.();
	}, [refresh, select, onUploadComplete]);

	const { getRootProps, getInputProps, isDragActive } = useDropzone({
		onDrop,
		onDropRejected: (rejections) => {
			rejections.forEach(r => {
				toast.error(`Rejected ${r.file.name}. Allowed: CSV, Excel (.xls, .xlsx), JSON`);
			});
		},
		accept: {
			'text/csv': ['.csv'],
			'application/csv': ['.csv'],
			'text/plain': ['.csv'],
			'application/octet-stream': ['.csv', '.xls', '.xlsx', '.json'],
			'application/vnd.ms-excel': ['.xls', '.csv'],
			'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': ['.xlsx'],
			'application/json': ['.json']
		}
	});

	return (
		<div {...getRootProps()} className={`w-full h-full flex flex-col items-center justify-center cursor-pointer transition-all duration-200 ${isDragActive ? 'bg-[#252525] border-blue-500' : 'bg-transparent hover:bg-[#1A1A1A]'}`}>
			<input {...getInputProps()} />
			<div className="text-center p-6">
				{uploading ? (
					<div className="flex flex-col items-center">
						<div className="w-12 h-12 border-4 border-blue-500/30 border-t-blue-500 rounded-full animate-spin mb-4"></div>
						<h3 className="text-lg font-medium text-white">Uploading...</h3>
						<p className="text-gray-500 text-sm mt-1">Please wait while we process your file</p>
					</div>
				) : (
					<>
						<div className="w-16 h-16 bg-[#252525] rounded-full flex items-center justify-center mx-auto mb-4 border border-[#333] group-hover:border-gray-500 transition-colors">
							<svg className="w-8 h-8 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
								<path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M7 16a4 4 0 01-.88-7.903A5 5 0 1115.9 6L16 6a5 5 0 011 9.9M15 13l-3-3m0 0l-3 3m3-3v12" />
							</svg>
						</div>
						<h3 className="text-lg font-medium text-white mb-1">Drop your dataset here</h3>
						<p className="text-gray-500 text-sm mb-4">or click to browse files</p>
						<div className="flex items-center justify-center gap-2 text-xs text-gray-600">
							<span className="px-2 py-1 bg-[#1E1E1E] border border-[#333] rounded">CSV</span>
							<span className="px-2 py-1 bg-[#1E1E1E] border border-[#333] rounded">Excel</span>
							<span className="px-2 py-1 bg-[#1E1E1E] border border-[#333] rounded">JSON</span>
						</div>
					</>
				)}
			</div>
		</div>
	);
};


