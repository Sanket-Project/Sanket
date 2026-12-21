import { expect, it } from "vitest";
import { createAppQueryClient } from "./queryClient";

const failure = (status: number, data: unknown = {}) => ({ response: { status, data } });
const retry = () => createAppQueryClient().getDefaultOptions().queries!.retry as (n: number, e: unknown) => boolean;

it("retries a server error twice", () => {
  expect(retry()(0, failure(500))).toBe(true);
  expect(retry()(1, failure(502))).toBe(true);
  expect(retry()(2, failure(500))).toBe(false);
});

it("does not retry a 503 that says why the service is off", () => {
  // A missing setting will not fix itself in a second; retrying only delays the reason.
  expect(retry()(0, failure(503, { detail: "unavailable", reason: "PLATFORM_DATABASE_URL is not configured" }))).toBe(false);
  expect(retry()(0, failure(503))).toBe(true);
});

it("does not retry client errors", () => {
  expect(retry()(0, failure(403))).toBe(false);
  expect(retry()(0, failure(404))).toBe(false);
});
