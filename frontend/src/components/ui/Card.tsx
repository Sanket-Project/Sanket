import clsx from "clsx";
import type { HTMLAttributes, ReactNode } from "react";

interface Props extends Omit<HTMLAttributes<HTMLDivElement>, "title"> {
  title?: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  padding?: "none" | "sm" | "md" | "lg";
  children: ReactNode;
}

export const Card = ({
  title,
  description,
  action,
  padding = "md",
  className,
  children,
  ...rest
}: Props) => {
  const padCls = { none: "p-0", sm: "p-4", md: "p-6", lg: "p-8" }[padding];

  return (
    <div
      {...rest}
      className={clsx(
        "glass rounded-2xl shadow-lg shadow-slate-200/70",
        padCls,
        className,
      )}
    >
      {(title || description || action) && (
        <div className="flex items-start justify-between gap-4 mb-5">
          <div>
            {title && (
              <h3 className="text-base font-semibold text-slate-900">{title}</h3>
            )}
            {description && (
              <p className="text-sm text-slate-500 mt-0.5">{description}</p>
            )}
          </div>
          {action}
        </div>
      )}
      {children}
    </div>
  );
};
