import { Outlet } from "react-router";
import { Sidebar } from "@/components/layout/Sidebar";
import { TopBar } from "@/components/layout/TopBar";
import { useWorkspaceIndustry } from "@/hooks/useWorkspaceIndustry";
import { useSidebarStore } from "@/stores/sidebar";
import { SubscriptionGate } from "@/components/auth/SubscriptionGate";
import { SetupBanner } from "@/components/onboarding/SetupBanner";
import { ScrollManager } from "@/components/layout/ScrollManager";
import { AssistantLauncher } from "@/components/ai/AssistantLauncher";
import { QuickActions } from "@/components/layout/QuickActions";
import { PageActionsScope } from "@/components/ui/PageActions";

export const AppShell = () => {
  const industry = useWorkspaceIndustry();
  const { collapsed } = useSidebarStore();

  return (
    <div
      id="app-shell-root"
      className="flex h-dvh w-full overflow-hidden relative"
      data-industry={industry}
      style={{ "--sidebar-w": collapsed ? "72px" : "244px" } as React.CSSProperties}
    >
      {/* Skip-to-main for keyboard users */}
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:absolute focus:top-4 focus:left-4 focus:z-[100] focus:px-4 focus:py-2 focus:bg-indigo-600 focus:text-white focus:rounded-lg focus:text-sm focus:font-semibold focus:shadow-lg"
      >
        Skip to main content
      </a>

      {/* Static app wash: soft light fields that the frosted panels blur (spec §4.2). Never animated. */}
      <div className="app-wash" aria-hidden="true" />

      <Sidebar />
      <ScrollManager />

      {/* Made inert while the mobile navigation drawer is open (see Sidebar). */}
      <div id="app-main-column" className="relative z-10 min-w-0 flex-1 flex flex-col overflow-hidden h-full">
        <TopBar />
        <main
          id="main-content"
          tabIndex={-1}
          // pb-24 keeps the last page controls clear of the floating Sanket AI button.
          className="min-w-0 flex-1 overflow-y-auto px-2 pb-24 pt-2 md:px-3 lg:px-2.5 lg:pt-2 animate-fade-in relative z-10 outline-none"
        >
          <div className="workspace-page mx-auto w-full max-w-[1480px]">
            <SetupBanner />
            <SubscriptionGate>
              <PageActionsScope><Outlet /></PageActionsScope>
              {/* Inside the gate like the chat bar it replaces; it portals itself to the viewport corner. */}
              <AssistantLauncher />
            </SubscriptionGate>
          </div>
        </main>
      </div>
      <QuickActions />
    </div>
  );
};
