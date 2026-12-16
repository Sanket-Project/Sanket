import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, useNavigate } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useAuthStore } from "@/stores/auth";
import { resetAssistant } from "@/stores/assistant";

const api = vi.hoisted(() => ({ interpret: vi.fn(), question: vi.fn() }));
vi.mock("@/hooks/useCommunicationPreferences", () => ({ useCommunicationPreferences: () => ({ data: { preferences: { language: "en" } } }) }));
vi.mock("@/api/aiInteractive", () => ({ aiInteractiveApi: api }));
import { AssistantLauncher } from "./AssistantLauncher";
import { DataChat } from "./DataChat";

const answer = (text: string, href = "/inventory") => ({ state: "success", blocks: [{ text, kind: "fact", sources: [{ fact_id: "f", href }] }] });

function Harness({ withCard = false }: { withCard?: boolean }) {
  const navigate = useNavigate();
  return (
    <>
      <button type="button" onClick={() => navigate("/workspace/sales-analytics")}>Go to sales</button>
      {withCard && <DataChat variant="card" />}
      <AssistantLauncher />
    </>
  );
}
const renderAt = (path = "/workspace/inventory", withCard = false) =>
  render(<MemoryRouter initialEntries={[path]}><Harness withCard={withCard} /></MemoryRouter>);
const openAssistant = () => userEvent.click(screen.getByRole("button", { name: "Open Sanket AI" }));
const panel = () => screen.getByRole("dialog", { name: "Sanket AI" });

describe("floating Sanket AI", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetAssistant();
    useAuthStore.setState({ tenantId: "workspace-a", userId: "user-a", isAuthenticated: true });
  });

  it("opens from the floating button and says which screen it is reading", async () => {
    renderAt();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    await openAssistant();
    expect(panel()).toHaveTextContent("Looking at: Stock levels");
    expect(within(panel()).getAllByRole("button", { name: /^Ask: / })).toHaveLength(3);
    expect(within(panel()).getByRole("textbox", { name: "Ask Sanket AI about your data" })).toHaveFocus();
  });

  it("asks a suggested question with the screen it came from", async () => {
    api.question.mockResolvedValue(answer("Available units: 17."));
    renderAt();
    await openAssistant();
    const suggestion = within(panel()).getAllByRole("button", { name: /^Ask: / })[0];
    const text = suggestion.textContent ?? "";
    await userEvent.click(suggestion);
    await within(panel()).findByText("Available units: 17.");
    expect(api.question).toHaveBeenCalledWith(text, expect.any(AbortSignal), "en", "inventory");
    expect(within(panel()).getByRole("link", { name: "Source: inventory" })).toHaveAttribute("href", "/workspace/inventory");
  });

  it("keeps the conversation when you change page or minimise it", async () => {
    api.question.mockResolvedValue(answer("Available units: 17."));
    renderAt();
    await openAssistant();
    await userEvent.type(within(panel()).getByRole("textbox", { name: "Ask Sanket AI about your data" }), "How much stock?");
    await userEvent.click(within(panel()).getByRole("button", { name: "Send question" }));
    await within(panel()).findByText("Available units: 17.");

    await userEvent.click(screen.getByRole("button", { name: "Go to sales" }));
    expect(panel()).toHaveTextContent("Looking at: Sales");
    expect(within(panel()).getByText("Available units: 17.")).toBeInTheDocument();

    await userEvent.click(within(panel()).getByRole("button", { name: "Minimise assistant" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Open Sanket AI" })).toHaveFocus();
    await openAssistant();
    expect(within(panel()).getByText("Available units: 17.")).toBeInTheDocument();
  });

  it("shares one conversation with the dashboard card", async () => {
    api.question.mockResolvedValue(answer("Available units: 17."));
    renderAt("/workspace", true);
    await userEvent.type(screen.getByRole("textbox", { name: "Ask Sanket AI about your data" }), "How much stock?");
    await userEvent.click(screen.getByRole("button", { name: "Send question" }));
    await screen.findByText("Available units: 17.");
    await openAssistant();
    expect(within(panel()).getByText("Available units: 17.")).toBeInTheDocument();
  });

  it("expands for long answers and shrinks back", async () => {
    renderAt();
    await openAssistant();
    expect(panel()).toHaveAttribute("data-expanded", "false");
    await userEvent.click(within(panel()).getByRole("button", { name: "Expand assistant" }));
    expect(panel()).toHaveAttribute("data-expanded", "true");
    await userEvent.click(within(panel()).getByRole("button", { name: "Shrink assistant" }));
    expect(panel()).toHaveAttribute("data-expanded", "false");
  });

  it("minimises on Escape and hands focus back to the button", async () => {
    renderAt();
    await openAssistant();
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Open Sanket AI" })).toHaveFocus();
  });

  it("ends the conversation when closed", async () => {
    api.question.mockResolvedValue(answer("Available units: 17."));
    renderAt();
    await openAssistant();
    await userEvent.click(within(panel()).getAllByRole("button", { name: /^Ask: / })[0]);
    await within(panel()).findByText("Available units: 17.");
    await userEvent.click(within(panel()).getByRole("button", { name: "Close and end conversation" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    await openAssistant();
    expect(within(panel()).queryByText("Available units: 17.")).not.toBeInTheDocument();
    expect(within(panel()).getAllByRole("button", { name: /^Ask: / })).toHaveLength(3);
  });

  it("forgets the conversation when the workspace changes", async () => {
    api.question.mockResolvedValue(answer("Available units: 17."));
    renderAt();
    await openAssistant();
    await userEvent.click(within(panel()).getAllByRole("button", { name: /^Ask: / })[0]);
    await within(panel()).findByText("Available units: 17.");
    act(() => useAuthStore.setState({ tenantId: "workspace-b" }));
    await waitFor(() => expect(screen.queryByText("Available units: 17.")).not.toBeInTheDocument());
  });

  it("ends the conversation on sign-out, even for the same person signing back in", async () => {
    api.question.mockResolvedValue(answer("Available units: 17."));
    renderAt();
    await openAssistant();
    await userEvent.click(within(panel()).getAllByRole("button", { name: /^Ask: / })[0]);
    await within(panel()).findByText("Available units: 17.");
    act(() => useAuthStore.setState({ userId: null, tenantId: null, isAuthenticated: false }));
    act(() => useAuthStore.setState({ tenantId: "workspace-a", userId: "user-a", isAuthenticated: true }));
    await openAssistant();
    expect(within(panel()).queryByText("Available units: 17.")).not.toBeInTheDocument();
  });

  it("can cancel a question, drops its late answer and never links an unsafe source", async () => {
    let resolve!: (value: unknown) => void;
    api.question.mockReturnValue(new Promise((r) => { resolve = r; }));
    renderAt();
    await openAssistant();
    await userEvent.click(within(panel()).getAllByRole("button", { name: /^Ask: / })[0]);
    expect(within(panel()).getByRole("status")).toHaveTextContent("Reading your workspace sources");
    await userEvent.click(within(panel()).getByRole("button", { name: "Cancel question" }));
    resolve(answer("Late answer", "https://evil.test"));
    await waitFor(() => expect(screen.queryByText("Late answer")).not.toBeInTheDocument());
  });

  it.each([
    ["disabled", "feature_disabled", "Sanket AI is turned off for this workspace. An owner or admin can enable data questions in Settings > AI assistance."],
    ["policy_blocked", "sharing_disabled", "Data questions require aggregate data sharing. An owner or admin can enable it in Settings > AI assistance."],
    ["unavailable", "timeout", "AI answer unavailable. Open the source pages to review your data."],
  ])("explains a %s answer instead of hiding it", async (state, reason, message) => {
    api.question.mockResolvedValue({ state, reason, blocks: [] });
    renderAt();
    await openAssistant();
    await userEvent.click(within(panel()).getAllByRole("button", { name: /^Ask: / })[0]);
    await within(panel()).findByText(message);
  });

  it("says so when the request itself fails", async () => {
    api.question.mockRejectedValue(new Error("offline"));
    renderAt();
    await openAssistant();
    await userEvent.click(within(panel()).getAllByRole("button", { name: /^Ask: / })[0]);
    expect(await within(panel()).findByRole("alert")).toHaveTextContent("AI answer unavailable. Try again or open the source pages.");
  });
});
