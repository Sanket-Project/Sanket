import { useMemo, useState, type FormEvent, type ReactNode } from "react";
import { Link, Navigate, useNavigate, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import toast from "react-hot-toast";
import { Lock, User } from "@/components/ui/icons";
import { authApi } from "@/api/auth";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { BrandLogo } from "@/components/ui/Logo";
import { useAuthStore } from "@/stores/auth";
import { getErrorMessage, httpStatus, retryAfterMinutes } from "@/utils/errors";

const ROLE_LABEL: Record<string, string> = {
  owner: "Owner",
  admin: "Admin",
  analyst: "Analyst",
  viewer: "Viewer",
  api_service: "Service account",
};

const INVALID = "This invite link isn't valid any more. It may have been used already or have expired. Ask your admin to send a new one.";

const Shell = ({ children }: { children: ReactNode }) => (
  <main className="grid min-h-screen place-items-center bg-canvas px-6 py-10">
    <div className="w-full max-w-sm">
      <BrandLogo height={48} className="mb-8" />
      {children}
    </div>
  </main>
);

const SignInLink = () => (
  <Link to="/login" className="text-sm font-medium text-accent underline underline-offset-2">
    Go to sign in
  </Link>
);

/**
 * Redeem a workspace invitation.
 *
 * The invitee first sees which workspace, industry and role they are joining
 * and who invited them, from the invite record on the server. There is still
 * no industry or role control: both come from that record.
 */
export const AcceptInvitePage = () => {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const token = useMemo(() => params.get("token") ?? "", [params]);
  const isAuth = useAuthStore((s) => s.isAuthenticated);

  const preview = useQuery({
    queryKey: ["invite-preview", token],
    queryFn: () => authApi.invitePreview(token),
    enabled: !!token && !isAuth,
    retry: false,
    staleTime: Infinity,
  });

  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [usedMeanwhile, setUsedMeanwhile] = useState(false);

  if (isAuth) return <Navigate to="/workspace" replace />;

  if (!token) {
    return (
      <Shell>
        <div className="space-y-2">
          <h1 className="font-heading text-2xl font-bold tracking-tight text-content">Invitation link incomplete</h1>
          <p className="text-sm text-content-subtle">This link is missing its token. Ask whoever invited you to send it again.</p>
          <SignInLink />
        </div>
      </Shell>
    );
  }

  if (preview.isPending) {
    return (
      <Shell>
        <p role="status" className="text-sm text-content-subtle">Checking your invite…</p>
      </Shell>
    );
  }

  const previewStatus = httpStatus(preview.error);
  if (usedMeanwhile || previewStatus === 404) {
    return (
      <Shell>
        <div className="space-y-3">
          <h1 className="font-heading text-2xl font-bold tracking-tight text-content">Invite not valid</h1>
          <p className="text-sm text-content-subtle">{INVALID}</p>
          <SignInLink />
        </div>
      </Shell>
    );
  }
  if (previewStatus === 429) {
    return (
      <Shell>
        <div className="space-y-3">
          <h1 className="font-heading text-2xl font-bold tracking-tight text-content">Please wait</h1>
          <p className="text-sm text-content-subtle">
            Too many attempts from this network. Try again in {retryAfterMinutes(preview.error)} minutes.
          </p>
        </div>
      </Shell>
    );
  }
  if (preview.isError || !preview.data) {
    return (
      <Shell>
        <div className="space-y-3">
          <p className="text-sm text-content-subtle">We couldn't check this invite.</p>
          <Button variant="secondary" onClick={() => void preview.refetch()}>Retry</Button>
        </div>
      </Shell>
    );
  }

  const invite = preview.data;
  const expires = new Date(invite.expires_at).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (password !== confirm) {
      setError("Passwords do not match");
      return;
    }
    setLoading(true);
    try {
      const session = await authApi.acceptInvite({ token, name, password });
      // Redemption creates the account; it does not sign anyone in. Hand the
      // sign-in page what it needs so only the password is left to type.
      toast.success("You're in — sign in to open your workspace.");
      navigate("/login", {
        replace: true,
        state: { email: session.email, tenantSlug: session.tenant_slug, workspaceName: invite.workspace_name },
      });
    } catch (err) {
      const status = httpStatus(err);
      if (status === 404) setUsedMeanwhile(true);
      else if (status === 429) setError(`Too many attempts from this network. Try again in ${retryAfterMinutes(err)} minutes.`);
      else setError(getErrorMessage(err, "We couldn't create your account. Please try again."));
    } finally {
      setLoading(false);
    }
  };

  return (
    <Shell>
      <form onSubmit={onSubmit} className="space-y-4" aria-label="Accept invitation">
        <div className="space-y-2">
          <h1 className="font-heading text-2xl font-bold tracking-tight text-content">Join {invite.workspace_name}</h1>
          <p className="text-sm text-content-muted">
            {invite.industry_label} · you'll join as {ROLE_LABEL[invite.role] ?? invite.role}
          </p>
          {invite.invited_by_name && <p className="text-sm text-content-subtle">Invited by {invite.invited_by_name}</p>}
          <p className="text-sm text-content-subtle">
            Your account: <strong className="text-content">{invite.email}</strong>
          </p>
          <p className="text-xs text-content-subtle">This invite expires on {expires}</p>
        </div>

        <Input id="invite-name" name="invite-name" label="Full name" value={name} onChange={(e) => setName(e.target.value)} icon={<User size={15} aria-hidden="true" />} placeholder="Jane Smith" required autoComplete="name" />
        <Input id="invite-password" name="invite-password" label="Password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} icon={<Lock size={15} aria-hidden="true" />} placeholder="Min. 8 characters" required autoComplete="new-password" />
        <Input id="invite-confirm-password" name="invite-confirm-password" label="Confirm password" type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} icon={<Lock size={15} aria-hidden="true" />} required autoComplete="new-password" error={error ?? undefined} />

        <Button type="submit" loading={loading} className="w-full">Join workspace</Button>
      </form>
    </Shell>
  );
};
