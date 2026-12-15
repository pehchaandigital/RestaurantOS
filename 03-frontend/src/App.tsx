import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider, useAuth } from './lib/auth';
import { ToastProvider } from './lib/toast';
import { AnalyticsPage } from './pages/admin/AnalyticsPage';
import { AdminLayout } from './pages/admin/AdminLayout';
import { CustomersPage } from './pages/admin/CustomersPage';
import { DashboardOverview } from './pages/admin/DashboardOverview';
import { FloorManagerPage } from './pages/admin/FloorManagerPage';
import { InventoryPage } from './pages/admin/InventoryPage';
import { MenuManagerPage } from './pages/admin/MenuManagerPage';
import { OrdersMonitorPage } from './pages/admin/OrdersMonitorPage';
import { ReservationsPage } from './pages/admin/ReservationsPage';
import { SettingsBrandingPage } from './pages/admin/SettingsBrandingPage';
import { StaffManagerPage } from './pages/admin/StaffManagerPage';
import { KitchenDisplayPage } from './pages/kds/KitchenDisplayPage';
import { LandingPage } from './pages/LandingPage';
import { LoginPage } from './pages/LoginPage';
import { OrderTrackPage } from './pages/OrderTrackPage';
import { PosCashierPage } from './pages/pos/PosCashierPage';
import { PublicMenuPage } from './pages/PublicMenuPage';
import { QrCodesSheetPage } from './pages/QrCodesSheetPage';
import { SuperAdminPage } from './pages/SuperAdminPage';
import { WaiterDashboardPage } from './pages/waiter/WaiterDashboardPage';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 10000,
      retry: 1,
    },
  },
});

function RequireAuth({
  children,
  superAdminOnly = false,
}: {
  children: React.ReactNode;
  superAdminOnly?: boolean;
}) {
  const { user, loading } = useAuth();
  if (loading) {
    return (
      <div className="flex min-h-[100dvh] items-center justify-center text-sm text-stone-500">
        Verifying session...
      </div>
    );
  }
  if (!user) return <Navigate to="/login" replace />;
  if (superAdminOnly && !user.isSuperAdmin) return <Navigate to="/" replace />;
  return <>{children}</>;
}

export function AppRoutes() {
  return (
    <Routes>
      <Route path="/" element={<LandingPage />} />
      <Route path="/login" element={<LoginPage />} />

      {/* Public Customer QR Menu & Live Order Tracker */}
      <Route path="/menu" element={<PublicMenuPage defaultSlug="the-urban-fork" />} />
      <Route path="/menu/order/:orderId" element={<OrderTrackPage defaultSlug="the-urban-fork" />} />
      <Route path="/r/:slug" element={<PublicMenuPage />} />
      <Route path="/r/:slug/order/:orderId" element={<OrderTrackPage />} />
      <Route path="/r/:slug/qr-codes" element={<QrCodesSheetPage />} />
      <Route path="/qr-codes" element={<QrCodesSheetPage />} />

      {/* Pehchaan Digital Super Admin */}
      <Route
        path="/super-admin"
        element={
          <RequireAuth superAdminOnly>
            <SuperAdminPage />
          </RequireAuth>
        }
      />

      {/* Restaurant Admin Dashboard */}
      <Route
        path="/admin/:restaurantId"
        element={
          <RequireAuth>
            <AdminLayout />
          </RequireAuth>
        }
      >
        <Route index element={<DashboardOverview />} />
        <Route path="floor" element={<FloorManagerPage />} />
        <Route path="orders" element={<OrdersMonitorPage />} />
        <Route path="menu" element={<MenuManagerPage />} />
        <Route path="reservations" element={<ReservationsPage />} />
        <Route path="inventory" element={<InventoryPage />} />
        <Route path="customers" element={<CustomersPage />} />
        <Route path="staff" element={<StaffManagerPage />} />
        <Route path="analytics" element={<AnalyticsPage />} />
        <Route path="settings" element={<SettingsBrandingPage />} />
      </Route>

      {/* Dedicated Station Interfaces */}
      <Route
        path="/kds/:restaurantId"
        element={
          <RequireAuth>
            <KitchenDisplayPage />
          </RequireAuth>
        }
      />
      <Route
        path="/waiter/:restaurantId"
        element={
          <RequireAuth>
            <WaiterDashboardPage />
          </RequireAuth>
        }
      />
      <Route
        path="/pos/:restaurantId"
        element={
          <RequireAuth>
            <PosCashierPage />
          </RequireAuth>
        }
      />

      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <ToastProvider>
          <BrowserRouter>
            <AppRoutes />
          </BrowserRouter>
        </ToastProvider>
      </AuthProvider>
    </QueryClientProvider>
  );
}

export default App;
