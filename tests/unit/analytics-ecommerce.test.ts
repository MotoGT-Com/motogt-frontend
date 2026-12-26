import { beforeEach, describe, expect, it, vi } from "vitest";
import * as analytics from "~/lib/analytics-ecommerce";

const item = {
  productId: "p1",
  itemCode: "990050",
  productTranslations: [
    { name: "خوذة", languageCode: "ar" },
    { name: "Helmet", languageCode: "en" },
  ],
  unitPrice: 10.1,
  quantity: 3,
};
const order = {
  orderId: "o1",
  orderNumber: "MGT-1",
  totalAmount: 45,
  currency: "USD",
  taxAmount: 0,
  shippingAmount: 0,
  items: [
    { productId: "p1", productCode: "990050", productName: "Helmet", quantity: 3, unitPrice: 15 },
  ],
  userEmail: "buyer@example.com",
  guestPhone: "+962790000000",
};
const confirmed = { orderId: "o1", orderNumber: "MGT-1", amount: "45", currency: "USD" };
const events = (name: string) =>
  (window.dataLayer ?? []).filter((e) => e.event === name) as any[];

beforeEach(() => {
  window.dataLayer = [];
  localStorage.clear();
});

describe("cart steps", () => {
  it("reports the line value and the English name in any language", () => {
    analytics.trackAddToCart(item);
    expect(events("add_to_cart")[0].ecommerce).toEqual({
      currency: "JOD",
      value: 30.3,
      items: [{ item_id: "990050", item_name: "Helmet", price: 10.1, quantity: 3 }],
    });
  });

  it("clears the previous event's items before each push", () => {
    analytics.trackViewCart([item]);
    expect(window.dataLayer![0]).toEqual({ ecommerce: null });
  });
});

describe("purchase", () => {
  it("counts an order once, in the currency it was paid in", () => {
    analytics.trackPurchase(order);
    analytics.trackPurchase(order);
    expect(events("purchase")).toHaveLength(1);
    expect(events("purchase")[0].ecommerce).toMatchObject({
      transaction_id: "MGT-1", value: 45, currency: "USD",
    });
  });

  it("never sends or stores customer details", () => {
    analytics.rememberCardPurchase(order);
    analytics.trackPurchase(order);
    const everything = JSON.stringify(window.dataLayer) + JSON.stringify({ ...localStorage });
    expect(everything).not.toMatch(/buyer@|962790/);
  });

  it("counts a card order only after the payment is confirmed", () => {
    analytics.rememberCardPurchase(order);
    expect(events("purchase")).toHaveLength(0);
    analytics.trackCardPurchaseConfirmed(confirmed);
    analytics.trackCardPurchaseConfirmed(confirmed);
    expect(events("purchase")).toHaveLength(1);
    expect(events("purchase")[0].ecommerce.items).toHaveLength(1);
  });

  it("does not attach another order's items to a confirmed payment", () => {
    analytics.rememberCardPurchase(order);
    analytics.trackCardPurchaseConfirmed({ ...confirmed, orderId: "o2", orderNumber: "MGT-2", amount: 9 });
    expect(events("purchase")[0].ecommerce).toEqual({
      transaction_id: "MGT-2", currency: "USD", value: 9, items: [],
    });
  });

  it("does not throw when storage is blocked", () => {
    const blocked = () => { throw new Error("blocked"); };
    const spies = [
      vi.spyOn(Storage.prototype, "getItem").mockImplementation(blocked),
      vi.spyOn(Storage.prototype, "setItem").mockImplementation(blocked),
    ];
    expect(() => {
      analytics.rememberCardPurchase(order);
      analytics.trackPurchase(order);
    }).not.toThrow();
    spies.forEach((spy) => spy.mockRestore());
    expect(events("purchase")).toHaveLength(1);
  });
});

describe("search", () => {
  it("separates searches that found nothing", () => {
    analytics.trackSearch("Exhaust", 5);
    analytics.trackSearch("Sidecar", 0);
    expect(events("search")[0].search_term).toBe("exhaust");
    expect(events("search_no_results")[0].search_term).toBe("sidecar");
  });

  it("reports one search when two search boxes show the same term", () => {
    analytics.trackSearch("mirror", 2);
    analytics.trackSearch("mirror", 2);
    expect(events("search")).toHaveLength(1);
  });

  it("drops emails and phone numbers but keeps product codes", () => {
    analytics.trackSearch("me@example.com", 0);
    analytics.trackSearch("079 000 0000", 0);
    analytics.trackSearch("990050", 1);
    expect(events("search_no_results")).toHaveLength(0);
    expect(events("search")).toHaveLength(1);
  });
});
