import { beforeEach, expect, it, vi } from "vitest";

const { get, post } = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));
vi.mock("./client", () => ({ apiClient: { get, post } }));

import { adminApi, adminKeys } from "./admin";
import { PERMISSION_TEXT, ROLE_LABEL } from "@/components/admin/labels";

beforeEach(() => {
  get.mockReset();
  post.mockReset();
});

it("reads the signed-in operator", async () => {
  get.mockResolvedValue({ data: { role: "support" } });
  await expect(adminApi.me()).resolves.toEqual({ role: "support" });
  expect(get).toHaveBeenCalledWith("/admin/me", { signal: undefined });
  expect(adminKeys.me).toEqual(["admin", "me"]);
});

it("records a console sign-in", async () => {
  post.mockResolvedValue({ data: { recorded_at: "2026-11-28T10:00:00Z" } });
  await expect(adminApi.recordSignIn()).resolves.toEqual({ recorded_at: "2026-11-28T10:00:00Z" });
  expect(post).toHaveBeenCalledWith("/admin/session");
});

it("describes every platform role and permission in plain words", () => {
  expect(ROLE_LABEL).toEqual({ support: "Support", admin: "Admin", super_admin: "Super admin" });
  expect(Object.keys(PERMISSION_TEXT).sort()).toEqual([
    "billing:contract", "billing:write", "data:write", "jobs:write", "platform:read",
    "support:open", "tenants:archive", "tenants:write", "users:write",
  ]);
});
