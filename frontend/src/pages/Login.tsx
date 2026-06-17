import { useState, useEffect, useMemo, type FormEvent } from "react";
import { Link, Navigate, useLocation, useNavigate } from "react-router-dom";
import { Lock, Mail, Building2, User, ArrowLeft, ArrowRight, Eye, EyeOff } from "lucide-react";
import toast from "react-hot-toast";
import clsx from "clsx";
import { GoogleAuthProvider, signInWithPopup } from "firebase/auth";
import { useAuthStore } from "@/stores/auth";
import { useIndustryStore } from "@/stores/industry";
import { firebaseAuth, firebaseEnabled } from "@/lib/firebase";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { authApi } from "@/api/auth";

// ── Helpers ─────────────────────────────────────────────────────────────────

/** Map an axios (backend) or Firebase SDK auth error to a friendly message. */
function extractAuthError(e: unknown): string {
  const detail = (e as { response?: { data?: { detail?: string } } })?.response?.data?.detail;
  if (detail) return detail;
  const code = (e as { code?: string })?.code;
  if (code) {
    switch (code) {
      case "auth/invalid-credential":
      case "auth/wrong-password":
      case "auth/user-not-found":
      case "auth/invalid-email":
        return "Invalid email or password";
      case "auth/too-many-requests":
        return "Too many attempts. Try again later.";
      case "auth/user-disabled":
        return "This account has been disabled.";
      case "auth/network-request-failed":
        return "Network error — please try again.";
      case "auth/popup-closed-by-user":
        return "Sign-in cancelled";
      case "auth/popup-blocked":
        return "Pop-up blocked — please allow pop-ups and try again.";
      default:
        return "Sign-in failed";
    }
  }
  return "Sign-in failed";
}

/** Password strength: returns 0–4. */
function passwordStrength(pwd: string): { score: number; label: string; color: string } {
  if (!pwd) return { score: 0, label: "", color: "" };
  let score = 0;
  if (pwd.length >= 8) score++;
  if (pwd.length >= 12) score++;
  if (/[A-Z]/.test(pwd) && /[a-z]/.test(pwd)) score++;
  if (/[0-9]/.test(pwd)) score++;
  if (/[^A-Za-z0-9]/.test(pwd)) score++;
  const clamped = Math.min(score, 4);
  const labels = ["", "Weak", "Fair", "Good", "Strong"];
  const colors = ["", "bg-red-500", "bg-amber-400", "bg-blue-500", "bg-emerald-500"];
  return { score: clamped, label: labels[clamped], color: colors[clamped] };
}

/** Small "by continuing you agree to…" notice linking to the legal pages. */
const LegalConsent = ({ action }: { action: string }) => (
  <p className="text-[11px] leading-relaxed text-center text-slate-500 dark:text-slate-400">
    By {action} you agree to our{" "}
    <Link
      to="/terms"
      target="_blank"
      rel="noopener noreferrer"
      className="text-violet-600 dark:text-violet-400 font-medium hover:underline"
    >
      Terms of Service
    </Link>{" "}
    and{" "}
    <Link
      to="/privacy"
      target="_blank"
      rel="noopener noreferrer"
      className="text-violet-600 dark:text-violet-400 font-medium hover:underline"
    >
      Privacy Policy
    </Link>
    .
  </p>
);

const GoogleIcon = () => (
  <svg className="w-4 h-4" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
    <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" fill="#4285F4"/>
    <path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853"/>
    <path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z" fill="#FBBC05"/>
    <path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z" fill="#EA4335"/>
  </svg>
);

// ── Component ────────────────────────────────────────────────────────────────

export const LoginPage = () => {
  const navigate = useNavigate();
  const location = useLocation() as { search: string; state?: { from?: string } };
  const isAuth = useAuthStore((s) => s.isAuthenticated);
  const login = useAuthStore((s) => s.login);
  const setIndustry = useIndustryStore((s) => s.setIndustry);

  // View state switcher (Sign In vs Sign Up)
  const [isSignUp, setIsSignUp] = useState(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get("mode") === "signup";
  });

  // Sync mode changes in URL if navigated
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    setIsSignUp(params.get("mode") === "signup");
  }, [location.search]);

  // ── Sign In state ──
  const [tenant_slug, setSlug] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);

  // ── Sign Up state ──
  const [signUpName, setSignUpName] = useState("");
  const [signUpSlug, setSignUpSlug] = useState("");
  const [signUpEmail, setSignUpEmail] = useState("");
  const [signUpPassword, setSignUpPassword] = useState("");
  const [signUpConfirmPassword, setSignUpConfirmPassword] = useState("");
  const [showSignUpPassword, setShowSignUpPassword] = useState(false);

  // ── Shared ──
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const pwStrength = useMemo(() => passwordStrength(signUpPassword), [signUpPassword]);

  if (isAuth) return <Navigate to="/workspace" replace />;

  // ── Handlers ──

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const r = await login({ tenant_slug, email, password });
      setIndustry(r.active_industry);
      toast.success(`Welcome back!`);
      navigate(location.state?.from ?? "/workspace", { replace: true });
    } catch (err) {
      setError(extractAuthError(err));
    } finally {
      setLoading(false);
    }
  };

  const onSignUpSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    if (signUpPassword !== signUpConfirmPassword) {
      setError("Passwords do not match");
      return;
    }
    if (pwStrength.score < 2) {
      setError("Password is too weak — use at least 8 characters with mixed case and numbers");
      return;
    }

    setLoading(true);
    try {
      await authApi.signUp({
        name: signUpName,
        email: signUpEmail,
        password: signUpPassword,
        tenant_slug: signUpSlug,
      });
      toast.success("Account created — check your inbox to verify your email.");
      const r = await login({
        tenant_slug: signUpSlug,
        email: signUpEmail,
        password: signUpPassword,
      });
      setIndustry(r.active_industry);
      toast.success(`Welcome to PRISMA!`);
      navigate(location.state?.from ?? "/workspace", { replace: true });
    } catch (err) {
      setError(extractAuthError(err));
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setError(null);
    setLoading(true);
    try {
      if (!firebaseEnabled || !firebaseAuth) {
        setError("Google Sign-In is not available in this environment");
        return;
      }
      const provider = new GoogleAuthProvider();
      const cred = await signInWithPopup(firebaseAuth, provider);
      const token = await cred.user.getIdToken(true);
      const verifySession = useAuthStore.getState().verifySession;
      const s = await verifySession(token);
      setIndustry(s.active_industry);
      toast.success("Successfully authenticated with Google");
      navigate(location.state?.from ?? "/workspace", { replace: true });
    } catch (err) {
      setError(extractAuthError(err));
    } finally {
      setLoading(false);
    }
  };

  // ── Render ──

  return (
    <div className="min-h-screen flex items-center justify-center p-4 md:p-6 relative overflow-hidden bg-slate-50 dark:bg-ink-900 transition-colors duration-300">
      {/* Skip to main content — accessibility */}
      <a
        href="#login-form"
        className="sr-only focus:not-sr-only focus:absolute focus:top-4 focus:left-4 focus:z-50 focus:px-4 focus:py-2 focus:bg-violet-600 focus:text-white focus:rounded-lg focus:text-sm focus:font-semibold"
      >
        Skip to main content
      </a>

      {/* Decorative blurred orbs */}
      <div className="absolute top-1/4 left-1/4 w-72 md:w-96 h-72 md:h-96 rounded-full bg-violet-500/15 blur-3xl pointer-events-none" aria-hidden="true" />
      <div className="absolute bottom-1/4 right-1/4 w-72 md:w-96 h-72 md:h-96 rounded-full bg-cyan-500/10 blur-3xl pointer-events-none" aria-hidden="true" />

      {/* Main card container */}
      <main
        id="login-form"
        className="relative w-full max-w-md md:max-w-4xl h-[700px] glass-strong rounded-3xl shadow-2xl overflow-hidden flex bg-white/70 dark:bg-[#0d1321]/80 border border-slate-200/50 dark:border-white/10 transition-all duration-300"
        role="main"
      >
        {/* ── Sign In Panel ── */}
        <div
          className={clsx(
            "absolute top-0 left-0 w-full md:w-1/2 h-full flex flex-col justify-center px-8 md:px-14 transition-all duration-700 ease-in-out",
            isSignUp
              ? "-translate-x-full md:translate-x-0 opacity-0 pointer-events-none z-0"
              : "translate-x-0 opacity-100 z-10"
          )}
          aria-hidden={isSignUp}
        >
          <form onSubmit={onSubmit} className="space-y-3" aria-label="Sign in form" noValidate>
            {/* Brand */}
            <div className="flex items-center gap-2 mb-2" aria-hidden="true">
              <div className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-accent shadow-lg shadow-accent-primary/20">
                <span className="text-lg font-bold text-white font-heading">P</span>
              </div>
              <span className="text-xl font-bold tracking-tight text-slate-800 dark:text-white font-heading">PRISMA</span>
            </div>

            <div className="space-y-1">
              <h1 className="text-2xl font-bold text-slate-800 dark:text-white font-heading">Sign In</h1>
              <p className="text-xs text-slate-500 dark:text-slate-400">Enter your credentials to access your workspace</p>
            </div>

            <div className="space-y-2 pt-1">
              <Input
                id="signin-workspace"
                label="Workspace"
                value={tenant_slug}
                onChange={(e) => setSlug(e.target.value)}
                icon={<Building2 size={14} className="text-slate-400" aria-hidden="true" />}
                placeholder="acme-co"
                required
                autoComplete="organization"
                aria-required="true"
              />
              <Input
                id="signin-email"
                label="Email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                icon={<Mail size={14} className="text-slate-400" aria-hidden="true" />}
                placeholder="you@company.com"
                required
                autoComplete="email"
                aria-required="true"
              />
              <div className="relative">
                <Input
                  id="signin-password"
                  label="Password"
                  type={showPassword ? "text" : "password"}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  icon={<Lock size={14} className="text-slate-400" aria-hidden="true" />}
                  placeholder="••••••••"
                  required
                  autoComplete="current-password"
                  aria-required="true"
                  error={error && !isSignUp ? error : undefined}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  className="absolute right-3 top-8 text-slate-400 hover:text-slate-600 transition"
                  aria-label={showPassword ? "Hide password" : "Show password"}
                >
                  {showPassword ? <EyeOff size={14} /> : <Eye size={14} />}
                </button>
              </div>
            </div>

            {/* Forgot password */}
            <div className="text-right -mt-1">
              <Link
                to="/forgot-password"
                className="text-xs text-violet-600 dark:text-violet-400 hover:underline font-medium"
              >
                Forgot password?
              </Link>
            </div>

            <div className="pt-1.5 space-y-2.5">
              <Button type="submit" loading={loading} className="w-full" size="md" aria-busy={loading}>
                Sign In
              </Button>

              <div className="flex items-center justify-center gap-2 py-0.5" aria-hidden="true">
                <div className="h-px bg-slate-200 dark:bg-white/10 flex-grow" />
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">or connect with</span>
                <div className="h-px bg-slate-200 dark:bg-white/10 flex-grow" />
              </div>

              <Button
                type="button"
                variant="secondary"
                onClick={handleGoogleSignIn}
                disabled={loading}
                className="w-full flex items-center justify-center gap-2 border border-slate-200/80 bg-white hover:bg-slate-50 text-slate-700 dark:bg-slate-900/50 dark:hover:bg-slate-900 dark:border-white/10 dark:text-slate-200 transition-colors"
                size="md"
                aria-label="Sign in with Google"
              >
                <GoogleIcon />
                Sign in with Google
              </Button>

              <LegalConsent action="signing in" />
            </div>

            <div className="text-center pt-2 md:hidden">
              <p className="text-xs text-slate-500">
                Don't have an account?{" "}
                <button
                  type="button"
                  onClick={() => setIsSignUp(true)}
                  className="text-violet-600 dark:text-violet-400 font-semibold hover:underline"
                  aria-label="Switch to sign up form"
                >
                  Sign Up
                </button>
              </p>
            </div>
          </form>
        </div>

        {/* ── Sign Up Panel ── */}
        <div
          className={clsx(
            "absolute top-0 left-0 w-full md:w-1/2 h-full flex flex-col justify-center px-8 md:px-14 transition-all duration-700 ease-in-out overflow-y-auto",
            isSignUp
              ? "translate-x-0 md:translate-x-full opacity-100 z-10"
              : "translate-x-full opacity-0 pointer-events-none z-0"
          )}
          aria-hidden={!isSignUp}
        >
          <form onSubmit={onSignUpSubmit} className="space-y-2.5" aria-label="Create account form" noValidate>
            {/* Brand */}
            <div className="flex items-center gap-2 mb-1" aria-hidden="true">
              <div className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-accent shadow-lg shadow-accent-primary/20">
                <span className="text-lg font-bold text-white font-heading">P</span>
              </div>
              <span className="text-xl font-bold tracking-tight text-slate-800 dark:text-white font-heading">PRISMA</span>
            </div>

            <div className="space-y-1">
              <h1 className="text-2xl font-bold text-slate-800 dark:text-white font-heading">Create Account</h1>
              <p className="text-xs text-slate-500 dark:text-slate-400">Register to get started with supply-chain intelligence</p>
            </div>

            <div className="space-y-2 pt-0.5">
              <Input
                id="signup-name"
                label="Full Name"
                value={signUpName}
                onChange={(e) => setSignUpName(e.target.value)}
                icon={<User size={14} className="text-slate-400" aria-hidden="true" />}
                placeholder="Jane Smith"
                required
                autoComplete="name"
                aria-required="true"
              />
              <Input
                id="signup-workspace"
                label="Workspace"
                value={signUpSlug}
                onChange={(e) => setSignUpSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ""))}
                icon={<Building2 size={14} className="text-slate-400" aria-hidden="true" />}
                placeholder="acme-co"
                required
                autoComplete="off"
                aria-required="true"
                aria-describedby="signup-workspace-hint"
              />
              <p id="signup-workspace-hint" className="text-[10px] text-slate-400 -mt-1">Lowercase letters, numbers and hyphens only</p>
              <Input
                id="signup-email"
                label="Email"
                type="email"
                value={signUpEmail}
                onChange={(e) => setSignUpEmail(e.target.value)}
                icon={<Mail size={14} className="text-slate-400" aria-hidden="true" />}
                placeholder="you@company.com"
                required
                autoComplete="email"
                aria-required="true"
              />

              {/* Password with strength indicator */}
              <div className="relative">
                <Input
                  id="signup-password"
                  label="Password"
                  type={showSignUpPassword ? "text" : "password"}
                  value={signUpPassword}
                  onChange={(e) => setSignUpPassword(e.target.value)}
                  icon={<Lock size={14} className="text-slate-400" aria-hidden="true" />}
                  placeholder="Min. 8 characters"
                  required
                  autoComplete="new-password"
                  aria-required="true"
                  aria-describedby="password-strength-desc"
                />
                <button
                  type="button"
                  onClick={() => setShowSignUpPassword((v) => !v)}
                  className="absolute right-3 top-8 text-slate-400 hover:text-slate-600 transition"
                  aria-label={showSignUpPassword ? "Hide password" : "Show password"}
                >
                  {showSignUpPassword ? <EyeOff size={14} /> : <Eye size={14} />}
                </button>
              </div>

              {/* Password strength bar */}
              {signUpPassword && (
                <div className="space-y-1" aria-live="polite" id="password-strength-desc">
                  <div className="flex gap-1">
                    {[1, 2, 3, 4].map((i) => (
                      <div
                        key={i}
                        className={clsx(
                          "h-1 flex-1 rounded-full transition-all duration-300",
                          i <= pwStrength.score ? pwStrength.color : "bg-slate-200 dark:bg-slate-700"
                        )}
                      />
                    ))}
                  </div>
                  <p className="text-[10px] text-slate-400">
                    Password strength:{" "}
                    <span className={clsx("font-semibold", pwStrength.score >= 3 ? "text-emerald-600" : pwStrength.score >= 2 ? "text-amber-500" : "text-red-500")}>
                      {pwStrength.label}
                    </span>
                  </p>
                </div>
              )}

              <Input
                id="signup-confirm-password"
                label="Confirm Password"
                type="password"
                value={signUpConfirmPassword}
                onChange={(e) => setSignUpConfirmPassword(e.target.value)}
                icon={<Lock size={14} className="text-slate-400" aria-hidden="true" />}
                placeholder="Repeat password"
                required
                autoComplete="new-password"
                aria-required="true"
                error={
                  (error && isSignUp ? error : undefined) ||
                  (signUpConfirmPassword && signUpPassword !== signUpConfirmPassword
                    ? "Passwords do not match"
                    : undefined)
                }
              />
            </div>

            <div className="pt-1 space-y-2.5">
              <Button
                type="submit"
                loading={loading}
                disabled={!!(signUpPassword && signUpConfirmPassword && signUpPassword !== signUpConfirmPassword)}
                className="w-full"
                size="md"
              >
                Sign Up
              </Button>

              <div className="flex items-center justify-center gap-2 py-0.5" aria-hidden="true">
                <div className="h-px bg-slate-200 dark:bg-white/10 flex-grow" />
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">or connect with</span>
                <div className="h-px bg-slate-200 dark:bg-white/10 flex-grow" />
              </div>

              <Button
                type="button"
                variant="secondary"
                onClick={handleGoogleSignIn}
                disabled={loading}
                className="w-full flex items-center justify-center gap-2 border border-slate-200/80 bg-white hover:bg-slate-50 text-slate-700 dark:bg-slate-900/50 dark:hover:bg-slate-900 dark:border-white/10 dark:text-slate-200 transition-colors"
                size="md"
                aria-label="Sign up with Google"
              >
                <GoogleIcon />
                Sign up with Google
              </Button>

              <LegalConsent action="creating an account" />
            </div>

            {/* Switcher for mobile view */}
            <div className="text-center pt-2 md:hidden">
              <p className="text-xs text-slate-500">
                Already have an account?{" "}
                <button
                  type="button"
                  onClick={() => setIsSignUp(false)}
                  className="text-violet-600 dark:text-violet-400 font-semibold hover:underline"
                  aria-label="Switch to sign in form"
                >
                  Sign In
                </button>
              </p>
            </div>
          </form>
        </div>

        {/* Desktop Sliding Overlay */}
        <div
          className={clsx(
            "absolute top-0 left-0 w-1/2 h-full overflow-hidden transition-transform duration-700 ease-in-out z-20 bg-gradient-accent shadow-xl hidden md:block",
            isSignUp ? "translate-x-0" : "translate-x-full"
          )}
        >
          {/* Floating decorative shapes inside the overlay */}
          <div className="absolute top-[-10%] left-[-10%] w-56 h-56 rounded-full bg-white/10 blur-2xl pointer-events-none" aria-hidden="true" />
          <div className="absolute bottom-[-10%] right-[-10%] w-56 h-56 rounded-full bg-white/10 blur-2xl pointer-events-none" aria-hidden="true" />
          <div className="absolute top-[35%] right-[20%] w-20 h-20 rounded-full bg-white/5 blur-xl pointer-events-none" aria-hidden="true" />

          <div
            className={clsx(
              "w-[200%] h-full flex transition-transform duration-700 ease-in-out",
              isSignUp ? "translate-x-0" : "-translate-x-1/2"
            )}
          >
            {/* Welcoming Panel Left (Sign In Promo - shows when isSignUp is true, overlay on left) */}
            <div className="w-1/2 h-full flex flex-col justify-center items-center text-center px-12 text-white relative">
              <h3 className="text-3xl font-extrabold tracking-tight mb-4 font-heading">
                Already Registered?
              </h3>
              <p className="text-sm text-white/80 max-w-sm mb-8 leading-relaxed">
                Sign back in to your workspace to monitor forecasts, track SKUs, and optimize your inventory.
              </p>
              <button
                type="button"
                onClick={() => setIsSignUp(false)}
                className="px-8 py-3 rounded-xl border border-white/40 hover:border-white bg-white/10 hover:bg-white/20 text-sm font-semibold transition-all duration-200 hover:-translate-y-px active:translate-y-0 active:scale-95 flex items-center gap-2"
                aria-label="Switch to sign in form"
              >
                <ArrowLeft size={16} />
                Sign In
              </button>
            </div>

            {/* Welcoming Panel Right (Sign Up Promo - shows when isSignUp is false, overlay on right) */}
            <div className="w-1/2 h-full flex flex-col justify-center items-center text-center px-12 text-white relative">
              <h3 className="text-3xl font-extrabold tracking-tight mb-4 font-heading">
                Hello, Friend!
              </h3>
              <p className="text-sm text-white/80 max-w-sm mb-8 leading-relaxed">
                Enter your details and start leveraging predictive supply-chain intelligence for your business.
              </p>
              <button
                type="button"
                onClick={() => setIsSignUp(true)}
                className="px-8 py-3 rounded-xl border border-white/40 hover:border-white bg-white/10 hover:bg-white/20 text-sm font-semibold transition-all duration-200 hover:-translate-y-px active:translate-y-0 active:scale-95 flex items-center gap-2"
                aria-label="Switch to sign up form"
              >
                Sign Up
                <ArrowRight size={16} />
              </button>
            </div>
          </div>
        </div>

      </main>
    </div>
  );
};