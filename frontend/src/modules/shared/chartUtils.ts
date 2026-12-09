export interface ChartDataPoint {
  category: string;
  value: number;
  [key: string]: any;
}

interface TrendResult {
  slope: number;
  intercept: number;
}

export const getChartColor = (index: number): string => {
  const colors = [
    '#3b82f6', // blue
    '#10b981', // emerald
    '#f59e0b', // amber
    '#ef4444', // red
    '#8b5cf6', // violet
    '#06b6d4', // cyan
    '#84cc16', // lime
    '#f97316', // orange
    '#ec4899', // pink
    '#6366f1', // indigo
  ];
  return colors[index % colors.length];
};

export const formatNumber = (value: number): string => {
  if (value >= 1000000) {
    return (value / 1000000).toFixed(1) + 'M';
  }
  if (value >= 1000) {
    return (value / 1000).toFixed(1) + 'K';
  }
  return value.toLocaleString();
};

export const truncateCategory = (category: string | number | null | undefined, maxLength: number = 15): string => {
  const text = category === null || category === undefined ? '' : String(category);
  if (text.length <= maxLength) {
    return text;
  }
  return text.substring(0, maxLength - 3) + '...';
};

export const shouldUseHorizontalBars = (categories: string[]): boolean => {
  // Use horizontal bars if there are many categories or long category names
  const hasLongNames = categories.some(cat => cat.length > 10);
  const hasManyCategories = categories.length > 8;
  return hasLongNames || hasManyCategories;
};

export const sanitizeChartData = (data: any[]): any[] => {
  if (!Array.isArray(data)) {
    return [];
  }
  
  return data.map((item, index) => ({
    ...item,
    // Keep the original structure for BarChartCard compatibility
  }));
};

const computeLinearTrend = (values: number[]): TrendResult | null => {
  const n = values.length;
  if (n < 2) return null;

  let sumX = 0;
  let sumY = 0;
  let sumXY = 0;
  let sumXX = 0;

  for (let i = 0; i < n; i++) {
    const x = i + 1;
    const y = values[i];
    sumX += x;
    sumY += y;
    sumXY += x * y;
    sumXX += x * x;
  }

  const denominator = n * sumXX - sumX * sumX;
  if (denominator === 0) return null;

  const slope = (n * sumXY - sumX * sumY) / denominator;
  const intercept = (sumY - slope * sumX) / n;
  return { slope, intercept };
};

const roundTo = (value: number | null | undefined, decimals = 2) => {
  if (value === null || value === undefined || Number.isNaN(value)) return null;
  const factor = Math.pow(10, decimals);
  return Math.round(value * factor) / factor;
};

export const buildAdvancedLineSeries = (data: ChartDataPoint[]): { data: ChartDataPoint[]; seriesKeys: string[] } => {
  if (!Array.isArray(data) || data.length === 0) {
    return { data, seriesKeys: ['value'] };
  }

  const numericValues = data.map((point) => {
    const value = Number(point.value);
    return Number.isFinite(value) ? value : 0;
  });

  const window = Math.min(10, Math.max(3, Math.round(Math.sqrt(Math.max(numericValues.length, 1)))));
  const trend = computeLinearTrend(numericValues);
  const seriesKeys: string[] = ['value'];

  const enriched = data.map((point, idx) => {
    const windowStart = Math.max(0, idx - window + 1);
    const windowSlice = numericValues.slice(windowStart, idx + 1);
    const movingAverage = windowSlice.length ? windowSlice.reduce((sum, value) => sum + value, 0) / windowSlice.length : null;
    const cumulativeAverage = numericValues.slice(0, idx + 1).reduce((sum, value) => sum + value, 0) / (idx + 1);
    const trendValue = trend ? trend.intercept + trend.slope * (idx + 1) : null;

    return {
      ...point,
      movingAverage: roundTo(movingAverage),
      cumulativeAverage: roundTo(cumulativeAverage),
      trendline: roundTo(trendValue)
    };
  });

  seriesKeys.push('movingAverage');
  seriesKeys.push('cumulativeAverage');
  if (trend) {
    seriesKeys.push('trendline');
  }

  return { data: enriched, seriesKeys };
};