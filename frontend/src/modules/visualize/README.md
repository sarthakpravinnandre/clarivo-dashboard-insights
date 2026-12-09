# Enhanced Visualization System

This directory contains the enhanced visualization components for Clarivo's dynamic dashboard system.

## Components

### Core Components

- **DynamicDashboard**: Main dashboard component with interactive grid layout
- **ChartContainer**: Individual chart wrapper with configuration and interaction support
- **FilterManager**: Global filtering system with cross-chart filtering
- **DashboardToolbar**: Dashboard controls and actions
- **ChartTypeSelector**: Modal for selecting chart types
- **ChartConfigPanel**: Chart configuration sidebar

### Integration Components

- **EnhancedVisualizationDashboard**: Integration wrapper for existing system

## Features

### Interactive Dashboard
- ✅ Responsive grid layout that adapts to chart count
- ✅ Real-time cross-chart filtering
- ✅ Chart configuration panels
- ✅ Drag-and-drop functionality (simplified)
- ✅ Export capabilities

### Chart Management
- ✅ Multiple chart types (bar, line, pie, donut, scatter, histogram, heatmap, boxplot, area)
- ✅ Dynamic chart configuration
- ✅ Status tracking (loading, ready, error, no data)
- ✅ Interactive chart selection

### Filtering System
- ✅ Global filters with visual indicators
- ✅ Column auto-detection from chart data
- ✅ Filter persistence and clearing
- ✅ Cross-chart filter propagation

## Usage

```tsx
import { EnhancedVisualizationDashboard } from './modules/visualize';

function MyComponent() {
  return (
    <EnhancedVisualizationDashboard 
      datasetId="my-dataset-id"
      className="h-full"
    />
  );
}
```

## Type Safety

All components are fully typed with TypeScript interfaces:

- `ChartConfig`: Chart configuration and data structure
- `FilterConfig`: Filter configuration for columns
- `InteractionConfig`: Chart interaction settings

## Backward Compatibility

The enhanced system maintains full backward compatibility with existing visualization components through the integration wrapper.