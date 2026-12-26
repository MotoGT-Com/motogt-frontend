/**
 * GA4 shopping events, pushed to the GTM dataLayer.
 *
 * GTM forwards them with one tag: see docs/analytics/README.md.
 * Never put customer details (name, email, phone, address) in these events:
 * they leave the site for Google Analytics.
 */

/** Cart and catalogue prices are always stored in JOD. */
const CATALOGUE_CURRENCY = "JOD";
const PENDING_CARD_PURCHASE_KEY = "motogt_analytics_pending_purchase";
const TRACKED_PURCHASES_KEY = "motogt_analytics_tracked_purchases";
const MAX_REMEMBERED_PURCHASES = 20;

interface CatalogueItem {
  productId: string;
  itemCode?: string;
  productTranslations: { name?: string | null; languageCode: string }[];
  unitPrice: number;
  quantity: number;
}

/** The part of the checkout API response that analytics needs. */
export interface PlacedOrder {
  orderId: string;
  orderNumber: string;
  totalAmount: number;
  currency: string;
  taxAmount?: number;
  shippingAmount?: number;
  items?: {
    productId: string;
    productCode?: string;
    productName: string;
    quantity: number;
    unitPrice: number;
  }[];
}

interface PurchaseEcommerce {
  transaction_id: string;
  currency?: string;
  value?: number;
  tax?: number;
  shipping?: number;
  items: Record<string, unknown>[];
}

export type PaymentFailureReason =
  | "declined"
  | "timeout"
  | "status_check_failed"
  | "gateway_unavailable";

const roundMoney = (amount: number) => Math.round(amount * 1000) / 1000;

function push(event: string, params: Record<string, unknown>): void {
  if (typeof window === "undefined") return;
  const layer = window.dataLayer ?? (window.dataLayer = []);
  if ("ecommerce" in params) {
    // GTM merges pushes, so clear the previous event's items first.
    layer.push({ ecommerce: null });
  }
  layer.push({ event, ...params });
}

/** One product keeps one name in reports, whatever language is being browsed. */
function reportingName(translations: CatalogueItem["productTranslations"]) {
  const english = translations.find((t) => t.languageCode.startsWith("en"));
  return english?.name || translations[0]?.name || "";
}

function catalogueEcommerce(items: CatalogueItem[]) {
  return {
    currency: CATALOGUE_CURRENCY,
    value: roundMoney(
      items.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0)
    ),
    items: items.map((item) => ({
      item_id: item.itemCode || item.productId,
      item_name: reportingName(item.productTranslations),
      price: item.unitPrice,
      quantity: item.quantity,
    })),
  };
}

export function trackViewItem(item: Omit<CatalogueItem, "quantity">): void {
  push("view_item", {
    ecommerce: catalogueEcommerce([{ ...item, quantity: 1 }]),
  });
}

export function trackAddToCart(item: CatalogueItem): void {
  push("add_to_cart", { ecommerce: catalogueEcommerce([item]) });
}

export function trackViewCart(items: CatalogueItem[]): void {
  push("view_cart", { ecommerce: catalogueEcommerce(items) });
}

export function trackBeginCheckout(items: CatalogueItem[]): void {
  push("begin_checkout", { ecommerce: catalogueEcommerce(items) });
}

/** A signed-out shopper pressed checkout and was asked to register. */
export function trackCheckoutLoginPrompt(): void {
  push("checkout_login_prompt", {});
}

let lastSearchTerm: string | null = null;

export function trackSearch(searchTerm: string, resultsCount: number): void {
  // Shoppers sometimes paste contact details into search. Do not forward them.
  const looksPersonal =
    searchTerm.includes("@") || searchTerm.replace(/\D/g, "").length >= 9;
  if (looksPersonal) return;

  // The header and page search boxes share a term; report it once.
  if (searchTerm === lastSearchTerm) return;
  lastSearchTerm = searchTerm;

  push(resultsCount > 0 ? "search" : "search_no_results", {
    search_term: searchTerm.toLowerCase().slice(0, 100),
  });
}

export function trackPaymentFailed(reason: PaymentFailureReason): void {
  push("payment_failed", { failure_reason: reason });
}

function readStorage<T>(key: string): T | null {
  try {
    return JSON.parse(localStorage.getItem(key) ?? "null") as T | null;
  } catch {
    return null;
  }
}

function writeStorage(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage can be full or blocked. Analytics must never break checkout.
  }
}

function pushPurchaseOnce(ecommerce: PurchaseEcommerce): void {
  const stored = readStorage<string[]>(TRACKED_PURCHASES_KEY);
  const tracked = Array.isArray(stored) ? stored : [];
  if (tracked.includes(ecommerce.transaction_id)) return;

  push("purchase", { ecommerce });
  writeStorage(
    TRACKED_PURCHASES_KEY,
    [...tracked, ecommerce.transaction_id].slice(-MAX_REMEMBERED_PURCHASES)
  );
}

function orderEcommerce(order: PlacedOrder): PurchaseEcommerce {
  return {
    transaction_id: order.orderNumber,
    currency: order.currency,
    value: order.totalAmount,
    tax: order.taxAmount ?? 0,
    shipping: order.shippingAmount ?? 0,
    items: (order.items ?? []).map((item) => ({
      item_id: item.productCode || item.productId,
      item_name: item.productName,
      price: item.unitPrice,
      quantity: item.quantity,
    })),
  };
}

/** For orders paid later (cash, card on delivery, CliQ): placed = purchased. */
export function trackPurchase(order: PlacedOrder | undefined): void {
  if (!order?.orderNumber) return;
  pushPurchaseOnce(orderEcommerce(order));
}

/**
 * Card orders only count once the bank confirms. The shopper leaves the site
 * to pay, so keep the order until they come back.
 */
export function rememberCardPurchase(order: PlacedOrder): void {
  writeStorage(PENDING_CARD_PURCHASE_KEY, {
    orderId: order.orderId,
    ecommerce: orderEcommerce(order),
  });
}

export function trackCardPurchaseConfirmed(payment: {
  orderId: string;
  orderNumber: string;
  amount?: number | string;
  currency?: string;
}): void {
  const pending = readStorage<{
    orderId: string;
    ecommerce: PurchaseEcommerce;
  }>(PENDING_CARD_PURCHASE_KEY);

  if (pending?.orderId === payment.orderId) {
    pushPurchaseOnce(pending.ecommerce);
    try {
      localStorage.removeItem(PENDING_CARD_PURCHASE_KEY);
    } catch {
      // Harmless: the order is already remembered as tracked.
    }
    return;
  }

  // Paid later from the orders page or another tab: the items are unknown.
  const amount = Number(payment.amount);
  pushPurchaseOnce({
    transaction_id: payment.orderNumber,
    // GA4 ignores a value without a currency, so send both or neither.
    ...(payment.currency && Number.isFinite(amount)
      ? { currency: payment.currency, value: amount }
      : {}),
    items: [],
  });
}
