import { lazy, Suspense, useEffect, useState } from "react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router";
import { ReactQueryDevtools } from "@tanstack/react-query-devtools";
import { Toaster } from "react-hot-toast";

import { useAuthStore } from "@/stores/auth";
import { ProtectedRoute } from "@/components/auth/ProtectedRoute";
import { OnboardingGate } from "@/components/auth/OnboardingGate";
import { IndustryRoute } from "@/components/auth/IndustryRoute";
import { AppShell } from "@/components/layout/AppShell";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { IdentityQueryProvider } from "@/components/auth/IdentityQueryProvider";
import { SkeletonCard } from "@/components/ui/Skeleton";

// Heavy pages — code split to keep the initial bundle lean
const LoginPage = lazy(() =>
  import("@/pages/Login").then((m) => ({ default: m.LoginPage }))
);
const CookiesPage = lazy(() => import("@/pages/Legal").then((m) => ({ default: m.CookiesPage })));
const SubprocessorsPage = lazy(() => import("@/pages/Legal").then((m) => ({ default: m.SubprocessorsPage })));
const ContactPage = lazy(() => import("@/pages/Legal").then((m) => ({ default: m.ContactPage })));
const TermsPage = lazy(() =>
  import("@/pages/Legal").then((m) => ({ default: m.TermsPage }))
);
const PrivacyPolicyPage = lazy(() =>
  import("@/pages/Legal").then((m) => ({ default: m.PrivacyPolicyPage }))
);
const Dashboard = lazy(() =>
  import("@/pages/Dashboard").then((m) => ({ default: m.Dashboard }))
);
const ProductsPage = lazy(() =>
  import("@/pages/Products").then((m) => ({ default: m.ProductsPage }))
);
const SkusPage = lazy(() =>
  import("@/pages/Skus").then((m) => ({ default: m.SkusPage }))
);
// Forecasts and Hybrid are one area with two tabs (forecast-first redesign, 16 Nov 2026).
const ForecastsArea = lazy(() =>
  import("@/pages/ForecastsArea").then((m) => ({ default: m.ForecastsArea }))
);
const SettingsPage = lazy(() =>
  import("@/pages/Settings").then((m) => ({ default: m.SettingsPage }))
);
const IntegrationsPage = lazy(() =>
  import("@/pages/Integrations").then((m) => ({ default: m.IntegrationsPage }))
);
const LiveSalesPage = lazy(() =>
  import("@/pages/LiveSales").then((m) => ({ default: m.LiveSalesPage }))
);
const PharmaBatchesPage = lazy(() =>
  import("@/pages/PharmaBatches").then((m) => ({ default: m.PharmaBatchesPage }))
);
const ProductDetailPage = lazy(() =>
  import("@/pages/detail/ProductDetail").then((m) => ({ default: m.ProductDetailPage }))
);
const SkuDetailPage = lazy(() =>
  import("@/pages/detail/SkuDetail").then((m) => ({ default: m.SkuDetailPage }))
);
const BillingPage = lazy(() =>
  import("@/pages/Billing").then((m) => ({ default: m.BillingPage }))
);
const WebhooksPage = lazy(() =>
  import("@/pages/Webhooks").then((m) => ({ default: m.WebhooksPage }))
);
const TrendAnalysisPage = lazy(() =>
  import("@/pages/TrendAnalysis").then((m) => ({ default: m.TrendAnalysisPage }))
);
const ShortageAlertsPage = lazy(() =>
  import("@/pages/ShortageAlerts").then((m) => ({ default: m.ShortageAlertsPage }))
);
const FinancialImpactPage = lazy(() =>
  import("@/pages/FinancialImpact").then((m) => ({ default: m.FinancialImpactPage }))
);
const SalesAnalyticsPage = lazy(() =>
  import("@/pages/SalesAnalytics").then((m) => ({ default: m.SalesAnalyticsPage }))
);
const InventoryPage = lazy(() =>
  import("@/pages/Inventory").then((m) => ({ default: m.InventoryPage }))
);
const ForgotPasswordPage = lazy(() =>
  import("@/pages/ForgotPassword").then((m) => ({ default: m.ForgotPasswordPage }))
);
const ResetPasswordPage = lazy(() =>
  import("@/pages/ResetPassword").then((m) => ({ default: m.ResetPasswordPage }))
);
const AcceptInvitePage = lazy(() =>
  import("@/pages/AcceptInvite").then((m) => ({ default: m.AcceptInvitePage }))
);
const ProfilePage = lazy(() =>
  import("@/pages/Profile").then((m) => ({ default: m.ProfilePage }))
);
const NotFoundPage = lazy(() =>
  import("@/pages/NotFound").then((m) => ({ default: m.NotFoundPage }))
);
const OnboardingPage = lazy(() =>
  import("@/pages/onboarding/OnboardingPage").then((m) => ({ default: m.OnboardingPage }))
);
const DecisionsPage = lazy(() =>
  import("@/pages/Decisions").then((m) => ({ default: m.DecisionsPage }))
);
const BuyingSheetPage = lazy(() =>
  import('@/pages/BuyingSheet').then((m) => ({ default: m.BuyingSheetPage }))
);
const ROIDashboardPage = lazy(() =>
  import("@/pages/ROIDashboard").then((m) => ({ default: m.ROIDashboardPage }))
);
const DataQualityPage = lazy(() =>
  import("@/pages/DataQuality").then((m) => ({ default: m.DataQualityPage }))
);
const NotificationsPage = lazy(() =>
  import("@/pages/Notifications").then((m) => ({ default: m.NotificationsPage }))
);
// Release admin moved into Settings > Administration; old links land there.
const LegacyReleaseAdminRedirect = lazy(() =>
  import("@/pages/Settings").then((m) => ({ default: m.LegacyReleaseAdminRedirect }))
);
// The platform console: its own chunk, never linked from the customer app.
const AdminApp = lazy(() => import("@/pages/admin/AdminApp"));

/** Consistent loading fallback for all lazy-loaded pages */
const PageFallback = () => (
  <div className="space-y-4 p-8">
    <SkeletonCard />
    <SkeletonCard />
    <SkeletonCard />
  </div>
);

function OfflineBanner() {
  const [online, setOnline] = useState(navigator.onLine);
  useEffect(() => {
    const sync = () => setOnline(navigator.onLine);
    window.addEventListener("online", sync);
    window.addEventListener("offline", sync);
    return () => {
      window.removeEventListener("online", sync);
      window.removeEventListener("offline", sync);
    };
  }, []);
  if (online) return null;
  return <div role="status" className="fixed inset-x-0 top-0 z-[100] bg-amber-100 p-2 text-center text-sm text-amber-950">
    You’re offline. Reconnect to see the latest data.
  </div>;
}

export default function App() {
  // Kick off the one-time auth bootstrap (Firebase listener / dev-session
  // restore) as early as possible so route guards resolve without flicker.
  useEffect(() => {
    useAuthStore.getState().bootstrap();
  }, []);

  return (
    <BrowserRouter basename={import.meta.env.BASE_URL}>
      {/* Query cache is scoped to the signed-in identity (deep audit F1). */}
      <IdentityQueryProvider>
        <Routes>
          <Route path="/contact" element={<ErrorBoundary><Suspense fallback={<PageFallback />}><ContactPage /></Suspense></ErrorBoundary>} />
          <Route path="/subprocessors" element={<ErrorBoundary><Suspense fallback={<PageFallback />}><SubprocessorsPage /></Suspense></ErrorBoundary>} />
          <Route path="/cookies" element={<ErrorBoundary><Suspense fallback={<PageFallback />}><CookiesPage /></Suspense></ErrorBoundary>} />
          <Route
            path="/"
            element={
              <ErrorBoundary>
                <Suspense fallback={<PageFallback />}>
                  <Navigate to="/login" replace />
                </Suspense>
              </ErrorBoundary>
            }
          />
          <Route
            path="/login"
            element={
              <ErrorBoundary>
                <Suspense fallback={<PageFallback />}>
                  <LoginPage />
                </Suspense>
              </ErrorBoundary>
            }
          />
          <Route
            path="/terms"
            element={
              <ErrorBoundary>
                <Suspense fallback={<PageFallback />}>
                  <TermsPage />
                </Suspense>
              </ErrorBoundary>
            }
          />
          <Route
            path="/privacy"
            element={
              <ErrorBoundary>
                <Suspense fallback={<PageFallback />}>
                  <PrivacyPolicyPage />
                </Suspense>
              </ErrorBoundary>
            }
          />
          <Route
            path="/forgot-password"
            element={
              <ErrorBoundary>
                <Suspense fallback={<PageFallback />}>
                  <ForgotPasswordPage />
                </Suspense>
              </ErrorBoundary>
            }
          />
          <Route
            path="/reset-password"
            element={
              <ErrorBoundary>
                <Suspense fallback={<PageFallback />}>
                  <ResetPasswordPage />
                </Suspense>
              </ErrorBoundary>
            }
          />
          {/* Public: the invitee has no account until this page creates one.
              The invite link has always pointed here and nothing served it. */}
          <Route
            path="/accept-invite"
            element={
              <ErrorBoundary>
                <Suspense fallback={<PageFallback />}>
                  <AcceptInvitePage />
                </Suspense>
              </ErrorBoundary>
            }
          />
          <Route
            path="/onboarding"
            element={
              <ProtectedRoute>
                <ErrorBoundary>
                  <Suspense fallback={<PageFallback />}>
                    <OnboardingPage />
                  </Suspense>
                </ErrorBoundary>
              </ProtectedRoute>
            }
          />
          {/* The layout itself needs a boundary, not just the leaf routes:
              AppShell, Sidebar and TopBar all read the workspace industry, and
              an exception there unmounts the whole tree to a blank page. */}
          <Route
            path="/workspace"
            element={
              <ErrorBoundary>
                <ProtectedRoute>
                  <OnboardingGate>
                    <AppShell />
                  </OnboardingGate>
                </ProtectedRoute>
              </ErrorBoundary>
            }
          >
            <Route index element={<ErrorBoundary><Suspense fallback={<PageFallback />}><Dashboard /></Suspense></ErrorBoundary>} />
            <Route path="products" element={<ErrorBoundary><Suspense fallback={<PageFallback />}><ProductsPage /></Suspense></ErrorBoundary>} />
            <Route path="products/:id" element={<ErrorBoundary><Suspense fallback={<PageFallback />}><ProductDetailPage /></Suspense></ErrorBoundary>} />
            <Route path="skus" element={<ErrorBoundary><Suspense fallback={<PageFallback />}><SkusPage /></Suspense></ErrorBoundary>} />
            <Route path="skus/:id" element={<ErrorBoundary><Suspense fallback={<PageFallback />}><SkuDetailPage /></Suspense></ErrorBoundary>} />
            <Route path="inventory" element={<ErrorBoundary><Suspense fallback={<PageFallback />}><InventoryPage /></Suspense></ErrorBoundary>} />
            <Route path="trends" element={<ErrorBoundary><Suspense fallback={<PageFallback />}><TrendAnalysisPage /></Suspense></ErrorBoundary>} />
            <Route path="forecasts" element={<ErrorBoundary><Suspense fallback={<PageFallback />}><ForecastsArea tab="standard" /></Suspense></ErrorBoundary>} />
            <Route path="forecasts/hybrid" element={<ErrorBoundary><Suspense fallback={<PageFallback />}><ForecastsArea tab="hybrid" /></Suspense></ErrorBoundary>} />
            <Route path="alerts" element={<ErrorBoundary><Suspense fallback={<PageFallback />}><ShortageAlertsPage /></Suspense></ErrorBoundary>} />
            <Route path="sales-analytics" element={<ErrorBoundary><Suspense fallback={<PageFallback />}><SalesAnalyticsPage /></Suspense></ErrorBoundary>} />
            <Route path="live-sales" element={<ErrorBoundary><Suspense fallback={<PageFallback />}><LiveSalesPage /></Suspense></ErrorBoundary>} />
            <Route path="financial" element={<ErrorBoundary><Suspense fallback={<PageFallback />}><FinancialImpactPage /></Suspense></ErrorBoundary>} />
            <Route path="buying-sheet" element={<ErrorBoundary><Suspense fallback={<PageFallback />}><BuyingSheetPage /></Suspense></ErrorBoundary>} />
            <Route path="decisions" element={<ErrorBoundary><Suspense fallback={<PageFallback />}><DecisionsPage /></Suspense></ErrorBoundary>} />
            <Route path="roi" element={<ErrorBoundary><Suspense fallback={<PageFallback />}><ROIDashboardPage /></Suspense></ErrorBoundary>} />
            <Route path="data-quality" element={<ErrorBoundary><Suspense fallback={<PageFallback />}><DataQualityPage /></Suspense></ErrorBoundary>} />
            <Route path="notifications" element={<ErrorBoundary><Suspense fallback={<PageFallback />}><NotificationsPage /></Suspense></ErrorBoundary>} />
            {/* Industry-scoped. The sidebar already hides this for other
                workspaces; the guard covers a typed URL, and the server
                answers 403 regardless. */}
            <Route path="pharma/batches" element={<ErrorBoundary><IndustryRoute industry="pharma"><Suspense fallback={<PageFallback />}><PharmaBatchesPage /></Suspense></IndustryRoute></ErrorBoundary>} />
            <Route path="billing" element={<ErrorBoundary><Suspense fallback={<PageFallback />}><BillingPage /></Suspense></ErrorBoundary>} />
            <Route path="webhooks" element={<ErrorBoundary><Suspense fallback={<PageFallback />}><WebhooksPage /></Suspense></ErrorBoundary>} />
            <Route path="integrations" element={<ErrorBoundary><Suspense fallback={<PageFallback />}><IntegrationsPage /></Suspense></ErrorBoundary>} />
            <Route path="settings" element={<ErrorBoundary><Suspense fallback={<PageFallback />}><SettingsPage /></Suspense></ErrorBoundary>} />
            <Route path="admin" element={<Suspense fallback={<PageFallback />}><LegacyReleaseAdminRedirect /></Suspense>} />
            <Route path="profile" element={<ErrorBoundary><Suspense fallback={<PageFallback />}><ProfilePage /></Suspense></ErrorBoundary>} />
          </Route>
          <Route
            path="/admin/*"
            element={<ErrorBoundary><Suspense fallback={<PageFallback />}><AdminApp /></Suspense></ErrorBoundary>}
          />
          {/* 404 — show a proper page instead of silently redirecting */}
          <Route
            path="*"
            element={
              <Suspense fallback={null}>
                <NotFoundPage />
              </Suspense>
            }
          />
        </Routes>
        {/* Opt-in locally so the developer control never appears in product QA. */}
        {import.meta.env.DEV && import.meta.env.VITE_SHOW_QUERY_DEVTOOLS === "true" && (
          <ReactQueryDevtools initialIsOpen={false} buttonPosition="bottom-left" />
        )}
      </IdentityQueryProvider>

      <OfflineBanner />
      <Toaster
        position="top-right"
        toastOptions={{
          style: {
            background: "var(--surface)",
            color: "var(--text)",
            border: "1px solid var(--border)",
            fontSize: 13,
          },
        }}
      />
    </BrowserRouter>
  );
}
