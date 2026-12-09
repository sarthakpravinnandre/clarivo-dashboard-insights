import React, { useState, useMemo } from 'react';
import toast from 'react-hot-toast';
import { discoverDatasets, importDiscoveredDataset, DiscoveredDataset, DiscoverDatasetsResponse } from '../services/api';
import { useDatasets } from '../state/DatasetsContext';

interface DiscoverDatasetsModalProps {
	isOpen: boolean;
	onClose: () => void;
}

type FileTypeFilter = 'all' | 'csv' | 'xlsx' | 'json';
type FileSizeFilter = 'all' | 'small' | 'medium' | 'large';

// Size thresholds in bytes
const FILE_SIZE_RANGES = {
	small: 10 * 1024 * 1024,      // < 10MB
	medium: 100 * 1024 * 1024,    // < 100MB
	large: Infinity                // > 100MB
};

export const DiscoverDatasetsModal: React.FC<DiscoverDatasetsModalProps> = ({ isOpen, onClose }) => {
	const { refresh } = useDatasets();
	const [isLoading, setIsLoading] = useState(false);
	const [discovered, setDiscovered] = useState<DiscoveredDataset[]>([]);
	const [selectedDatasets, setSelectedDatasets] = useState<Set<string>>(new Set());
	const [isImporting, setIsImporting] = useState(false);
	const [scanDepth, setScanDepth] = useState(5); // Default to deep scan
	const [fileTypeFilter, setFileTypeFilter] = useState<FileTypeFilter>('all');
	const [fileSizeFilter, setFileSizeFilter] = useState<FileSizeFilter>('all');

	// Filter discovered datasets based on user selections
	const filteredDatasets = useMemo(() => {
		return discovered.filter(dataset => {
			// File type filter
			if (fileTypeFilter !== 'all') {
				const extension = dataset.extension.toLowerCase().replace('.', '');
				if (fileTypeFilter === 'xlsx') {
					if (!['xlsx', 'xls'].includes(extension)) return false;
				} else {
					if (extension !== fileTypeFilter) return false;
				}
			}

			// File size filter
			if (fileSizeFilter !== 'all') {
				const maxSize = FILE_SIZE_RANGES[fileSizeFilter];
				if (dataset.size > maxSize) return false;
			}

			return true;
		});
	}, [discovered, fileTypeFilter, fileSizeFilter]);

	const handleDiscover = async () => {
		setIsLoading(true);
		try {
			console.log('Starting dataset discovery...');
			const result = await discoverDatasets(scanDepth);
			setDiscovered(result.datasets);
			setSelectedDatasets(new Set());
			
			if (result.datasets.length === 0) {
				toast('No datasets found on your device');
			} else {
				toast.success(`Found ${result.datasets.length} dataset files`);
			}
		} catch (error: any) {
			console.error('Discovery failed:', error);
			toast.error(`Discovery failed: ${error.message}`);
		} finally {
			setIsLoading(false);
		}
	};

	const handleToggleDataset = (datasetId: string) => {
		const newSelected = new Set(selectedDatasets);
		if (newSelected.has(datasetId)) {
			newSelected.delete(datasetId);
		} else {
			newSelected.add(datasetId);
		}
		setSelectedDatasets(newSelected);
	};

	const handleSelectAll = () => {
		if (selectedDatasets.size === filteredDatasets.length) {
			setSelectedDatasets(new Set());
		} else {
			setSelectedDatasets(new Set(filteredDatasets.map(d => d.id)));
		}
	};

	const handleImportSelected = async () => {
		if (selectedDatasets.size === 0) {
			toast.error('Please select at least one dataset to import');
			return;
		}

		setIsImporting(true);
		const toImport = filteredDatasets.filter(d => selectedDatasets.has(d.id));
		let successCount = 0;
		let failCount = 0;

		for (const dataset of toImport) {
			try {
				console.log(`Importing: ${dataset.file_path}`);
				await importDiscoveredDataset(dataset.file_path);
				successCount++;
				toast.success(`Imported: ${dataset.name}`);
			} catch (error: any) {
				failCount++;
				console.error(`Failed to import ${dataset.name}:`, error);
				toast.error(`Failed to import ${dataset.name}`);
			}
		}

		// Refresh datasets list
		await refresh();

		setIsImporting(false);
		setDiscovered([]);
		setSelectedDatasets(new Set());

		if (successCount > 0) {
			toast.success(`Successfully imported ${successCount} dataset${successCount !== 1 ? 's' : ''}`);
		}
		
		if (failCount === 0) {
			onClose();
		}
	};

	const formatFileSize = (bytes: number): string => {
		if (bytes === 0) return '0 B';
		const k = 1024;
		const sizes = ['B', 'KB', 'MB', 'GB'];
		const i = Math.floor(Math.log(bytes) / Math.log(k));
		return Math.round((bytes / Math.pow(k, i)) * 100) / 100 + ' ' + sizes[i];
	};

	if (!isOpen) return null;

	return (
		<div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
			<div className="w-full max-w-3xl max-h-[85vh] bg-[#1a1a1a] rounded-lg border border-gray-700 shadow-xl flex flex-col">
				{/* Header */}
				<div className="flex items-center justify-between px-5 py-4 border-b border-gray-700">
					<h3 className="text-base font-medium text-white">Discover Datasets</h3>
					<button
						onClick={onClose}
						className="text-gray-400 hover:text-white transition-colors text-xl leading-none"
						aria-label="Close"
					>
						×
					</button>
				</div>

				{/* Content */}
				<div className="flex-1 overflow-y-auto px-5 py-4">
					{discovered.length === 0 ? (
						<div className="space-y-4">
							<p className="text-sm text-gray-400">
								Scan your device for CSV, Excel, and JSON files in common locations.
							</p>
							
							<div className="space-y-2">
								<label htmlFor="scan-depth-slider" className="block text-sm text-gray-300">
									Scan Depth
								</label>
								<input
									id="scan-depth-slider"
									type="range"
									min="1"
									max="5"
									value={scanDepth}
									onChange={(e) => setScanDepth(parseInt(e.target.value))}
									className="w-full accent-blue-500"
									disabled={isLoading}
									aria-label="Scan depth level"
								/>
								<div className="text-xs text-gray-500">
									{scanDepth === 1 && 'Surface level'}
									{scanDepth === 2 && 'One folder deep'}
									{scanDepth === 3 && 'Standard (recommended)'}
									{scanDepth === 4 && 'Deep search'}
									{scanDepth === 5 && 'Very deep (slower)'}
								</div>
							</div>

							<button
								onClick={handleDiscover}
								disabled={isLoading}
								className="w-full px-4 py-2.5 bg-blue-600 text-white text-sm rounded hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
							>
								{isLoading ? 'Scanning...' : 'Start Scan'}
							</button>
						</div>
					) : (
						<div className="space-y-4">
							{/* Filters */}
							<div className="flex gap-3">
								<select
									value={fileTypeFilter}
									onChange={(e) => setFileTypeFilter(e.target.value as FileTypeFilter)}
									className="flex-1 px-3 py-2 bg-[#0f0f0f] border border-gray-700 rounded text-sm text-white focus:border-blue-500 focus:outline-none"
									aria-label="Filter by file type"
								>
									<option value="all">All Types</option>
									<option value="csv">CSV</option>
									<option value="xlsx">Excel</option>
									<option value="json">JSON</option>
								</select>
								<select
									value={fileSizeFilter}
									onChange={(e) => setFileSizeFilter(e.target.value as FileSizeFilter)}
									className="flex-1 px-3 py-2 bg-[#0f0f0f] border border-gray-700 rounded text-sm text-white focus:border-blue-500 focus:outline-none"
									aria-label="Filter by file size"
								>
									<option value="all">All Sizes</option>
									<option value="small">&lt; 10 MB</option>
									<option value="medium">10 - 100 MB</option>
									<option value="large">&gt; 100 MB</option>
								</select>
							</div>

							<div className="flex items-center justify-between text-sm">
								<span className="text-gray-400">
									{filteredDatasets.length} dataset{filteredDatasets.length !== 1 ? 's' : ''} found
								</span>
								<button
									onClick={handleSelectAll}
									className="text-blue-400 hover:text-blue-300 transition-colors"
								>
									{selectedDatasets.size === filteredDatasets.length && filteredDatasets.length > 0 ? 'Deselect All' : 'Select All'}
								</button>
							</div>

							{/* Dataset List */}
							<div className="space-y-2 max-h-[400px] overflow-y-auto">
								{filteredDatasets.map((dataset) => (
									<label
										key={dataset.id}
										className={`flex items-start gap-3 p-3 rounded border transition-colors cursor-pointer ${
											selectedDatasets.has(dataset.id)
												? 'bg-blue-500/10 border-blue-500'
												: 'bg-[#0f0f0f] border-gray-700 hover:border-gray-600'
										}`}
									>
										<input
											type="checkbox"
											checked={selectedDatasets.has(dataset.id)}
											onChange={() => handleToggleDataset(dataset.id)}
											className="mt-0.5 accent-blue-500"
										/>
										<div className="flex-1 min-w-0">
											<div className="flex items-center gap-2">
												<span className="text-white text-sm font-medium truncate">{dataset.name}</span>
												<span className="text-xs text-gray-500 uppercase">{dataset.extension.replace('.', '')}</span>
											</div>
											<p className="text-xs text-gray-500 truncate mt-0.5">{dataset.file_path}</p>
											<div className="flex gap-3 mt-1.5 text-xs text-gray-400">
												<span>{dataset.rows.toLocaleString()} rows</span>
												<span>{dataset.columns} cols</span>
												<span>{formatFileSize(dataset.size)}</span>
											</div>
											{dataset.status === 'error' && (
												<p className="text-xs text-red-400 mt-1">{dataset.error_message}</p>
											)}
										</div>
									</label>
								))}
								{filteredDatasets.length === 0 && (
									<div className="text-center py-12 text-gray-500 text-sm">
										No datasets match your filters
									</div>
								)}
							</div>
						</div>
					)}
				</div>

				{/* Footer */}
				<div className="flex items-center justify-between px-5 py-3 border-t border-gray-700">
					<button
						onClick={onClose}
						className="px-4 py-2 text-sm text-gray-400 hover:text-white transition-colors"
					>
						Cancel
					</button>
					<div className="flex gap-2">
						{discovered.length > 0 && (
							<>
								<button
									onClick={() => { setDiscovered([]); setSelectedDatasets(new Set()); }}
									className="px-4 py-2 text-sm text-gray-400 hover:text-white transition-colors"
								>
									Scan Again
								</button>
								<button
									onClick={handleImportSelected}
									disabled={selectedDatasets.size === 0 || isImporting}
									className="px-4 py-2 bg-blue-600 text-white text-sm rounded hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
								>
									{isImporting ? 'Importing...' : `Import ${selectedDatasets.size > 0 ? `(${selectedDatasets.size})` : ''}`}
								</button>
							</>
						)}
					</div>
				</div>
			</div>
		</div>
	);
};
