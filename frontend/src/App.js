import React from 'react';
import { BrowserRouter, Routes, Route, Navigate, Outlet, useLocation } from 'react-router-dom';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { Toaster } from './components/ui/sonner';
import { ConfirmProvider } from './components/ConfirmDialog';
import Layout from './components/Layout';
import LoginPage, { InvitePage } from './pages/LoginPage';
import TasksPage from './pages/TasksPage';
import VaultPage from './pages/VaultPage';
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
import OrdersPage from './pages/OrdersPage';
import ManagerSettingsPage from './pages/ManagerSettingsPage';
import VpnCheck from './components/VpnCheck';
import ClockPage, { TapPage } from './pages/ClockPage';
import ClockGate from './components/ClockGate';
import KioskPage from './pages/KioskPage';
import PrintersPage from './pages/PrintersPage';
import OfficePage from './pages/OfficePage';
import OpenAppPage from './pages/OpenAppPage';

/* Signed in. Without `bare` you must be clocked in as well before anything of Noxdock opens; `plain` has no menu around it. */
function Protected({ bare = false, plain = false }) {
  const { staff, loading } = useAuth();
  const location = useLocation();
  if (loading) return <div className="min-h-screen clara-canvas-bg flex items-center justify-center"><Loader2 className="w-5 h-5 animate-spin text-zinc-400" /></div>;
  if (!staff) return <Navigate to="/login" replace state={{ from: location.pathname + location.search + location.hash }} />;
  if (plain) return <ClockGate><Outlet /></ClockGate>;
  return bare ? <main className="min-h-screen clara-canvas-bg px-6 py-10"><Outlet /></main> : <ClockGate><Layout /></ClockGate>;
}

function AdminOnly({ children }) {
  const { staff } = useAuth();
  return ['owner', 'admin'].includes(staff?.role) ? children : <Navigate to="/" replace />;
}

/* A page this colleague may not open (Koodh Support staff → Pages) sends them back to the Queue. */
function ManagerOnly({ children }) {
  const { staff } = useAuth();
  return staff?.manager ? children : <Navigate to="/" replace />;
}

/* The page Agent is now in the office; old links keep working. */
function ToOffice() {
  const { search } = useLocation();
  return <Navigate to={`/office${search || '?runs=1'}`} replace />;
}

function PageOnly({ page, children }) {
  const { staff } = useAuth();
  return !staff?.pages || [page].flat().some((p) => staff.pages.includes(p)) ? children : <Navigate to="/" replace />;
}

export default function App() {
  // The customer widget runs inside Clara / Campaigns / VDC (iframe) and needs no staff session.
  if (window.location.pathname.startsWith('/widget')) return <WidgetPage />;
  // A time clock (tablet or PC with a badge reader) has a token of its own and no staff session either.
  if (window.location.pathname === '/kiosk') return <KioskPage />;
  return (
    <AuthProvider>
      <ConfirmProvider>
        <VpnCheck>
        <BrowserRouter>
          <Routes>
            <Route path="/login" element={<LoginPage />} />
            <Route path="/invite/:token" element={<InvitePage />} />
            <Route element={<Protected bare />}><Route path="/clock/tap" element={<TapPage />} /></Route>
            <Route element={<Protected plain />}><Route path="/open/:pid" element={<OpenAppPage />} /></Route>
            <Route element={<Protected />}>
              <Route path="/" element={<QueuePage />} />
              <Route path="/tickets" element={<PageOnly page="tickets"><TicketsPage /></PageOnly>} />
              <Route path="/tickets/:id" element={<PageOnly page="tickets"><TicketsPage /></PageOnly>} />
              <Route path="/orders" element={<PageOnly page="orders"><OrdersPage /></PageOnly>} />
              <Route path="/orders/:id" element={<PageOnly page="orders"><OrdersPage /></PageOnly>} />
              <Route path="/live" element={<PageOnly page="live"><LivePage /></PageOnly>} />
              <Route path="/tasks" element={<PageOnly page="tasks"><TasksPage /></PageOnly>} />
              <Route path="/clock" element={<ClockPage />} />
              <Route path="/printers" element={<PrintersPage />} />
              <Route path="/vault" element={<PageOnly page="vault"><VaultPage /></PageOnly>} />
              <Route path="/agent" element={<ToOffice />} />
              <Route path="/office" element={<PageOnly page={['agent', 'flows']}><OfficePage /></PageOnly>} />
              <Route path="/customers" element={<PageOnly page="customers"><CustomersPage /></PageOnly>} />
              <Route path="/customers/:id" element={<PageOnly page="customers"><CustomersPage /></PageOnly>} />
              <Route path="/billing" element={<PageOnly page="billing"><BillingPage /></PageOnly>} />
              <Route path="/flows" element={<PageOnly page="flows"><FlowsPage /></PageOnly>} />
              <Route path="/flows/:id" element={<PageOnly page="flows"><FlowsPage /></PageOnly>} />
              <Route path="/announcements" element={<PageOnly page="announcements"><AnnouncementsPage /></PageOnly>} />
              <Route path="/staff" element={<AdminOnly><StaffPage /></AdminOnly>} />
              <Route path="/platforms" element={<AdminOnly><PlatformsPage /></AdminOnly>} />
              <Route path="/audit" element={<AdminOnly><AuditPage /></AdminOnly>} />
              <Route path="/manager" element={<ManagerOnly><ManagerSettingsPage /></ManagerOnly>} />
              <Route path="/settings" element={<AdminOnly><SettingsPage /></AdminOnly>} />
            </Route>
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </BrowserRouter>
        </VpnCheck>
        <Toaster />
      </ConfirmProvider>
    </AuthProvider>
  );
}
