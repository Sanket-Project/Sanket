import clsx from "clsx";
import { Shirt, Cpu, Pill, Sprout } from "lucide-react";
import { useIndustryStore } from "@/stores/industry";
import { useQueryClient } from "@tanstack/react-query";
import type { IndustryCode } from "@/types/api";

const OPTIONS: {
  code: IndustryCode;
  label: string;
  Icon: typeof Shirt;
  accent: string;
  bg: string;
  activeBg: string;
  activeText: string;
}[] = [
  {
    code: "fashion",
    label: "Fashion",
    Icon: Shirt,
    accent: "#7c3aed",
    bg: "hover:bg-violet-50",
    activeBg: "bg-white",
    activeText: "text-violet-700",
  },
  {
    code: "electronics",
    label: "Electronics",
    Icon: Cpu,
    accent: "#0891b2",
    bg: "hover:bg-cyan-50",
    activeBg: "bg-white",
    activeText: "text-cyan-700",
  },
  {
    code: "pharma",
    label: "Pharma",
    Icon: Pill,
    accent: "#059669",
    bg: "hover:bg-emerald-50",
    activeBg: "bg-white",
    activeText: "text-emerald-700",
  },
  {
    code: "agrocenter",
    label: "Agrocenter",
    Icon: Sprout,
    accent: "#16a34a",
    bg: "hover:bg-green-50",
    activeBg: "bg-white",
    activeText: "text-green-700",
  },
];

export const IndustrySwitcher = () => {
  const active = useIndustryStore((s) => s.activeIndustry);
  const set = useIndustryStore((s) => s.setIndustry);
  const qc = useQueryClient();

  const change = (code: IndustryCode) => {
    set(code);
    qc.invalidateQueries();
  };

  return (
    <div
      className="inline-flex items-center p-1 rounded-xl gap-0.5"
      style={{
        background: "rgba(241,245,249,0.8)",
        border: "1px solid rgba(226,232,240,0.8)",
        boxShadow: "inset 0 1px 3px rgba(0,0,0,0.05)",
      }}
    >
      {OPTIONS.map(({ code, label, Icon, activeBg, activeText, bg }) => {
        const isActive = active === code;
        return (
          <button
            key={code}
            onClick={() => change(code)}
            className={clsx(
              "inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[12px] font-semibold transition-all duration-200 select-none",
              isActive
                ? clsx(activeBg, activeText, "shadow-sm")
                : clsx("text-slate-400 hover:text-slate-700", bg),
            )}
            style={
              isActive
                ? {
                    boxShadow:
                      "0 1px 4px rgba(0,0,0,0.10), inset 0 1px 0 rgba(255,255,255,1)",
                  }
                : undefined
            }
          >
            <Icon size={13} />
            {label}
          </button>
        );
      })}
    </div>
  );
};
