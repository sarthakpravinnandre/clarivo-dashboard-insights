import React, { useRef, useEffect, useState, useMemo } from 'react';

// Custom hook for ResizeObserver
function useSize() {
	const ref = useRef<HTMLDivElement>(null);
	const [size, setSize] = useState({ width: 0, height: 0 });
	const last = useRef({ width: 0, height: 0 });
	const raf = useRef<number | null>(null);

	useEffect(() => {
		if (!ref.current) return;

		const ro = new ResizeObserver((entries) => {
			const entry = entries[0];
			if (!entry) return;
			const { width, height } = entry.contentRect;
			// Avoid tight loops by only updating when values actually change
			if (Math.round(width) === Math.round(last.current.width) && Math.round(height) === Math.round(last.current.height)) {
				return;
			}
			if (raf.current) cancelAnimationFrame(raf.current);
			rawUpdate(width, height);
		});

		function rawUpdate(width: number, height: number) {
			raf.current = requestAnimationFrame(() => {
				last.current = { width, height };
				setSize({ width, height });
			});
		}

		ro.observe(ref.current);
		return () => {
			if (raf.current) cancelAnimationFrame(raf.current);
			ro.disconnect();
		};
	}, []);

	return [ref, size] as const;
}

interface ChartContainerProps {
	children: (size: { width: number; height: number }) => React.ReactNode;
	minHeight?: number;
	title?: string;
	subtitle?: string;
	className?: string;
}

export const ChartContainer: React.FC<ChartContainerProps> = React.memo(({ 
	children, 
	minHeight = 360, 
	title, 
	subtitle,
	className = ''
}) => {
	const [ref, size] = useSize();

	const minHeightClass = useMemo(() => {
		// Keep lint-friendly styling (no inline styles). If a value isn't in the map,
		// we fall back to the default.
		const map: Record<number, string> = {
			160: 'min-h-[160px]',
			200: 'min-h-[200px]',
			240: 'min-h-[240px]',
			280: 'min-h-[280px]',
			320: 'min-h-[320px]',
			360: 'min-h-[360px]',
			420: 'min-h-[420px]',
			480: 'min-h-[480px]',
			520: 'min-h-[520px]',
			600: 'min-h-[600px]',
		};
		return map[minHeight] || map[360];
	}, [minHeight]);

	const memoizedChildren = useMemo(() => {
		if (size.width <= 0 || size.height <= 0) {
			return (
				<div className="flex items-center justify-center w-full h-full text-gray-400">
					<div className="text-center">
						<div className="w-8 h-8 border-2 border-gray-600 border-t-transparent rounded-full animate-spin mx-auto mb-3" />
						<p className="text-sm">Preparing chart…</p>
					</div>
				</div>
			);
		}

		return children({ width: size.width, height: size.height });
	}, [children, size.width, size.height]);

	return (
		<div 
			ref={ref} 
			className={`bg-[#1E1E1E] border border-[#333] rounded-lg ${minHeightClass} ${className}`} 
		>
			{title && (
				<div className="text-lg font-semibold text-white mb-1 p-4 pb-0">
					{title}
				</div>
			)}
			{subtitle && (
				<div className="text-sm text-gray-400 mb-4 px-4">
					{subtitle}
				</div>
			)}
			<div className="flex-1 w-full h-full relative p-4">
				{memoizedChildren}
			</div>
		</div>
	);
});

ChartContainer.displayName = 'ChartContainer';
