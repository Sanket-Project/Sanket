import { apiClient } from "@/api/client";
import type { TeamList, TeamMember, TeamMemberUpdate } from "@/types/api";

export const teamApi = {
  list: () => apiClient.get<TeamList>("/team/members").then((r) => r.data),
  update: (id: string, change: TeamMemberUpdate) =>
    apiClient.patch<TeamMember>(`/team/members/${id}`, change).then((r) => r.data),
};
