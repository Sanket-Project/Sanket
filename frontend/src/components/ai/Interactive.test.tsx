import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router";
import { useAuthStore } from "@/stores/auth";
import { resetAssistant } from "@/stores/assistant";

const api = vi.hoisted(() => ({ interpret: vi.fn(), question: vi.fn() }));
vi.mock("@/hooks/useCommunicationPreferences", () => ({ useCommunicationPreferences: () => ({ data: { preferences: { language: "te" } } }) }));
vi.mock("@/api/aiInteractive", () => ({ aiInteractiveApi: api }));
import { ScenarioAssistant } from "./ScenarioAssistant";
import { DataChat } from "./DataChat";

describe("interactive AI review boundaries", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetAssistant();
    useAuthStore.setState({ tenantId: "workspace-a", userId: "user-a", isAuthenticated: true });
  });

  it("requires reviewing and applying assumptions; interpretation never applies or simulates", async () => {
    api.interpret.mockResolvedValue({ state: "success", assumptions: { demand_shock_pct: 20 }, evidence: [{ field: "demand_shock_pct", span: "Demand increases by 20%", value: 20 }], unresolved: [] });
    const onApply = vi.fn();
    render(<ScenarioAssistant onApply={onApply} />);
    await userEvent.type(screen.getByRole("textbox", { name: "Describe a scenario" }), "Demand increases by 20%");
    await userEvent.click(screen.getByRole("button", { name: "Interpret assumptions" }));
    await screen.findByRole("spinbutton", { name: "Demand change (%)" });
    expect(onApply).not.toHaveBeenCalled();
    expect(api.interpret.mock.calls[0][2]).toBe("te");
    await userEvent.clear(screen.getByRole("spinbutton", { name: "Demand change (%)" }));
    await userEvent.type(screen.getByRole("spinbutton", { name: "Demand change (%)" }), "15");
    await userEvent.click(screen.getByRole("button", { name: "Apply reviewed assumptions" }));
    expect(onApply).toHaveBeenCalledWith({ demand_shock_pct: 15 });
  });

  it("clears scenario interpretation when workspace changes", async () => {
    let resolve!: (value: unknown) => void;
    api.interpret.mockReturnValue(new Promise((r) => { resolve = r; }));
    render(<ScenarioAssistant onApply={vi.fn()} />);
    await userEvent.type(screen.getByRole("textbox", { name: "Describe a scenario" }), "Demand increases by 20%");
    await userEvent.click(screen.getByRole("button", { name: "Interpret assumptions" }));
    act(() => useAuthStore.setState({ tenantId: "workspace-b" }));
    resolve({ state: "success", assumptions: { demand_shock_pct: 20 }, evidence: [{ field: "demand_shock_pct", span: "Old workspace secret", value: 20 }], unresolved: [] });
    await waitFor(() => expect(screen.queryByText("Old workspace secret")).not.toBeInTheDocument());
  });

  it("asks and cites sources from the dashboard card without opening a disclosure first", async () => {
    api.question.mockResolvedValue({ state: "success", blocks: [{ text: "Available units: 17.", kind: "fact", sources: [{ fact_id: "stock", href: "/inventory" }] }] });
    render(<MemoryRouter><DataChat variant="card" /></MemoryRouter>);
    expect(screen.queryByText("Sanket AI")).not.toBeInTheDocument();
    await userEvent.type(screen.getByRole("textbox", { name: "Ask Sanket AI about your data" }), "How much stock?");
    await userEvent.click(screen.getByRole("button", { name: "Send question" }));
    await screen.findByText("Available units: 17.");
    expect(api.question.mock.calls[0][0]).toBe("How much stock?");
    expect(screen.getByRole("link", { name: "Source: inventory" })).toHaveAttribute("href", "/workspace/inventory");
    expect(screen.getByRole("textbox", { name: "Ask Sanket AI about your data" })).toHaveValue("");
  });

  // The panel's identity, cancellation, unsafe-link and unavailable-state checks moved with it
  // to AssistantLauncher.test.tsx (the floating assistant replaced the per-page chat bar).
});
