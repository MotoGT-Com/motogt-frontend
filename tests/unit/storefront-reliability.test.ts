import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildInvoiceHtml } from "~/lib/print-invoice";
import { safeReturnPath } from "~/lib/safe-return-path";

describe("safeReturnPath", () => {
  it("keeps pages on this site, with their query", () => {
    expect(safeReturnPath("/checkout?step=2#pay")).toBe("/checkout?step=2#pay");
  });

  it.each([
    "https://evil.example",
    "//evil.example",
    "/\\evil.example",
    "/\t/evil.example",
    "javascript:alert(1)",
    "",
    null,
  ])("sends %j to the home page", (value) => {
    expect(safeReturnPath(value)).toBe("/");
  });
});

describe("invoice", () => {
  const order = {
    orderNumber: "ORD-1",
    createdAt: "2026-12-01",
    status: "paid",
    currency: "AED",
    totalAmount: 120,
    items: [
      { quantity: 2, unitPrice: 60, product: { translations: [{ name: "<script>x</script>" }] } },
    ],
    shippingAddress: { addressLine1: '<img src=x onerror="alert(1)">', city: "Dubai" },
  };

  it("uses the currency the order was paid in", () => {
    const html = buildInvoiceHtml(order);
    expect(html).toContain("AED 120");
    expect(html).not.toContain("JOD");
  });

  it("shows customer text as text, not as HTML", () => {
    const html = buildInvoiceHtml(order);
    expect(html).not.toContain("<img src=x");
    expect(html).not.toContain("<script>x</script>");
    expect(html).toContain("&lt;script&gt;x&lt;/script&gt;");
  });
});

describe("signed-in session in the browser", () => {
  const apiCalls: Request[] = [];
  let refreshes = 0;
  let refreshStatus = 200;

  async function load(cookieToken: string | null) {
    vi.resetModules();
    const { accessTokenCookie } = await import("~/lib/auth-middleware");
    const doc = { cookie: cookieToken ? await accessTokenCookie.serialize(cookieToken) : "" };
    vi.stubGlobal("window", {});
    vi.stubGlobal("document", doc);
    await import("~/lib/api-client");
    const { client } = await import("~/lib/client/client.gen");
    client.setConfig({ ...client.getConfig(), baseUrl: "https://api.test" });
    return { doc, get: () => client.get({ url: "/cart" }) };
  }

  beforeEach(() => {
    apiCalls.length = 0;
    refreshes = 0;
    refreshStatus = 200;
    vi.stubGlobal("fetch", async (input: Request | string) => {
      if (typeof input === "string") {
        refreshes++;
        return Response.json({ accessToken: "fresh" }, { status: refreshStatus });
      }
      apiCalls.push(input);
      return Response.json({});
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  const tokens = () => apiCalls.map((r) => r.headers.get("Authorization"));

  it("renews an expired token before sending, once for parallel calls", async () => {
    const { doc, get } = await load("first");
    await get();
    doc.cookie = ""; // five minutes later
    await Promise.all([get(), get(), get()]);

    expect(tokens()).toEqual(["Bearer first", "Bearer fresh", "Bearer fresh", "Bearer fresh"]);
    expect(refreshes).toBe(1);
  });

  it("never tries to renew for guests, and stops after a sign-out", async () => {
    const guest = await load(null);
    await guest.get();
    expect(refreshes).toBe(0);

    const { doc, get } = await load("first");
    await get();
    doc.cookie = "";
    refreshStatus = 401;
    await get();
    await get();
    expect(refreshes).toBe(1);
  });
});
