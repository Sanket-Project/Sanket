import { expect, it } from "vitest";
import { ERROR_CODE_TEXT, errorCodeText } from "./errorCodes";

const SPEC_CODES = [
  "timeout", "ml_unavailable", "ml_error", "insufficient_data", "invalid_input", "queue_unavailable",
  "worker_interrupted", "auth_failed", "rate_limited", "provider_unavailable", "provider_error",
  "mapping_failed", "internal_error",
];

it("gives every code in the shared list a plain meaning", () => {
  expect(Object.keys(ERROR_CODE_TEXT).sort()).toEqual([...SPEC_CODES].sort());
  for (const code of SPEC_CODES) expect(ERROR_CODE_TEXT[code]).toMatch(/^[A-Z].+[^.]$/);
  expect(ERROR_CODE_TEXT.timeout).toBe("The provider took too long to answer");
});

it("explains error codes in plain words and marks missing codes", () => {
  expect(errorCodeText("auth_failed")).toBe(ERROR_CODE_TEXT.auth_failed);
  expect(errorCodeText(null)).toBe("code not recorded");
  expect(errorCodeText("brand_new_code")).toBe("No explanation for this code yet");
});
