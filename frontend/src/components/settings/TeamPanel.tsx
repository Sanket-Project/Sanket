import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { teamApi } from "@/api/team";
import { InviteManager } from "@/components/team/InviteManager";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { Users } from "@/components/ui/icons";
import { Select } from "@/components/ui/Select";
import { ErrorState } from "@/components/ui/StateViews";
import { Spinner } from "@/components/ui/Spinner";
import { useAuthStore } from "@/stores/auth";
import type { TeamMember, TeamMemberUpdate, TeamRole } from "@/types/api";
import { getErrorMessage } from "@/utils/errors";

const ROLE_LABEL: Record<string, string> = {
  owner: "Owner",
  admin: "Admin",
  analyst: "Analyst",
  viewer: "Viewer",
};
const ALL_ROLES: TeamRole[] = ["owner", "admin", "analyst", "viewer"];

const lastSignIn = (iso: string | null) =>
  iso ? new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }) : "Never";

/** Settings > Team: who has access, their role, and removing or restoring it.
 *  The server enforces every rule shown here; the UI only hides what would be refused. */
export function TeamPanel() {
  const qc = useQueryClient();
  const me = useAuthStore((s) => s.userId);
  const isOwner = useAuthStore((s) => s.role) === "owner";
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<TeamMember | null>(null);

  const members = useQuery({ queryKey: ["team-members"], queryFn: teamApi.list });
  const update = useMutation({
    mutationFn: ({ id, change }: { id: string; change: TeamMemberUpdate }) => teamApi.update(id, change),
    onSuccess: () => {
      setError(null);
      setConfirming(null);
      void qc.invalidateQueries({ queryKey: ["team-members"] });
      void qc.invalidateQueries({ queryKey: ["invites"] });
    },
    onError: (e: unknown) => {
      setConfirming(null);
      setError(getErrorMessage(e, "Could not change this member"));
    },
  });
  const change = (id: string, next: TeamMemberUpdate) => {
    setError(null);
    update.mutate({ id, change: next });
  };

  // Admins can manage everyone except owners, and cannot make an owner.
  const roleOptions = (isOwner ? ALL_ROLES : ALL_ROLES.filter((r) => r !== "owner")).map((r) => ({
    value: r,
    label: ROLE_LABEL[r],
  }));
  const canManage = (m: TeamMember) => m.id !== me && (isOwner || m.role !== "owner");

  return (
    <div className="space-y-4">
      <Card
        title="Team"
        icon={<Users size={16} aria-hidden="true" />}
        description="Everyone with access to this workspace. Role changes and removals apply on the member's next request."
      >
        {error && (
          <p role="alert" className="mb-3 rounded-xl bg-rose-500/10 px-3 py-2 text-sm text-rose-700 dark:text-rose-300">
            {error}
          </p>
        )}
        {members.isError && !members.data ? (
          <ErrorState title="Couldn't load the team" onRetry={() => void members.refetch()} retryLabel="Retry team" />
        ) : !members.data ? (
          <Spinner />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left t-label">
                  <th scope="col" className="py-2 pr-3 font-medium">Member</th>
                  <th scope="col" className="py-2 pr-3 font-medium">Role</th>
                  <th scope="col" className="py-2 pr-3 font-medium">Access</th>
                  <th scope="col" className="py-2 pr-3 font-medium">Last sign-in</th>
                  <th scope="col" className="py-2 font-medium"><span className="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {members.data.members.map((m) => {
                  const manageable = canManage(m);
                  return (
                    <tr key={m.id}>
                      <td className="py-2.5 pr-3">
                        <div className="font-medium text-content">
                          {m.full_name}
                          {m.id === me && <span className="ml-2 text-xs font-normal text-content-subtle">You</span>}
                        </div>
                        <div className="text-xs text-content-subtle">{m.email}</div>
                      </td>
                      <td className="py-2.5 pr-3">
                        {manageable ? (
                          <Select
                            size="sm"
                            aria-label={`Role for ${m.full_name}`}
                            value={m.role}
                            disabled={update.isPending}
                            onChange={(e) => change(m.id, { role: e.target.value as TeamRole })}
                            options={roleOptions}
                          />
                        ) : (
                          <span className="text-content">{ROLE_LABEL[m.role] ?? m.role}</span>
                        )}
                      </td>
                      <td className="py-2.5 pr-3">
                        <Badge variant={m.is_active ? "success" : "default"}>
                          {m.is_active ? "Active" : "Deactivated"}
                        </Badge>
                      </td>
                      <td className="py-2.5 pr-3 text-content-muted">{lastSignIn(m.last_login_at)}</td>
                      <td className="py-2.5 text-right">
                        {manageable &&
                          (m.is_active ? (
                            <Button
                              size="sm"
                              variant="danger-outline"
                              aria-label={`Deactivate ${m.full_name}`}
                              disabled={update.isPending}
                              onClick={() => setConfirming(m)}
                            >
                              Deactivate
                            </Button>
                          ) : (
                            <Button
                              size="sm"
                              variant="secondary"
                              aria-label={`Reactivate ${m.full_name}`}
                              disabled={update.isPending}
                              onClick={() => change(m.id, { is_active: true })}
                            >
                              Reactivate
                            </Button>
                          ))}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card title="Invite people" description="Invite links last 7 days. Pending invites count towards your seats.">
        <InviteManager emptyDescription="No pending invites." />
      </Card>

      <ConfirmDialog
        open={confirming !== null}
        title={confirming ? `Deactivate ${confirming.full_name}?` : "Deactivate member?"}
        message="They lose access within two minutes and can't use this workspace until an owner or admin reactivates them. Nothing they created is deleted."
        confirmLabel="Deactivate"
        loading={update.isPending}
        onConfirm={() => confirming && change(confirming.id, { is_active: false })}
        onClose={() => setConfirming(null)}
      />
    </div>
  );
}
