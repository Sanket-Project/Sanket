import { useQuery } from "@tanstack/react-query";
import { Badge } from "@astryxdesign/core/Badge";
import { VStack } from "@astryxdesign/core/Stack";
import {
  Table,
  TableBody,
  TableCell,
  TableHeader,
  TableHeaderCell,
  TableRow,
} from "@astryxdesign/core/Table";
import { adminApi, adminKeys, type Member, type PendingInvite, type TenantUsers } from "@/api/admin";
import { AdminQuery } from "@/components/admin/AdminQuery";
import { formatUtcDate, formatUtcDateTime, NONE_YET } from "@/components/admin/format";
import { CUSTOMER_ROLE_LABEL, labelFor } from "@/components/admin/labels";
import { LoadingState } from "@/components/ui/StateViews";
import { TableSection } from "./TableSection";

function MembersTable({ members }: { members: Member[] }) {
  return (
    <Table density="compact">
      <TableHeader>
        <TableRow>
          <TableHeaderCell>Name</TableHeaderCell>
          <TableHeaderCell>Email</TableHeaderCell>
          <TableHeaderCell>Role</TableHeaderCell>
          <TableHeaderCell>Access</TableHeaderCell>
          <TableHeaderCell>Last sign-in</TableHeaderCell>
          <TableHeaderCell>Joined</TableHeaderCell>
        </TableRow>
      </TableHeader>
      <TableBody>
        {members.map((m) => (
          <TableRow key={m.user_id}>
            <TableCell>{m.full_name ?? NONE_YET}</TableCell>
            <TableCell>{m.email}</TableCell>
            <TableCell>{labelFor(CUSTOMER_ROLE_LABEL, m.role)}</TableCell>
            <TableCell>
              {m.is_active ? "Active" : <Badge variant="neutral" label="Deactivated" />}
            </TableCell>
            <TableCell>{m.last_login_at ? formatUtcDateTime(m.last_login_at) : NONE_YET}</TableCell>
            <TableCell>{formatUtcDate(m.created_at)}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

function InvitesTable({ invites }: { invites: PendingInvite[] }) {
  return (
    <Table density="compact">
      <TableHeader>
        <TableRow>
          <TableHeaderCell>Email</TableHeaderCell>
          <TableHeaderCell>Name</TableHeaderCell>
          <TableHeaderCell>Role</TableHeaderCell>
          <TableHeaderCell>Sent</TableHeaderCell>
          <TableHeaderCell>Expires</TableHeaderCell>
        </TableRow>
      </TableHeader>
      <TableBody>
        {invites.map((i) => (
          <TableRow key={i.invite_id}>
            <TableCell>{i.email}</TableCell>
            <TableCell>{i.invitee_name ?? NONE_YET}</TableCell>
            <TableCell>{labelFor(CUSTOMER_ROLE_LABEL, i.role)}</TableCell>
            <TableCell>{formatUtcDate(i.created_at)}</TableCell>
            <TableCell>{formatUtcDate(i.expires_at)}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

/** The workspace's members and the invites still waiting for an answer. Read only. */
export function UsersTab({ tenantId }: { tenantId: string }) {
  const query = useQuery({
    queryKey: adminKeys.customerTab(tenantId, "users"),
    queryFn: ({ signal }) => adminApi.customerUsers(tenantId, signal),
  });
  return (
    <AdminQuery<TenantUsers> query={query} title="Users" loading={<LoadingState variant="card" label="Loading users" />}>
      {(data) => (
        <VStack gap={6}>
          <TableSection title="Members" isEmpty={data.members.length === 0}>
            <MembersTable members={data.members} />
          </TableSection>
          <TableSection title="Pending invites" isEmpty={data.pending_invites.length === 0}>
            <InvitesTable invites={data.pending_invites} />
          </TableSection>
        </VStack>
      )}
    </AdminQuery>
  );
}
