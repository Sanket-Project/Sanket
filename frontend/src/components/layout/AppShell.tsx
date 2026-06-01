import { Outlet } from "react-router-dom";
import { Sidebar } from "@/components/layout/Sidebar";
import { TopBar } from "@/components/layout/TopBar";
import { useIndustryStore } from "@/stores/industry";

export const AppShell = () => {
  const industry = useIndustryStore((s) => s.activeIndustry);

  return (
    <div className="flex h-screen w-screen overflow-hidden relative" data-industry={industry}>
      {/* Animated gradient background */}
      <div className="motion-bg" />

      {/* Decorative blobs for depth */}
      <div
        className="pointer-events-none fixed top-[-20%] right-[-10%] w-[600px] h-[600px] rounded-full opacity-[0.035] blur-3xl"
        style={{ background: "radial-gradient(circle, #7c3aed 0%, transparent 70%)" }}
      />
      <div
        className="pointer-events-none fixed bottom-[-20%] left-[15%] w-[500px] h-[500px] rounded-full opacity-[0.03] blur-3xl"
        style={{ background: "radial-gradient(circle, #0891b2 0%, transparent 70%)" }}
      />

      <Sidebar />

      <div className="flex-1 flex flex-col overflow-hidden">
        <TopBar />
        <main className="flex-1 overflow-y-auto p-6 lg:p-8 animate-fade-in relative z-10">
          <Outlet />
        </main>
      </div>
    </div>
  );
};
