import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useSidebarStore } from "@/stores/sidebar";
import { decisionsApi } from "@/api/decisions";

vi.mock("@/api/decisions", () => ({ decisionsApi: { list: vi.fn().mockResolvedValue({ decisions: [] }) } }));
vi.mock("@/api/industry", () => ({ industryApi: { workspace: vi.fn().mockResolvedValue({ name: "Swecha Apparel" }) } }));
vi.mock("@/api/build", () => ({ buildApi: { info: vi.fn().mockResolvedValue(null) }, shortSha: (s: string) => s }));
vi.mock("@/hooks/useWorkspaceIndustry", () => ({ useWorkspaceIndustry: () => "fashion" }));

import { Sidebar } from "@/components/layout/Sidebar";

// Deep audit F10/F11: the mobile drawer let Tab escape into the obscured page,
// left focus on the trigger, kept closed navigation in the tab order, and used
// white-on-white search styling.

function setViewport(desktop: boolean) {
  window.matchMedia = vi.fn().mockImplementation((query: string) => ({
    matches: desktop && query.includes("min-width"),
    media: query,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    addListener: vi.fn(),
    removeListener: vi.fn(),
    onchange: null,
    dispatchEvent: vi.fn(),
  }));
}

function Harness() {
  const toggle = useSidebarStore((s) => s.toggleMobile);
  return (
    <>
      <Sidebar />
      <div id="app-main-column">
        <button type="button" onClick={toggle}>Open navigation</button>
        <button type="button">Currency</button>
      </div>
    </>
  );
}

const renderHarness = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter><Harness /></MemoryRouter>
    </QueryClientProvider>,
  );

// Selected directly: an aria-hidden landmark has no computed accessible name.
const drawer = () => {
  const aside = document.querySelector<HTMLElement>('aside[aria-label="Main navigation"]');
  if (!aside) throw new Error("navigation landmark not rendered");
  return aside;
};

async function openDrawer() {
  const opener = screen.getByRole("button", { name: "Open navigation" });
  opener.focus();
  fireEvent.click(opener);
  await waitFor(() => expect(screen.getByRole("button", { name: "Close navigation" })).toHaveFocus());
  return opener;
}

describe("Sidebar mobile drawer", () => {
  beforeEach(() => {
    setViewport(false);
    useSidebarStore.setState({ mobileOpen: false, collapsed: false });
  });
  afterEach(() => act(() => useSidebarStore.setState({ mobileOpen: false })));

  it("keeps closed navigation out of the keyboard and accessibility trees", () => {
    renderHarness();
    expect(drawer()).toHaveAttribute("inert");
    expect(drawer()).toHaveAttribute("aria-hidden", "true");
  });

  it("moves focus into the drawer and makes the page behind it inert", async () => {
    renderHarness();
    await openDrawer();
    expect(drawer()).not.toHaveAttribute("inert");
    expect(document.getElementById("app-main-column")).toHaveAttribute("inert");
  });

  it("keeps Tab inside the open drawer", async () => {
    renderHarness();
    await openDrawer();
    const focusables = drawer().querySelectorAll<HTMLElement>("a[href], button:not([disabled]), input");
    const last = focusables[focusables.length - 1];
    last.focus();

    fireEvent.keyDown(drawer(), { key: "Tab" });
    expect(focusables[0]).toHaveFocus();

    fireEvent.keyDown(drawer(), { key: "Tab", shiftKey: true });
    expect(last).toHaveFocus();
  });

  it("wraps from the last VISIBLE control even when hidden controls follow it", async () => {
    // Found in a real browser: the desktop-only Collapse button is display:none
    // on mobile, so focus never reached the DOM-last control and escaped.
    const original = HTMLElement.prototype.checkVisibility;
    HTMLElement.prototype.checkVisibility = function () {
      return !/collapse sidebar|expand sidebar/i.test(this.getAttribute("aria-label") ?? "");
    };
    try {
      renderHarness();
      await openDrawer();
      const visible = Array.from(drawer().querySelectorAll<HTMLElement>("a[href], button:not([disabled]), input"))
        .filter((el) => el.checkVisibility());
      visible[visible.length - 1].focus();

      fireEvent.keyDown(drawer(), { key: "Tab" });

      expect(visible[0]).toHaveFocus();
    } finally {
      HTMLElement.prototype.checkVisibility = original;
    }
  });

  it("still skips hidden controls where checkVisibility is unavailable (older Safari)", async () => {
    const original = HTMLElement.prototype.checkVisibility;
    const rects = HTMLElement.prototype.getClientRects;
    // @ts-expect-error -- simulate a browser without checkVisibility
    delete HTMLElement.prototype.checkVisibility;
    HTMLElement.prototype.getClientRects = function () {
      const hidden = /collapse sidebar|expand sidebar/i.test(this.getAttribute("aria-label") ?? "");
      return (hidden ? [] : [{}]) as unknown as DOMRectList;
    };
    try {
      renderHarness();
      await openDrawer();
      const visible = Array.from(drawer().querySelectorAll<HTMLElement>("a[href], button:not([disabled]), input"))
        .filter((el) => el.getClientRects().length > 0);
      visible[visible.length - 1].focus();

      fireEvent.keyDown(drawer(), { key: "Tab" });

      expect(visible[0]).toHaveFocus();
    } finally {
      HTMLElement.prototype.checkVisibility = original;
      HTMLElement.prototype.getClientRects = rects;
    }
  });

  it("closes on Escape and returns focus to the opener", async () => {
    renderHarness();
    const opener = await openDrawer();

    fireEvent.keyDown(document, { key: "Escape" });

    await waitFor(() => expect(opener).toHaveFocus());
    expect(drawer()).toHaveAttribute("inert");
    expect(document.getElementById("app-main-column")).not.toHaveAttribute("inert");
  });

  it("offers a close control inside the drawer", async () => {
    renderHarness();
    await openDrawer();
    fireEvent.click(screen.getByRole("button", { name: "Close navigation" }));
    expect(useSidebarStore.getState().mobileOpen).toBe(false);
  });

  it("is never inert on desktop", () => {
    setViewport(true);
    renderHarness();
    expect(drawer()).not.toHaveAttribute("inert");
    expect(drawer()).not.toHaveAttribute("aria-hidden");
  });
});

describe("Sidebar has no page search", () => {
  beforeEach(() => setViewport(true));

  it("leaves workspace identity to the header", () => {
    useSidebarStore.setState({ collapsed: false });
    renderHarness();
    expect(screen.queryByText("Workspace", { exact: true })).not.toBeInTheDocument();
    expect(screen.queryByText("Fashion & Apparel")).not.toBeInTheDocument();
  });

  it("offers no find-a-page field or Ctrl K hint", () => {
    renderHarness();
    expect(screen.queryByRole("searchbox")).not.toBeInTheDocument();
    expect(screen.queryByText("Ctrl K")).not.toBeInTheDocument();
  });
});

describe("Sidebar feature visibility", () => {
  beforeEach(() => setViewport(true));

  it("does not expose retired planning and measurement tabs", () => {
    renderHarness();

    expect(screen.queryByRole("link", { name: "Scenarios" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Forecast Accuracy" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "External Signals" })).not.toBeInTheDocument();
  });
});

describe("Sidebar groups", () => {
  beforeEach(() => { setViewport(true); localStorage.clear(); sessionStorage.clear(); useSidebarStore.setState({ collapsed: false, mobileOpen: false }); });
  const renderAt = (path: string) => render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[path]}><Sidebar /></MemoryRouter>
    </QueryClientProvider>,
  );

  it("labels the groups and leads with forecasting", () => {
    renderAt("/workspace");
    for (const label of ["Forecasting", "Stock", "Insights"]) expect(screen.getByText(label)).toBeInTheDocument();
    expect(screen.getAllByRole("link").slice(0, 4).map((a) => a.textContent)).toEqual(["Dashboard", "Forecasts", "Buying sheet", "Decisions"]);
    expect(screen.getByRole("link", { name: "Dashboard" })).toHaveAttribute("aria-current", "page");
  });

  it("gives each section its own colour", () => {
    renderAt("/workspace");
    // The selected link also carries `tone-soft`, so look for a section colour by name.
    const sections = ".tone-bronze, .tone-teal, .tone-plum, .tone-slate, .tone-olive";
    const tone = (element: HTMLElement) => element.closest(sections)?.className.match(/tone-(bronze|teal|plum|slate|olive)/)?.[1];
    expect(tone(screen.getByRole("link", { name: "Dashboard" }))).toBe("bronze");
    expect(tone(screen.getByRole("button", { name: /Inventory/ }))).toBe("teal");
    expect(tone(screen.getByRole("button", { name: /Analytics/ }))).toBe("plum");
    expect(tone(screen.getByRole("link", { name: "Settings" }))).toBe("slate");
  });

  it("opens the group of the page you are on and marks the page", () => {
    renderAt("/workspace/alerts");
    expect(screen.getByRole("button", { name: /Inventory/ })).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("link", { name: "Shortage alerts" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("button", { name: /Catalog/ })).toHaveAttribute("aria-expanded", "false");
  });

  it("toggles a folded group and remembers it", () => {
    renderAt("/workspace");
    expect(screen.queryByRole("link", { name: "SKUs" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Catalog/ }));
    expect(screen.getByRole("link", { name: "SKUs" })).toBeInTheDocument();
    expect(JSON.parse(localStorage.getItem("sanket.nav.open") ?? "[]")).toContain("catalog");
  });

  it("folds the group of the page you are on when you click it, and opens it again", () => {
    renderAt("/workspace/products");
    const catalog = screen.getByRole("button", { name: /Catalog/ });
    expect(catalog).toHaveAttribute("aria-expanded", "true");
    fireEvent.click(catalog);
    expect(catalog).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("link", { name: "SKUs" })).not.toBeInTheDocument();
    fireEvent.click(catalog);
    expect(catalog).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("link", { name: "Products" })).toHaveAttribute("aria-current", "page");
  });

  it.each([
    ["/workspace/alerts", /Inventory/],
    ["/workspace/trends", /Analytics/],
    ["/workspace/integrations", /Data & connections/],
  ])("folds every group the same way (%s)", (path, name) => {
    renderAt(path);
    const button = screen.getByRole("button", { name });
    expect(button).toHaveAttribute("aria-expanded", "true");
    fireEvent.click(button);
    expect(button).toHaveAttribute("aria-expanded", "false");
  });

  it("keeps a folded group marked when it holds the current page", () => {
    renderAt("/workspace/skus");
    const catalog = screen.getByRole("button", { name: /Catalog/ });
    fireEvent.click(catalog);
    expect(catalog).toHaveAttribute("aria-expanded", "false");
    expect(catalog).toHaveAttribute("data-active", "true");
    expect(screen.getByRole("button", { name: /Inventory/ })).not.toHaveAttribute("data-active");
  });

  it("remembers a folded current group across a refresh of the same page", () => {
    const first = renderAt("/workspace/products");
    fireEvent.click(screen.getByRole("button", { name: /Catalog/ }));
    first.unmount();
    renderAt("/workspace/products");
    expect(screen.getByRole("button", { name: /Catalog/ })).toHaveAttribute("aria-expanded", "false");
  });

  it("opens a folded group again when you arrive at one of its pages from elsewhere", () => {
    const first = renderAt("/workspace/products");
    fireEvent.click(screen.getByRole("button", { name: /Catalog/ }));
    first.unmount();
    const second = renderAt("/workspace/inventory");
    second.unmount();
    renderAt("/workspace/skus");
    expect(screen.getByRole("button", { name: /Catalog/ })).toHaveAttribute("aria-expanded", "true");
  });

  it("keeps Hybrid inside the Forecasts page, not the sidebar", () => {
    renderAt("/workspace/forecasts/hybrid");
    expect(screen.getByRole("link", { name: "Forecasts" })).toHaveAttribute("aria-current", "page");
    expect(screen.queryByRole("link", { name: /Hybrid/ })).not.toBeInTheDocument();
  });

  it("shows the shortage risk count on the Inventory group, and says what the count is", async () => {
    vi.mocked(decisionsApi.list).mockResolvedValueOnce({ decisions: [{ urgency: "critical", inputs: {} }] } as never);
    renderAt("/workspace");
    await waitFor(() => expect(screen.getByRole("button", { name: "Inventory 1 at risk" })).toBeInTheDocument());
    expect(screen.getByRole("link", { name: "Decisions 1 open" })).toBeInTheDocument();
    expect(within(screen.getByRole("button", { name: "Inventory 1 at risk" })).queryByLabelText(/pending/)).not.toBeInTheDocument();
  });

  it("announces the counts on the collapsed rail too", async () => {
    useSidebarStore.setState({ collapsed: true });
    vi.mocked(decisionsApi.list).mockResolvedValueOnce({ decisions: [{ urgency: "critical", inputs: {} }] } as never);
    renderAt("/workspace");
    expect(await screen.findByRole("button", { name: "Inventory, 1 at risk" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Decisions, 1 open" })).toBeInTheDocument();
  });

  it("shows a folded group's pages in a pop-out on the collapsed rail", () => {
    useSidebarStore.setState({ collapsed: true });
    renderAt("/workspace");
    const catalog = screen.getByRole("button", { name: "Catalog" });
    act(() => catalog.focus());
    expect(screen.getByRole("link", { name: "Products" })).toBeInTheDocument();
    fireEvent.keyDown(catalog, { key: "Escape" });
    expect(screen.queryByRole("link", { name: "Products" })).not.toBeInTheDocument();
  });

  it("keeps the rail pop-out open when the person clicks after hovering or tabbing to it", () => {
    useSidebarStore.setState({ collapsed: true });
    renderAt("/workspace");
    const catalog = screen.getByRole("button", { name: "Catalog" });
    fireEvent.mouseEnter(catalog.parentElement as HTMLElement);
    fireEvent.click(catalog);
    expect(catalog).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("link", { name: "Products" })).toBeInTheDocument();
    fireEvent.mouseLeave(catalog.parentElement as HTMLElement);
    act(() => catalog.focus());
    fireEvent.click(catalog);
    expect(screen.getByRole("link", { name: "Products" })).toBeInTheDocument();
  });

  it("returns focus to the rail button when Escape closes the pop-out from inside it", () => {
    useSidebarStore.setState({ collapsed: true });
    renderAt("/workspace");
    const catalog = screen.getByRole("button", { name: "Catalog" });
    act(() => catalog.focus());
    const products = screen.getByRole("link", { name: "Products" });
    act(() => products.focus());
    fireEvent.keyDown(products, { key: "Escape" });
    expect(screen.queryByRole("link", { name: "Products" })).not.toBeInTheDocument();
    expect(catalog).toHaveFocus();
  });
});
