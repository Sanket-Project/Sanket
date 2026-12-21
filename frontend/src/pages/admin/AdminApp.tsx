import { Route, Routes } from "react-router";
import { AdminRoute } from "@/components/admin/AdminRoute";
import { AdminShell } from "@/components/admin/AdminShell";
import { SanketAstryx } from "@/components/astryx/SanketAstryx";
import { NotFoundPage } from "@/pages/NotFound";
import { AdminAuditPage } from "./AdminAudit";
import { AdminCustomerPage } from "./AdminCustomer";
import { AdminCustomersPage } from "./AdminCustomers";
import { AdminHealthPage } from "./AdminHealth";
import { AdminLoginPage } from "./AdminLogin";
import { AdminOverviewPage } from "./AdminOverview";
import { AdminSecurityPage } from "./AdminSecurity";

/** Mounted at /admin/* as one lazy chunk; never linked from the customer app. */
export default function AdminApp() {
  return (
    <SanketAstryx>
      <Routes>
        <Route path="login" element={<AdminLoginPage />} />
        <Route element={<AdminRoute><AdminShell /></AdminRoute>}>
          <Route index element={<AdminOverviewPage />} />
          <Route path="customers" element={<AdminCustomersPage />} />
          <Route path="customers/:id/:tab?" element={<AdminCustomerPage />} />
          <Route path="health" element={<AdminHealthPage />} />
          <Route path="audit" element={<AdminAuditPage />} />
          <Route path="security" element={<AdminSecurityPage />} />
          <Route path="*" element={<NotFoundPage />} />
        </Route>
      </Routes>
    </SanketAstryx>
  );
}
