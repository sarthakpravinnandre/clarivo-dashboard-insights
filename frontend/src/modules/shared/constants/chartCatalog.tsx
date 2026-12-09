import React from 'react';
import {
  BarChartIcon,
  LineChartIcon,
  PieChartIcon,
  ScatterPlotIcon,
  AreaChartIcon,
  HistogramIcon,
  BoxPlotIcon,
  HeatmapIcon,
  DonutChartIcon
} from '../icons/ChartIcons';

export type ChartTypeId =
  | 'bar'
  | 'line'
  | 'area'
  | 'kpi'
  | 'pie'
  | 'donut'
  | 'scatter'
  | 'histogram'
  | 'boxplot'
  | 'heatmap'
  | 'bubble'
  | 'radar'
  | 'treemap';

export type ChartCategory = 'basic' | 'statistical' | 'advanced';

export interface ChartCatalogEntry {
  type: ChartTypeId;
  name: string;
  description: string;
  icon: React.ReactNode;
  category: ChartCategory;
  recommended?: boolean;
  builder?: {
    requiresZAxis?: boolean;
  };
}

export const chartCatalog: ChartCatalogEntry[] = [
  {
    type: 'kpi',
    name: 'KPI Cards',
    description: 'Sum, average, min, and max for a numeric column',
    category: 'basic',
    recommended: true,
    icon: <BarChartIcon className="w-6 h-6" />
  },
  {
    type: 'bar',
    name: 'Bar Chart',
    description: 'Compare values across categories',
    category: 'basic',
    recommended: true,
    icon: <BarChartIcon className="w-6 h-6" />
  },
  {
    type: 'line',
    name: 'Line Chart',
    description: 'Actual vs moving average and trendline overlays',
    category: 'basic',
    recommended: true,
    icon: <LineChartIcon className="w-6 h-6" />
  },
  {
    type: 'line',
    name: 'Multi-line Trend',
    description: 'Compare actual, rolling averages, and projections',
    category: 'advanced',
    icon: <LineChartIcon className="w-6 h-6" />
  },
  {
    type: 'area',
    name: 'Area Chart',
    description: 'Line chart with filled area underneath',
    category: 'basic',
    icon: <AreaChartIcon className="w-6 h-6" />
  },
  {
    type: 'pie',
    name: 'Pie Chart',
    description: 'Show proportions of a whole',
    category: 'basic',
    icon: <PieChartIcon className="w-6 h-6" />
  },
  {
    type: 'donut',
    name: 'Donut Chart',
    description: 'Pie chart with center space for additional info',
    category: 'basic',
    icon: <DonutChartIcon className="w-6 h-6" />
  },
  {
    type: 'scatter',
    name: 'Scatter Plot',
    description: 'Show correlation between two variables',
    category: 'statistical',
    recommended: true,
    icon: <ScatterPlotIcon className="w-6 h-6" />
  },
  {
    type: 'histogram',
    name: 'Histogram',
    description: 'Show distribution of numerical data',
    category: 'statistical',
    icon: <HistogramIcon className="w-6 h-6" />
  },
  {
    type: 'boxplot',
    name: 'Box Plot',
    description: 'Show statistical distribution with quartiles',
    category: 'statistical',
    icon: <BoxPlotIcon className="w-6 h-6" />
  },
  {
    type: 'heatmap',
    name: 'Heatmap',
    description: 'Show data density or correlation matrix',
    category: 'advanced',
    icon: <HeatmapIcon className="w-6 h-6" />
  },
  {
    type: 'bubble',
    name: 'Bubble Chart',
    description: 'Display three metrics using X, Y, and bubble size',
    category: 'advanced',
    icon: <ScatterPlotIcon className="w-6 h-6" />,
    builder: { requiresZAxis: true }
  },
  {
    type: 'radar',
    name: 'Radar Chart',
    description: 'Compare multiple metrics across categories',
    category: 'advanced',
    icon: <LineChartIcon className="w-6 h-6" />
  },
  {
    type: 'treemap',
    name: 'Treemap',
    description: 'Visualize hierarchical proportions as nested blocks',
    category: 'advanced',
    icon: <HeatmapIcon className="w-6 h-6" />
  }
];

export const chartCategoryMeta: Record<ChartCategory, { name: string; description: string } > = {
  basic: {
    name: 'Basic Charts',
    description: 'Everyday visualizations for comparisons, trends, and proportions.'
  },
  statistical: {
    name: 'Statistical Charts',
    description: 'Deeper analysis charts to highlight distributions and variance.'
  },
  advanced: {
    name: 'Advanced Charts',
    description: 'High-density visuals for correlations, matrices, and multi-line comparisons.'
  }
};

export const chartCategoryOrder: ChartCategory[] = ['basic', 'statistical', 'advanced'];

export const uniqueChartCatalog: ChartCatalogEntry[] = chartCatalog.filter(
  (entry, index, self) => self.findIndex(other => other.type === entry.type) === index
);
