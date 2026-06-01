import clsx from "clsx";
import type { ReactNode } from "react";

export interface Column<T> {
  key: string;
  header: ReactNode;
  render: (row: T) => ReactNode;
  width?: string;
  align?: "left" | "right" | "center";
}

interface Props<T> {
  data: T[];
  columns: Column<T>[];
  empty?: ReactNode;
  rowKey: (row: T) => string;
  onRowClick?: (row: T) => void;
  className?: string;
}

export function Table<T>({
  data,
  columns,
  empty,
  rowKey,
  onRowClick,
  className,
}: Props<T>) {
  if (data.length === 0) {
    return (
      <div className="text-center text-slate-400 py-12 text-sm font-medium border border-dashed border-slate-200/60 rounded-2xl bg-slate-50/30">
        {empty ?? "No results."}
      </div>
    );
  }

  const alignCls = (a?: "left" | "right" | "center") =>
    a === "right" ? "text-right" : a === "center" ? "text-center" : "text-left";

  return (
    <div className={clsx("overflow-x-auto rounded-xl", className)}>
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-slate-200/80">
            {columns.map((c) => (
              <th
                key={c.key}
                style={c.width ? { width: c.width } : undefined}
                className={clsx(
                  "px-4 py-3 text-[10px] font-bold uppercase tracking-wider text-slate-400/90",
                  alignCls(c.align),
                )}
              >
                {c.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {data.map((row) => (
            <tr
              key={rowKey(row)}
              onClick={() => onRowClick?.(row)}
              className={clsx(
                "border-b border-slate-100 last:border-0 transition-all duration-200",
                onRowClick && "cursor-pointer hover:bg-slate-50/60 hover:translate-x-px",
              )}
            >
              {columns.map((c) => (
                <td
                  key={c.key}
                  className={clsx("px-4 py-3 text-slate-600 font-medium", alignCls(c.align))}
                >
                  {c.render(row)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
