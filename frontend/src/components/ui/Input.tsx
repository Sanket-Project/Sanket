import clsx from "clsx";
import type { InputHTMLAttributes, ReactNode } from "react";
import { forwardRef } from "react";

interface Props extends InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  error?: string;
  hint?: string;
  icon?: ReactNode;
}

export const Input = forwardRef<HTMLInputElement, Props>(
  ({ label, error, hint, icon, className, id, ...rest }, ref) => {
    const inputId = id ?? rest.name;
    return (
      <div className="w-full">
        {label && (
          <label htmlFor={inputId} className="label">
            {label}
          </label>
        )}
        <div className="relative">
          {icon && (
            <div className="absolute inset-y-0 left-3 flex items-center text-content-subtle pointer-events-none">
              {icon}
            </div>
          )}
          <input
            id={inputId}
            ref={ref}
            {...rest}
            className={clsx(
              "input",
              icon && "pl-10",
              error && "!border-rose-500",
              className,
            )}
          />
        </div>
        {error && (
          <p className="text-xs text-rose-500 mt-1.5">{error}</p>
        )}
        {!error && hint && (
          <p className="text-xs text-content-subtle mt-1.5">{hint}</p>
        )}
      </div>
    );
  },
);
Input.displayName = "Input";
