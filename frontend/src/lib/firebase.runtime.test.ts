import { afterEach, describe, expect, it, vi } from "vitest";

const { initializeApp } = vi.hoisted(() => ({
  initializeApp: vi.fn(() => ({})),
}));
vi.mock("firebase/app", () => ({ initializeApp }));
vi.mock("firebase/auth", () => ({ getAuth: vi.fn(() => ({})) }));

afterEach(() => {
  initializeApp.mockClear();
  Reflect.deleteProperty(window, "__SANKET_CONFIG__");
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe("public Firebase configuration", () => {
  it("uses the environment's runtime config in the same frontend build", async () => {
    Reflect.set(window, "__SANKET_CONFIG__", {
      firebase: { apiKey: "runtime-public-key", projectId: "runtime-project" },
    });
    vi.stubEnv("VITE_FIREBASE_API_KEY", "buildtime-public-key");
    vi.stubEnv("VITE_FIREBASE_PROJECT_ID", "buildtime-project");

    const { firebaseEnabled } = await import("./firebase");

    expect(firebaseEnabled).toBe(true);
    expect(initializeApp).toHaveBeenCalledWith({
      apiKey: "runtime-public-key",
      authDomain: "runtime-project.firebaseapp.com",
      projectId: "runtime-project",
      appId: undefined,
    });
  });

  it("uses build-time config in local builds without runtime input", async () => {
    vi.stubEnv("VITE_FIREBASE_API_KEY", "buildtime-public-key");
    vi.stubEnv("VITE_FIREBASE_PROJECT_ID", "buildtime-project");

    const { firebaseEnabled } = await import("./firebase");

    expect(firebaseEnabled).toBe(true);
    expect(initializeApp).toHaveBeenCalledWith(expect.objectContaining({ projectId: "buildtime-project" }));
  });
});
