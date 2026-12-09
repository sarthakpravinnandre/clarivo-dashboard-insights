import React from 'react';
import { useDatasets } from './DatasetsContext';
import type { TabKey } from '../types/tabs';

type AppState = {
	getCategoricalColumns: () => string[];
	getNumericColumns: () => string[];
	charts: any[];
	navigate?: (tab: TabKey) => void;
	// Optional: request Visualize tab to create a chart from NL→Charts suggestion
	requestChartFromSuggestion?: (suggestion: {
		type: string;
		title?: string;
		xColumn?: string;
		yColumn?: string;
	}) => void;
	pendingSuggestion?: { type: string; title?: string; xColumn?: string; yColumn?: string } | null;
	clearPendingSuggestion?: () => void;
};

const AppCtx = React.createContext<AppState | undefined>(undefined);

type AppProviderProps = {
	children: React.ReactNode;
	navigate?: (tab: TabKey) => void;
};

export const AppProvider: React.FC<AppProviderProps> = ({ children, navigate }) => {
	const { preview } = useDatasets();
	const [charts, setCharts] = React.useState<any[]>([]);

	const [pendingSuggestion, setPendingSuggestion] = React.useState<{
		type: string;
		title?: string;
		xColumn?: string;
		yColumn?: string;
	} | null>(null);

	const getCategoricalColumns = React.useCallback(() => {
		const cols = preview?.columns || [];
		const sample = (preview?.data || []).slice(0, 10);
		return cols.filter((c) => sample.some((row: any) => typeof row?.[c] === 'string'));
	}, [preview]);

	const getNumericColumns = React.useCallback(() => {
		const cols = preview?.columns || [];
		const sample = (preview?.data || []).slice(0, 10);
		return cols.filter((c) => sample.some((row: any) => typeof row?.[c] === 'number'));
	}, [preview]);

	return (
		<AppCtx.Provider
			value={{
				getCategoricalColumns,
				getNumericColumns,
				charts,
				navigate,
				requestChartFromSuggestion: (s) => {
					setPendingSuggestion(s);
					navigate?.('visualize');
				},
				pendingSuggestion,
				clearPendingSuggestion: () => setPendingSuggestion(null)
			}}
		>
			{children}
		</AppCtx.Provider>
	);
};

export function useApp(): AppState {
	const ctx = React.useContext(AppCtx);
	if (!ctx) throw new Error('useApp must be used within AppProvider');
	return ctx;
}


