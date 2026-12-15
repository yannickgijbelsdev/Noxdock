import React from 'react';
import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { Toaster } from './components/ui/sonner';
import { ConfirmProvider } from './components/ConfirmDialog';
import Layout from './components/Layout';
import LoginPage, { InvitePage } from './pages/LoginPage';
import TasksPage from './pages/TasksPage';
import VaultPage from './pages/VaultPage';
import AgentPage from './pages/AgentPage';
import CustomersPage from './pages/CustomersPage';
import BillingPage from './pages/BillingPage';
import FlowsPage from './pages/FlowsPage';
import QueuePage from './pages/QueuePage';
import TicketsPage from './pages/TicketsPage';
import LivePage from './pages/LivePage';
import WidgetPage from './pages/WidgetPage';
import { StaffPage, PlatformsPage, AnnouncementsPage, AuditPage, SettingsPage } from './pages/AdminPages';
import { Loader2 } from './lib/icons';
import './App.css';

function Protected({ admin = false }) {
  const { staff, loading } = useAuth();
  const location = useLocation();
  if (loading) return <div className="min-h-screen clara-canvas-bg flex items-center justify-center"><Loader2 className="w-5 h-5 animate-spin text-zinc-400" /></div>;
  if (!staff) return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  return <Layout />;
}

function AdminOnly({ children }) {
  const { staff } = useAuth();
  return ['owner', 'admin'].includes(staff?.role) ? children : <Navigate to="/" replace />;
}

export default function App() {
  // The customer widget runs inside Clara / Campaigns / VDC (iframe) and needs no staff session.
  if (window.location.pathname.startsWith('/widget')) return <WidgetPage />;
  return (
    <AuthProvider>
      <ConfirmProvider>
        <BrowserRouter>
          <Routes>
            <Route path="/login" element={<LoginPage />} />
            <Route path="/invite/:token" element={<InvitePage />} />
            <Route element={<Protected />}>
              <Route path="/" element={<QueuePage />} />
              <Route path="/tickets" element={<TicketsPage />} />
              <Route path="/tickets/:id" element={<TicketsPage />} />
              <Route path="/live" element={<LivePage />} />
              <Route path="/tasks" element={<TasksPage />} />
              <Route path="/vault" element={<VaultPage />} />
              <Route path="/agent" element={<AgentPage />} />
              <Route path="/customers" element={<CustomersPage />} />
              <Route path="/customers/:id" element={<CustomersPage />} />
              <Route path="/billing" element={<BillingPage />} />
              <Route path="/flows" element={<FlowsPage />} />
              <Route path="/flows/:id" element={<FlowsPage />} />
              <Route path="/announcements" element={<AnnouncementsPage />} />
              <Route path="/staff" element={<AdminOnly><StaffPage /></AdminOnly>} />
              <Route path="/platforms" element={<AdminOnly><PlatformsPage /></AdminOnly>} />
              <Route path="/audit" element={<AdminOnly><AuditPage /></AdminOnly>} />
              <Route path="/settings" element={<AdminOnly><SettingsPage /></AdminOnly>} />
            </Route>
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </BrowserRouter>
        <Toaster />
      </ConfirmProvider>
    </AuthProvider>
  );
}
