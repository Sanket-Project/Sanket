import { act, fireEvent, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useLocation } from "react-router";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const { search } = vi.hoisted(() => ({ search: vi.fn() }));
vi.mock("@/api/admin", async (original) => {
  const actual = await original<typeof import("@/api/admin")>();
  return { ...actual, adminApi: { ...actual.adminApi, search } };
});

import { GlobalSearch } from "./GlobalSearch";
import { renderAdmin } from "./testUtils";

function Where() {
  return <p data-testid="where">{useLocation().pathname}</p>;
}

beforeEach(() => {
  search.mockReset();
  search.mockResolvedValue({
    results: [
      { kind: "tenant", id: "t-1", tenant_id: "t-1", label: "Acme Apparel", secondary: "acme", href: "/admin/customers/t-1" },
    ],
  });
});

afterEach(() => {
  vi.useRealTimers();
});

const input = () => screen.getByRole("searchbox", { name: "Search customers and people" });

it("focuses search on / but not while typing elsewhere", async () => {
  renderAdmin(
    <>
      <GlobalSearch />
      <input aria-label="Other field" />
    </>,
  );
  const user = userEvent.setup();
  await user.keyboard("/");
  expect(input()).toHaveFocus();
  expect(input()).toHaveValue("");

  const other = screen.getByRole("textbox", { name: "Other field" });
  await user.click(other);
  await user.keyboard("a/b");
  expect(other).toHaveFocus();
  expect(other).toHaveValue("a/b");
});

it("debounces search by 200 ms and needs two characters", async () => {
  vi.useFakeTimers();
  renderAdmin(<GlobalSearch />);
  fireEvent.change(input(), { target: { value: "a" } });
  await act(() => vi.advanceTimersByTimeAsync(500));
  expect(search).not.toHaveBeenCalled();

  fireEvent.change(input(), { target: { value: "ac" } });
  await act(() => vi.advanceTimersByTimeAsync(199));
  expect(search).not.toHaveBeenCalled();
  await act(() => vi.advanceTimersByTimeAsync(1));
  expect(search).toHaveBeenCalledTimes(1);
  expect(search.mock.calls[0][0]).toBe("ac");
});

it("opens a result", async () => {
  renderAdmin(
    <>
      <GlobalSearch />
      <Where />
    </>,
  );
  const user = userEvent.setup();
  await user.type(input(), "acme");
  await user.click(await screen.findByRole("link", { name: /Acme Apparel/ }));
  expect(screen.getByTestId("where")).toHaveTextContent("/admin/customers/t-1");
  expect(screen.queryByRole("link", { name: /Acme Apparel/ })).not.toBeInTheDocument();
});

it("clears and closes on Escape, and says when nothing matched", async () => {
  search.mockResolvedValueOnce({ results: [] });
  renderAdmin(<GlobalSearch />);
  const user = userEvent.setup();
  await user.type(input(), "zz");
  expect(await screen.findByText("No customers or people match “zz”.")).toBeInTheDocument();
  await user.keyboard("{Escape}");
  expect(input()).toHaveValue("");
  expect(screen.queryByText(/No customers or people match/)).not.toBeInTheDocument();
});
