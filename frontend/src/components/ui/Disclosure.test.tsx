import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { Disclosure } from "./Disclosure";

afterEach(() => { localStorage.clear(); vi.restoreAllMocks(); });

const details = () => screen.getByText("Stock check").closest("details") as HTMLDetailsElement;
const setOpen = (open: boolean) => { details().open = open; fireEvent(details(), new Event("toggle")); };

it("starts closed with its summary line visible", () => {
  render(<Disclosure title="Stock check" summary="3 SKUs low on cover">body</Disclosure>);
  expect(details().open).toBe(false);
  expect(screen.getByText("3 SKUs low on cover")).toBeVisible();
});

it("remembers being opened in this browser", () => {
  const first = render(<Disclosure title="Stock check" persistKey="dashboard.stock">body</Disclosure>);
  setOpen(true);
  expect(localStorage.getItem("sanket.disclosure.dashboard.stock")).toBe("open");
  first.unmount();
  render(<Disclosure title="Stock check" persistKey="dashboard.stock">body</Disclosure>);
  expect(details().open).toBe(true);
});

it("keeps working when browser storage is blocked", () => {
  vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("blocked"); });
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("blocked"); });
  render(<Disclosure title="Stock check" persistKey="dashboard.stock">body</Disclosure>);
  expect(() => setOpen(true)).not.toThrow();
  expect(details().open).toBe(true);
});

it("uses the requested heading level for its title", () => {
  render(<Disclosure title="Stock check" headingLevel={2}>body</Disclosure>);
  expect(screen.getByRole("heading", { level: 2, name: "Stock check" })).toBeInTheDocument();
});
