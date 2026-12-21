import { afterEach, expect, test, vi } from "vitest";
import { fetchHistoryDashboard } from "../../lib/dashboard";
import { fixture } from "../fixtures";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

test.each(["404", "network"])(
  "only development falls back to the dashboard on an initial history %s failure",
  async (failure) => {
    const requests: string[] = [];
    vi.stubGlobal("fetch", async (url: URL) => {
      requests.push(url.pathname);
      if (url.pathname === "/api/v1/dashboard") return Response.json(fixture);
      if (failure === "network") throw new TypeError("offline");
      return new Response(null, { status: 404 });
    });
    const load = () =>
      fetchHistoryDashboard("simulation", new AbortController().signal, "", "");
    vi.stubEnv("NEXT_PUBLIC_ENVIRONMENT", "development");
    await expect(load()).resolves.toMatchObject({ history: fixture.history });
    expect(requests).toEqual(["/api/v1/history", "/api/v1/dashboard"]);

    requests.length = 0;
    vi.stubEnv("NEXT_PUBLIC_ENVIRONMENT", "production");
    await expect(load()).rejects.toThrow();
    expect(requests).toEqual(["/api/v1/history"]);
  },
);
