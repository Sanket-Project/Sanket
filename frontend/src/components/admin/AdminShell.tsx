import { forwardRef, type AnchorHTMLAttributes } from "react";
import { Link, Outlet, useLocation, useNavigate } from "react-router";
import { AppShell } from "@astryxdesign/core/AppShell";
import { Badge } from "@astryxdesign/core/Badge";
import { Button } from "@astryxdesign/core/Button";
import type { IconType } from "@astryxdesign/core/Icon";
import { Layout, LayoutContent } from "@astryxdesign/core/Layout";
import { SideNav, SideNavHeading, SideNavItem, SideNavSection } from "@astryxdesign/core/SideNav";
import { HStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { Activity, Building2, FileText, LayoutDashboard, ShieldCheck, type AppIcon } from "@/components/ui/icons";
import { useAuthStore } from "@/stores/auth";
import { GlobalSearch } from "./GlobalSearch";
import { ENVIRONMENT_LABEL, ROLE_LABEL } from "./labels";
import { NotificationsBell } from "./NotificationsBell";
import { useAdminPrincipal } from "./principal";

/** Checked by scripts/check-admin-chunk.mjs: must never appear in the customer entry bundle. */
export const ADMIN_CONSOLE_MARKER = "sanket-platform-admin-console";

const asNavIcon = (icon: AppIcon) => icon as unknown as IconType;

const RouterLink = forwardRef<HTMLAnchorElement, AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }>(
  function RouterLink({ href, ...rest }, ref) {
    return <Link ref={ref} to={href} {...rest} />;
  },
);

const NAV = [
  { href: "/admin", label: "Overview", icon: LayoutDashboard, exact: true },
  { href: "/admin/customers", label: "Customers", icon: Building2, exact: false },
  { href: "/admin/health", label: "System health", icon: Activity, exact: false },
  { href: "/admin/audit", label: "Audit log", icon: FileText, exact: false },
  { href: "/admin/security", label: "Security", icon: ShieldCheck, exact: false },
] as const;

export function AdminShell() {
  const principal = useAdminPrincipal();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const logout = useAuthStore((state) => state.logout);
  const mfaPending = principal.mfa_required && !principal.mfa_satisfied;

  async function signOut() {
    await logout();
    navigate("/admin/login", { replace: true });
  }

  return (
    <div data-console={ADMIN_CONSOLE_MARKER} className="flex min-h-dvh min-w-0 flex-col">
      <header className="sticky top-0 z-20 border-b border-line bg-surface px-4 py-2">
        <HStack gap={3} hAlign="between" vAlign="center" wrap="wrap">
          <HStack gap={2} vAlign="center" wrap="wrap">
            <Text type="label" weight="semibold">INTERNAL · PLATFORM CONSOLE</Text>
            <Badge label={ENVIRONMENT_LABEL[principal.environment] ?? principal.environment}
                   variant={principal.environment === "production" ? "error" : "neutral"} />
          </HStack>
          {/* Until MFA is done every console read is refused; the Security page is all there is. */}
          {mfaPending ? null : <GlobalSearch />}
          <HStack gap={2} vAlign="center" wrap="wrap">
            {mfaPending ? null : <NotificationsBell />}
            <Text weight="medium">{principal.full_name}</Text>
            <Text color="secondary">{ROLE_LABEL[principal.role]}</Text>
            <Button label="Sign out" size="sm" onClick={() => void signOut()} />
          </HStack>
        </HStack>
      </header>
      <AppShell
        contentPadding={0}
        mobileNav={{ breakpoint: "lg" }}
        sideNav={
          <SideNav collapsible header={<SideNavHeading heading="SANKET platform" />}>
            <SideNavSection title="Console" isHeaderHidden>
              {NAV.map((item) => (
                <SideNavItem
                  key={item.href}
                  as={RouterLink}
                  href={item.href}
                  label={item.label}
                  icon={asNavIcon(item.icon)}
                  isSelected={item.exact ? pathname === item.href : pathname.startsWith(item.href)}
                />
              ))}
            </SideNavSection>
          </SideNav>
        }
      >
        <Layout height="auto" contentWidth="100%" content={<LayoutContent padding={6}><Outlet /></LayoutContent>} />
      </AppShell>
    </div>
  );
}
