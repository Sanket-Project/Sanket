import { useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { Mail, ArrowLeft, CheckCircle2 } from "@/components/ui/icons";
import { sendPasswordResetEmail } from "firebase/auth";
import { firebaseAuth, firebaseEnabled } from "@/lib/firebase";
import { AuthCard } from "@/components/auth/AuthCard";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";

// Firebase's own messages ("Firebase: Error (auth/…)") are developer text.
const RESET_ERRORS: Record<string, string> = {
  "auth/invalid-email": "Enter a valid email address.",
  "auth/too-many-requests": "Too many attempts. Try again later.",
  "auth/network-request-failed": "Network error — please try again.",
};

export const ForgotPasswordPage = () => {
  const [email, setEmail] = useState("");
  const [loading, setLoading] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      if (!firebaseAuth) return;
      await sendPasswordResetEmail(firebaseAuth, email);
      setSent(true);
    } catch (err) {
      const code = (err as { code?: string })?.code;
      if (code === "auth/user-not-found") {
        // The same answer as success: never reveal which addresses have accounts.
        setSent(true);
        return;
      }
      setError((code && RESET_ERRORS[code]) || "We couldn't send the reset email. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  if (!firebaseEnabled || !firebaseAuth) {
    // Local copies run without Firebase, so no email can be sent. Say what to
    // do instead of offering a form that can only fail.
    return (
      <AuthCard id="forgot-password-form">
        <div className="space-y-4" role="status">
          <h1 className="text-2xl font-bold text-content font-heading">Reset your password</h1>
          <p className="text-sm leading-relaxed text-content-muted">
            Reset links can't be sent from this copy of SANKET — it runs without email sign-in. Ask the person who runs it to set a new password for you.
          </p>
          <Link to="/login" className="inline-flex items-center gap-2 text-sm font-semibold text-accent hover:underline">
            <ArrowLeft size={14} aria-hidden="true" />
            Back to sign in
          </Link>
        </div>
      </AuthCard>
    );
  }

  return (
    <AuthCard id="forgot-password-form">
        {sent ? (
          /* Success state */
          <div className="text-center space-y-4" role="status">
            <div className="flex justify-center">
              <CheckCircle2 size={48} className="text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
            </div>
            <h1 className="text-2xl font-bold text-content font-heading">
              Check your email
            </h1>
            <p className="text-sm text-content-muted leading-relaxed">
              We sent a password reset link to{" "}
              <strong className="text-content">{email}</strong>.
              The link expires in 1 hour.
            </p>
            <p className="text-xs text-content-subtle">
              Didn't receive it? Check your spam folder, or{" "}
              <button
                type="button"
                onClick={() => { setSent(false); setEmail(""); }}
                className="text-accent font-medium hover:underline"
              >
                try a different address
              </button>
              .
            </p>
            <Link
              to="/login"
              className="mt-4 inline-flex items-center gap-2 text-sm text-accent font-semibold hover:underline"
            >
              <ArrowLeft size={14} aria-hidden="true" />
              Back to sign in
            </Link>
          </div>
        ) : (
          /* Request form */
          <form onSubmit={onSubmit} className="space-y-5" aria-label="Forgot password form" noValidate>
            <div className="space-y-1">
              <h1 className="text-2xl font-bold text-content font-heading">
                Forgot password?
              </h1>
              <p className="text-xs text-content-muted">
                Enter the email associated with your account and we'll send you a reset link.
              </p>
            </div>

            <Input
              id="forgot-email"
              label="Email address"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              icon={<Mail size={14} className="text-content-subtle" aria-hidden="true" />}
              placeholder="you@company.com"
              required
              autoComplete="email"
              aria-required="true"
              error={error ?? undefined}
            />

            <Button
              type="submit"
              loading={loading}
              className="w-full"
              size="md"
              aria-busy={loading}
            >
              Send reset link
            </Button>

            <div className="text-center">
              <Link
                to="/login"
                className="inline-flex items-center gap-1.5 text-xs text-content-muted hover:text-accent font-medium transition-colors duration-fast ease-standard"
                aria-label="Return to sign in page"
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
