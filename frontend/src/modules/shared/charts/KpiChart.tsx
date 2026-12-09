import React from 'react';
import { formatNumber } from '../chartUtils';

type KpiPoint = { metric: string; value: number | null | undefined };

interface KpiChartProps {
	data: KpiPoint[];
	title?: string;
	subtitle?: string;
	compact?: boolean;
}

const metricLabel: Record<string, string> = {
	sum: 'Sum',
	avg: 'Average',
	min: 'Min',
	max: 'Max',
};

const metricOrder = ['sum', 'avg', 'min', 'max'];

export const KpiChart: React.FC<KpiChartProps> = ({ data, title, subtitle, compact = false }) => {
	const byMetric = new Map<string, number | null>();
	for (const item of data || []) {
		const key = String((item as any)?.metric ?? '').toLowerCase();
		const v = (item as any)?.value;
		byMetric.set(key, typeof v === 'number' && !Number.isNaN(v) ? v : v == null ? null : Number(v));
	}

	const isCompact = compact || (!title && !subtitle);
	const containerClass = isCompact ? 'w-full h-full flex flex-col' : 'w-full h-full p-2 flex flex-col';
	const showTitle = !isCompact && !!title;
	const showSubtitle = !isCompact && !!subtitle;

	return (
		<div className={containerClass}>
			{showTitle && (
				<h3 className="text-lg font-bold bg-gradient-to-r from-white via-gray-100 to-gray-300 bg-clip-text text-transparent mb-3">{title}</h3>
			)}
			{showSubtitle && <p className="text-sm text-gray-400 mb-2">{subtitle}</p>}

			<div className="flex-1 w-full">
				<div className="grid grid-cols-2 gap-3 h-full">
					{metricOrder.map((m) => {
						const value = byMetric.get(m);
						return (
							<div
								key={m}
								className="rounded-xl border border-graphite-700/50 bg-graphite-800/20 p-3 flex flex-col justify-center"
							>
								<div className="text-xs font-semibold text-text-secondary uppercase tracking-[0.2em]">
									{metricLabel[m] || m}
								</div>
								<div className="mt-1 text-lg font-bold text-white">
									{value == null || Number.isNaN(value as any) ? '—' : formatNumber(value as number)}
								</div>
							</div>
						);
					})}
				</div>
			</div>
		</div>
	);
};
