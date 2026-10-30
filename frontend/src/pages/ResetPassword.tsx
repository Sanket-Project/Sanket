import { useState, useEffect, type FormEvent } from "react";
import { useSearchParams, Link } from "react-router-dom";
import { Lock, CheckCircle2, XCircle, ArrowLeft } from "@/components/ui/icons";
import { AuthCard } from "@/components/auth/AuthCard";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";

/** 4-level password strength (same logic as Login.tsx) */
function getPasswordStrength(pw: string): { score: number; label: string; color: string } {
  if (!pw) return { score: 0, label: "", color: "" };
  let score = 0;
  if (pw.length >= 8) score++;
  if (pw.length >= 12) score++;
  if (/[A-Z]/.test(pw) && /[a-z]/.test(pw)) score++;
  if (/\d/.test(pw) && /[^A-Za-z0-9]/.test(pw)) score++;
  const labels = ["Weak", "Fair", "Good", "Strong"];
  const colors = ["bg-rose-500", "bg-amber-500", "bg-sky-500", "bg-emerald-500"];
  return { score, label: labels[score - 1] ?? "Weak", color: colors[score - 1] ?? "bg-rose-500" };
}

export const ResetPasswordPage = () => {
  const [searchParams] = useSearchParams();
  const oobCode = searchParams.get("oobCode") ?? "";
  const mode = searchParams.get("mode") ?? "";

  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [loading, setLoading] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const strength = getPasswordStrength(password);
  const mismatch = confirm.length > 0 && password !== confirm;
  const invalid = !oobCode || mode !== "resetPassword";

  useEffect(() => {
    if (invalid) {
      setError("This password-reset link is invalid or has already been used. Please request a new one.");
    }
  }, [invalid]);

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (mismatch) return;
    if (strength.score < 1) {
      setError("Password must be at least 8 characters.");
      return;
    }
    setError(null);
    setLoading(true);
    try {
      const { confirmPasswordReset } = await import("firebase/auth");
      const { firebaseAuth, firebaseEnabled } = await import("@/lib/firebase");
      if (!firebaseEnabled || !firebaseAuth) {
        throw new Error("Password reset requires Firebase authentication.");
      }
      await confirmPasswordReset(firebaseAuth, oobCode, password);
      setDone(true);
    } catch (err) {
      const code = (err as { code?: string })?.code;
      if (code === "auth/expired-action-code") {
        setError("This reset link has expired. Please request a new one.");
      } else if (code === "auth/invalid-action-code") {
        setError("This reset link is invalid or has already been used.");
      } else if (code === "auth/weak-password") {
        setError("Password is too weak. Use at least 8 characters with a mix of letters, numbers, and symbols.");
      } else {
        setError((err as { message?: string })?.message ?? "Failed to reset password. Please try again.");
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthCard id="reset-password-form">
        {done ? (
          /* Success state */
          <div className="text-center space-y-4" role="status">
            <div className="flex justify-center">
              <CheckCircle2 size={48} className="text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
            </div>
            <h1 className="text-2xl font-bold text-content font-heading">
              Password updated
            </h1>
            <p className="text-sm text-content-muted">
              Your password has been reset successfully. You can now sign in with your new password.
            </p>
            <Link
              to="/login"
              className="mt-4 inline-flex items-center gap-2 text-sm font-semibold text-accent hover:underline"
            >
              <ArrowLeft size={14} aria-hidden="true" />
              Go to sign in
            </Link>
          </div>
        ) : invalid ? (
          /* Invalid link state */
          <div className="text-center space-y-4" role="alert">
            <div className="flex justify-center">
              <XCircle size={48} className="text-rose-600 dark:text-rose-400" aria-hidden="true" />
            </div>
            <h1 className="text-2xl font-bold text-content font-heading">
              Invalid reset link
            </h1>
            <p className="text-sm text-content-muted">
              This password-reset link is invalid or has already been used.
            </p>
            <Link
              to="/forgot-password"
              className="mt-4 inline-flex items-center gap-2 text-sm font-semibold text-accent hover:underline"
            >
              Request a new link
            </Link>
          </div>
        ) : (
          /* Reset form */
          <form onSubmit={onSubmit} className="space-y-5" aria-label="Reset password form" noValidate>
            <div className="space-y-1">
              <h1 className="text-2xl font-bold text-content font-heading">
                Set new password
              </h1>
              <p className="text-xs text-content-muted">
                Choose a strong password of at least 8 characters.
              </p>
            </div>

            {error && (
              <div
                role="alert"
                aria-live="assertive"
                className="rounded-lg bg-rose-50 dark:bg-rose-900/20 border border-rose-200 dark:border-rose-800 px-4 py-2.5 text-xs text-rose-700 dark:text-rose-300"
              >
                {error}
              </div>
            )}

            {/* New password */}
            <div className="space-y-1">
              <Input
                id="new-password"
                label="New password"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                icon={<Lock size={14} className="text-content-subtle" aria-hidden="true" />}
                placeholder="Min. 8 characters"
                required
                autoComplete="new-password"
                aria-required="true"
                aria-describedby="pw-strength"
              />
              {password.length > 0 && (
                <div id="pw-strength" aria-live="polite" className="space-y-1">
                  <div className="flex gap-1 h-1.5">
                    {[1, 2, 3, 4].map((i) => (
                      <div
                        key={i}
                        className={`flex-1 rounded-full transition-colors duration-base ease-standard ${
                          strength.score >= i ? strength.color : "bg-surface-3"
                        }`}
                      />
                    ))}
                  </div>
                  <p className="text-xs text-content-subtle">
                    Strength: <span className="font-semibold">{strength.label}</span>
                  </p>
                </div>
              )}
            </div>

            {/* Confirm password */}
            <Input
              id="confirm-password"
              label="Confirm new password"
              type="password"
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
              icon={<Lock size={14} className="text-content-subtle" aria-hidden="true" />}
              placeholder="Re-enter new password"
              required
              autoComplete="new-password"
              aria-required="true"
              error={mismatch ? "Passwords do not match" : undefined}
            />

            <Button
              type="submit"
              loading={loading}
              className="w-full"
              size="md"
              disabled={mismatch || strength.score === 0}
              aria-busy={loading}
            >
              Reset password
            </Button>

            <div className="text-center">
              <Link
                to="/login"
                className="inline-flex items-center gap-1.5 text-xs text-content-muted hover:text-accent font-medium transition-colors duration-fast ease-standard"
              >
                <ArrowLeft size={12} aria-hidden="true" />
                Back to sign in
              </Link>
            </div>
          </form>
        )}
    </AuthCard>
  );
};
