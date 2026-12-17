import { afterEach, describe, expect, it, vi } from "vitest";
import { apiFetch } from "@/api/http";

describe("apiFetch HTTP client", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("sends credentials: include, unwraps envelope, and omits CSRF header on GET", async () => {
    const mockFetch = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ status: "success", data: { ok: true } }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );
    vi.stubGlobal("fetch", mockFetch);

    const res = await apiFetch<{ ok: boolean }>("/health");
    expect(res).toEqual({ ok: true });
    const [, init] = mockFetch.mock.calls[0]!;
    expect(init.credentials).toBe("include");
    expect((init.headers as Record<string, string>)["X-Rita-Client"]).toBeUndefined();
  });

  it("injects X-Rita-Client: web on POST and omits Content-Type for FormData", async () => {
    const mockFetch = vi.fn().mockResolvedValue(new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", mockFetch);

    const fd = new FormData();
    fd.append("file", new Blob(["a,b\n1,2"]), "sales.csv");
    const res = await apiFetch("/businesses/b1/uploads/sales", {
      method: "POST",
      body: fd,
      isFormData: true,
    });
    expect(res).toBeNull();
    const [, init] = mockFetch.mock.calls[0]!;
    const headers = init.headers as Record<string, string>;
    expect(headers["X-Rita-Client"]).toBe("web");
    expect(headers["Content-Type"]).toBeUndefined();
  });

  it("performs single-flight /auth/refresh for concurrent 401 responses", async () => {
    let refreshCalls = 0;
    const callsPerPath: Record<string, number> = {};

    const mockFetch = vi.fn(async (url: string) => {
      if (url.endsWith("/auth/refresh")) {
        refreshCalls += 1;
        await new Promise((r) => setTimeout(r, 15));
        return new Response(
          JSON.stringify({ status: "success", data: { refreshed: true } }),
          { status: 200 },
        );
      }
      callsPerPath[url] = (callsPerPath[url] ?? 0) + 1;
      if (callsPerPath[url] === 1) {
        return new Response(
          JSON.stringify({ status: "error", message: "Expired" }),
          { status: 401 },
        );
      }
      return new Response(
        JSON.stringify({ status: "success", data: { url } }),
        { status: 200 },
      );
    });
    vi.stubGlobal("fetch", mockFetch);

    const [a, b] = await Promise.all([
      apiFetch<{ url: string }>("/businesses"),
      apiFetch<{ url: string }>("/users/me"),
    ]);

    expect(refreshCalls).toBe(1);
    expect(a.url).toContain("/businesses");
    expect(b.url).toContain("/users/me");
  });
});
