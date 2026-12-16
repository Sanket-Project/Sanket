import { Route, Routes } from "react-router";
import { AdminRoute } from "@/components/admin/AdminRoute";
import { AdminShell } from "@/components/admin/AdminShell";
import { SanketAstryx } from "@/components/astryx/SanketAstryx";
import { NotFoundPage } from "@/pages/NotFound";
import { AdminHomePage } from "./AdminHome";
import { AdminLoginPage } from "./AdminLogin";
import { AdminSecurityPage } from "./AdminSecurity";

/** Mounted at /admin/* as one lazy chunk; never linked from the customer app. */
export default function AdminApp() {
  return (
    <SanketAstryx>
      <Routes>
        <Route path="login" element={<AdminLoginPage />} />
        <Route element={<AdminRoute><AdminShell /></AdminRoute>}>
          <Route index element={<AdminHomePage />} />
          <Route path="security" element={<AdminSecurityPage />} />
          <Route path="*" element={<NotFoundPage />} />
        </Route>
      </Routes>
    </SanketAstryx>
  );
}
