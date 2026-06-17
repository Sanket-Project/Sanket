import { Outlet } from "react-router-dom";
import { Sidebar } from "@/components/layout/Sidebar";
import { TopBar } from "@/components/layout/TopBar";
import { useIndustryStore } from "@/stores/industry";
import { useSidebarStore } from "@/stores/sidebar";

export const AppShell = () => {
  const industry = useIndustryStore((s) => s.activeIndustry);
  const { collapsed } = useSidebarStore();

  return (
    <div
      className="flex h-screen w-screen overflow-hidden relative bg-canvas"
      data-industry={industry}
      style={{ "--sidebar-w": collapsed ? "72px" : "240px" } as React.CSSProperties}
    >
      {/* Skip-to-main for keyboard users */}
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:absolute focus:top-4 focus:left-4 focus:z-[100] focus:px-4 focus:py-2 focus:bg-violet-600 focus:text-white focus:rounded-lg focus:text-sm focus:font-semibold focus:shadow-lg"
      >
        Skip to main content
      </a>

      {/* Calm canvas with a single subtle accent wash (no mesh / noise / blobs) */}
      <div className="motion-bg" />

      <Sidebar />

      <div className="flex-1 flex flex-col overflow-hidden">
        <TopBar />
        <main
          id="main-content"
          tabIndex={-1}
          className="flex-1 overflow-y-auto p-6 lg:p-8 animate-fade-in relative z-10 outline-none"
        >
          <div className="mx-auto w-full max-w-[1440px]">
            <Outlet />
          </div>
        </main>
      </div>
    </div>
  );
};
