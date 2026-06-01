import { useState, type FormEvent } from "react";
import { Navigate, useLocation, useNavigate } from "react-router-dom";
import { Lock, Mail, Building2 } from "lucide-react";
import toast from "react-hot-toast";
import { useAuthStore } from "@/stores/auth";
import { useIndustryStore } from "@/stores/industry";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";

/** Map an axios (backend) or Firebase SDK auth error to a friendly message. */
function extractAuthError(e: unknown): string {
  const detail = (e as { response?: { data?: { detail?: string } } })?.response?.data
    ?.detail;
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
      default:
        return "Sign-in failed";
    }
  }
  return "Sign-in failed";
}

export const LoginPage = () => {
  const navigate = useNavigate();
  const location = useLocation() as { state?: { from?: string } };
  const isAuth = useAuthStore((s) => s.isAuthenticated);
  const login = useAuthStore((s) => s.login);
  const setIndustry = useIndustryStore((s) => s.setIndustry);

  const [tenant_slug, setSlug] = useState("prisma-dev");
  const [email, setEmail] = useState("owner@prisma-dev.com");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (isAuth) return <Navigate to="/workspace" replace />;

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const r = await login({ tenant_slug, email, password });
      setIndustry(r.active_industry);
      toast.success(`Welcome back, ${r.role}`);
      navigate(location.state?.from ?? "/workspace", { replace: true });
    } catch (e) {
      setError(extractAuthError(e));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center p-6 relative overflow-hidden">
      {/* Decorative blurred orbs */}
      <div className="absolute top-1/4 left-1/4 w-96 h-96 rounded-full bg-violet-500/15 blur-3xl pointer-events-none" />
      <div className="absolute bottom-1/4 right-1/4 w-96 h-96 rounded-full bg-cyan-500/10 blur-3xl pointer-events-none" />

      <div className="relative w-full max-w-md">
        <div className="text-center mb-8">
          <div className="inline-flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-primary mb-4 shadow-2xl shadow-accent-primary/30">
            <span className="text-2xl font-bold text-white">P</span>
          </div>
          <h1 className="text-3xl font-bold tracking-tight text-white">
            Welcome to PRISMA
          </h1>
          <p className="text-sm text-white/50 mt-2">
            Predictive analytics & supply-chain intelligence
          </p>
        </div>

        <form onSubmit={onSubmit} className="glass-strong rounded-2xl p-7 space-y-5 shadow-2xl shadow-black/40">
          <Input
            label="Workspace"
            value={tenant_slug}
            onChange={(e) => setSlug(e.target.value)}
            icon={<Building2 size={15} />}
            placeholder="acme-co"
            required
          />
          <Input
            label="Email"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            icon={<Mail size={15} />}
            placeholder="you@company.com"
            required
            autoComplete="email"
          />
          <Input
            label="Password"
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            icon={<Lock size={15} />}
            placeholder="••••••••"
            required
            autoComplete="current-password"
            error={error ?? undefined}
          />
          <Button type="submit" loading={loading} className="w-full" size="lg">
            Sign in
          </Button>
        </form>

        <p className="text-center text-xs text-white/30 mt-6">
          SOC 2 Type II · ISO 27001 · HIPAA · GxP · 21 CFR Part 11
        </p>
      </div>
    </div>
  );
};
