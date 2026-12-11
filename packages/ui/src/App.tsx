import { useSession } from '@api/session';
import AppLayout from '@layouts/AppLayout';
import ChangesFeedPage from '@pages/Changes/ChangesFeedPage';
import ConnectionPage from '@pages/Connection/ConnectionPage';
import DashboardPage from '@pages/Dashboard/DashboardPage';
import AccessExplorerPage from '@pages/Explorer/AccessExplorerPage';
import { HierarchyManagerPage } from '@pages/Hierarchy';
import ModelBrowserPage from '@pages/Model/ModelBrowserPage';
import ModelEditorPage from '@pages/Model/ModelEditorPage';
import RoleManagementPage from '@pages/Roles/RoleManagementPage';
import SettingsPage from '@pages/Settings/SettingsPage';
import StoresPage from '@pages/Stores/StoresPage';
import TupleManagerPage from '@pages/Tuples/TupleManagerPage';
import { useConnectionStore, useHasHydrated } from '@store/connectionStore';
import { Spin } from 'antd';
import { useEffect } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';

function Splash({ message }: { message?: string }) {
  return (
    <div
      style={{
        height: '100vh',
        display: 'flex',
        flexDirection: 'column',
        gap: 12,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <Spin size="large" />
      {message && <span>{message}</span>}
    </div>
  );
}

function App() {
  const hasHydrated = useHasHydrated();
  const { isConnected, envMode, enableEnvMode, syncFromGateway } = useConnectionStore();
  const { data: session, isError, error } = useSession();
  const sessionEnvMode = session?.openfga.mode === 'env';

  // The gateway decides the mode. Env mode drops any manual profile kept in the browser.
  useEffect(() => {
    if (!session) return;
    if (sessionEnvMode) enableEnvMode();
    else syncFromGateway().catch(() => {});
  }, [session, sessionEnvMode, enableEnvMode, syncFromGateway]);

  // Wait for Zustand to hydrate and for the session (a 401 redirects to Authentik)
  if (!hasHydrated || (!session && !isError)) return <Splash />;
  if (isError) return <Splash message={`Cannot reach the gateway: ${(error as Error).message}`} />;
  // Env mode is switched on in the effect above, render nothing until it has applied
  if (sessionEnvMode && !envMode) return <Splash />;

  const connectPath = envMode ? '/stores' : '/connect';

  return (
    <Routes>
      {/* Connection/Setup flow */}
      <Route
        path="/connect"
        element={envMode ? <Navigate to="/stores" replace /> : <ConnectionPage />}
      />
      <Route
        path="/stores"
        element={envMode ? <StoresPage /> : <Navigate to="/connect" replace />}
      />

      {/* Protected routes - require connection */}
      <Route path="/" element={isConnected ? <AppLayout /> : <Navigate to={connectPath} replace />}>
        <Route index element={<Navigate to="/dashboard" replace />} />
        <Route path="dashboard" element={<DashboardPage />} />
        <Route path="model" element={<ModelBrowserPage />} />
        <Route path="model/edit" element={<ModelEditorPage />} />
        <Route path="roles" element={<RoleManagementPage />} />
        <Route path="tuples" element={<TupleManagerPage />} />
        <Route path="explorer" element={<AccessExplorerPage />} />
        <Route path="hierarchy" element={<HierarchyManagerPage />} />
        <Route path="changes" element={<ChangesFeedPage />} />
        <Route path="settings" element={<SettingsPage />} />
      </Route>

      {/* Fallback */}
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

export default App;
