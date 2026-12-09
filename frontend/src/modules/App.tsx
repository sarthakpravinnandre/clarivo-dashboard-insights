import React, { useState, useCallback } from 'react';
import { DatasetsProvider } from './state/DatasetsContext';
import { AppProvider } from './state/AppContext';
import { ClarivoLayout } from './components/ClarivoLayout';
import { ActionsSidebar } from './components/ActionsSidebar';
import { ContextSidebar } from './components/ContextSidebar';
import { Home } from './screens/Home';
import ViewDatasetScreen from './screens/ViewDatasetScreen';
import { EditData } from './screens/EditData';
import { Visualize } from './screens/Visualize';
import { Insights } from './screens/Insights';
import { DashboardInsights } from './screens/DashboardInsights';
import Cleaning from './screens/Cleaning';
import { AIAutoProcessor } from './screens/AIAutoProcessor';
import { RealTimeDataScreen } from './screens/RealTimeDataScreen';
import { Help } from './screens/Help';
import { Settings } from './screens/Settings';
import type { TabKey } from './types/tabs';

export const App: React.FC = () => {
  const [activeTab, setActiveTab] = useState<TabKey>('home');

  const handleTabChange = useCallback((tab: TabKey) => {
    setActiveTab(tab);
  }, []);

  const renderMain = () => {
    switch (activeTab) {
      case 'home': return <Home />;
      case 'view': return <ViewDatasetScreen />;
      case 'edit': return <EditData />;
      case 'visualize': return <Visualize />;
      case 'insights': return <Insights />;
      case 'dashboard-insights': return <DashboardInsights />;
      case 'cleaning': return <Cleaning />;
      case 'ai-auto': return <AIAutoProcessor />;
      case 'realtime': return <RealTimeDataScreen />;
      case 'help': return <Help />;
      case 'settings': return <Settings />;
      default: return <Home />;
    }
  };

  return (
    <DatasetsProvider>
      <AppProvider navigate={(t) => setActiveTab(t)}>
        <ClarivoLayout
          activeTab={activeTab}
          onTabChange={handleTabChange}
          leftSidebar={<ActionsSidebar activeView={activeTab} onNavigate={(t) => setActiveTab(t)} />}
          rightSidebar={<ContextSidebar onNavigate={(t) => setActiveTab(t)} />}
        >
          {renderMain()}
        </ClarivoLayout>
      </AppProvider>
    </DatasetsProvider>
  );
};

export default App;
