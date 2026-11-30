import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import toast from "react-hot-toast";
import { Trash2, UserPlus } from "@/components/ui/icons";
import { invitesApi } from "@/api/onboarding";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Input } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import { useAuthStore } from "@/stores/auth";
import type { InviteRole } from "@/types/api";
import { getErrorMessage } from "@/utils/errors";
import { InviteLinkNotice } from "./InviteLinkNotice";

const ROLE_LABEL: Record<string, string> = {
  owner: "Owner",
  admin: "Admin",
  analyst: "Analyst",
  viewer: "Viewer",
  api_service: "Service account",
};
const day = (iso: string) =>
  new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });

/** Settings → Team: who is in the workspace, who is invited, and a way to invite more. */
export function TeamPanel() {
  const qc = useQueryClient();
  const role = useAuthStore((s) => s.role);
  const canManage = role === "owner" || role === "admin";
  const invites = useQuery({ queryKey: ["invites"], queryFn: invitesApi.list });
  const members = useQuery({ queryKey: ["team", "members"], queryFn: invitesApi.members });
  const [email, setEmail] = useState("");
  const [inviteRole, setInviteRole] = useState<InviteRole>("analyst");
  const [lastInvite, setLastInvite] = useState<{ url: string; email: string } | null>(null);

  const create = useMutation({
    mutationFn: () => invitesApi.create(email.trim(), inviteRole),
    onSuccess: (inv) => {
      setEmail("");
      setLastInvite({ url: `${window.location.origin}${inv.invite_url}`, email: inv.email });
      void qc.invalidateQueries({ queryKey: ["invites"] });
      toast.success("Invite created");
    },
    onError: (e: unknown) => toast.error(getErrorMessage(e, "Could not create the invite")),
  });
  const revoke = useMutation({
    mutationFn: (id: string) => invitesApi.revoke(id),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["invites"] }),
    onError: (e: unknown) => toast.error(getErrorMessage(e, "Could not revoke the invite")),
  });

  if (invites.isError || members.isError) {
    return (
      <Card title="Team">
        <p role="alert" className="text-sm text-content-muted">
          Couldn't load the team.
        </p>
        <Button
          size="sm"
          variant="secondary"
          className="mt-3"
          onClick={() => {
            void invites.refetch();
            void members.refetch();
          }}
        >
          Retry
        </Button>
      </Card>
    );
  }
  if (!invites.data || !members.data) {
    return (
      <Card title="Team">
        <p className="text-sm text-content-subtle">Loading…</p>
      </Card>
    );
  }

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (email.trim()) create.mutate();
  };

  return (
    <div className="space-y-6">
      <Card title="Team" description={`${invites.data.seats_used} of ${invites.data.seats_total} seats used`}>
        <ul className="divide-y divide-line">
          {members.data.members.map((m) => (
            <li key={m.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm">
              <div>
                <p className="font-medium text-content">{m.full_name || m.email}</p>
                <p className="text-xs text-content-subtle">{m.email}</p>
              </div>
              <div className="text-right text-xs text-content-muted">
                <p>
                  {ROLE_LABEL[m.role] ?? m.role}
                  {m.is_active ? "" : " · inactive"}
                </p>
                <p>{m.last_login_at ? `Last signed in ${day(m.last_login_at)}` : "Never signed in"}</p>
              </div>
            </li>
          ))}
        </ul>
      </Card>

      <Card title="Invitations">
        {canManage && (
          <form onSubmit={onSubmit} className="mb-4 grid gap-3 sm:grid-cols-[1fr_10rem_auto] sm:items-end">
            <Input
              id="team-invite-email"
              label="Email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
            <Select label="Role" value={inviteRole} onChange={(e) => setInviteRole(e.target.value as InviteRole)}>
              <option value="admin">Admin</option>
              <option value="analyst">Analyst</option>
              <option value="viewer">Viewer</option>
            </Select>
            <Button
              type="submit"
              icon={<UserPlus size={14} aria-hidden="true" />}
              loading={create.isPending}
            >
              Send invite
            </Button>
          </form>
        )}
        {lastInvite && (
          <div className="mb-4">
            <InviteLinkNotice key={lastInvite.url} url={lastInvite.url} email={lastInvite.email} />
          </div>
        )}
        {invites.data.invites.length === 0 ? (
          <p className="text-sm text-content-subtle">No pending invitations.</p>
        ) : (
          <ul className="divide-y divide-line">
            {invites.data.invites.map((inv) => (
              <li key={inv.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm">
                <div>
                  <p className="font-medium text-content">{inv.email}</p>
                  <p className="text-xs text-content-subtle">
                    {ROLE_LABEL[inv.role] ?? inv.role} · expires {day(inv.expires_at)}
                  </p>
                </div>
                {canManage && (
                  <Button
                    size="sm"
                    variant="ghost"
                    icon={<Trash2 size={13} aria-hidden="true" />}
                    loading={revoke.isPending && revoke.variables === inv.id}
                    onClick={() => revoke.mutate(inv.id)}
                    aria-label={`Revoke invite for ${inv.email}`}
                  >
                    Revoke
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
