import clsx from "clsx";
import type { ReactNode } from "react";

interface Props {
  children: ReactNode;
  variant?: "default" | "success" | "warning" | "danger" | "info" | "primary";
  className?: string;
}

export const Badge = ({ children, variant = "default", className }: Props) => {
  const cls = {
    default: "bg-slate-100 text-slate-600 border-slate-200",
    success: "bg-emerald-50 text-emerald-700 border-emerald-200/60",
    warning: "bg-amber-50 text-amber-700 border-amber-200/60",
    danger: "bg-rose-50 text-rose-700 border-rose-200/60",
    info: "bg-cyan-50 text-cyan-700 border-cyan-200/60",
    primary: "bg-violet-50 text-violet-700 border-violet-200/60",
  }[variant];

  const showDot = variant === "success" || variant === "info" || variant === "primary";
  const dotColor = {
    success: "bg-emerald-500 shadow-emerald-400/50",
    info: "bg-cyan-500 shadow-cyan-400/50",
    primary: "bg-violet-500 shadow-violet-400/50",
    default: "",
    warning: "",
    danger: "",
  }[variant];

  return (
    <span
      className={clsx(
        "inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-bold tracking-wide uppercase border transition-all duration-200",
        cls,
        className,
      )}
    >
      {showDot && (
        <span className={clsx("h-1.5 w-1.5 rounded-full animate-pulse shrink-0 shadow-sm", dotColor)} />
      )}
      {children}
    </span>
  );
};
