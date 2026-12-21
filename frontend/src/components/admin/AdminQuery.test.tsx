import { screen } from "@testing-library/react";
import { useQuery } from "@tanstack/react-query";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";
import { AdminQuery } from "./AdminQuery";
import { renderAdmin } from "./testUtils";

const axiosError = (status: number, data: unknown) =>
  Object.assign(new Error(`HTTP ${status}`), { isAxiosError: true, response: { status, data } });

function Probe({ fn, onSupportRequired }: { fn: () => Promise<string[]>; onSupportRequired?: () => React.ReactNode }) {
  const query = useQuery({ queryKey: ["probe"], queryFn: fn });
  return (
    <AdminQuery
      query={query}
      title="Customers"
      isEmpty={(rows) => rows.length === 0}
      empty={<p>No customers yet</p>}
      onSupportRequired={onSupportRequired}
    >
      {(rows) => <p>{rows.join(", ")}</p>}
    </AdminQuery>
  );
}

it("shows the unavailable reason for a 503", async () => {
  renderAdmin(
    <Probe
      fn={() =>
        Promise.reject(
          axiosError(503, { detail: "unavailable", reason: "PLATFORM_DATABASE_URL is not configured" }),
        )
      }
    />,
  );
  expect(await screen.findByText("PLATFORM_DATABASE_URL is not configured")).toBeInTheDocument();
  expect(screen.getByText("Customers")).toBeInTheDocument();
});

it("renders the support form slot for support_session_required", async () => {
  renderAdmin(
    <Probe
      fn={() => Promise.reject(axiosError(403, { detail: "x", code: "support_session_required" }))}
      onSupportRequired={() => <form aria-label="Open a support session" />}
    />,
  );
  expect(await screen.findByRole("form", { name: "Open a support session" })).toBeInTheDocument();
});

it("says a session is needed when no form slot is given", async () => {
  renderAdmin(
    <Probe fn={() => Promise.reject(axiosError(403, { detail: "x", code: "support_session_required" }))} />,
  );
  expect(await screen.findByText("Open a support session to see this.")).toBeInTheDocument();
});

it("offers a retry for other errors, and shows data and the empty state", async () => {
  const fn = vi
    .fn<() => Promise<string[]>>()
    .mockRejectedValueOnce(axiosError(500, { detail: "Internal Server Error" }))
    .mockResolvedValueOnce([]);
  renderAdmin(<Probe fn={fn} />);
  expect(await screen.findByRole("alert")).toHaveTextContent("Couldn't load customers");
  await userEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(await screen.findByText("No customers yet")).toBeInTheDocument();
});

it("renders the data", async () => {
  renderAdmin(<Probe fn={() => Promise.resolve(["Acme", "Kora"])} />);
  expect(await screen.findByText("Acme, Kora")).toBeInTheDocument();
});

it("drops cached data once a refetch says a support session is needed", async () => {
  const fn = vi
    .fn<() => Promise<string[]>>()
    .mockResolvedValueOnce(["KR-001"])
    .mockRejectedValue(axiosError(403, { detail: "x", code: "support_session_required" }));
  const { client } = renderAdmin(<Probe fn={fn} />);
  expect(await screen.findByText("KR-001")).toBeInTheDocument();
  await client.refetchQueries({ queryKey: ["probe"] });
  expect(await screen.findByText("Open a support session to see this.")).toBeInTheDocument();
  expect(screen.queryByText("KR-001")).not.toBeInTheDocument();
});
