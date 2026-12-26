# Shopping analytics

The site pushes these events to the dataLayer (`app/lib/analytics-ecommerce.ts`).
Google Tag Manager forwards them to GA4 with one tag.

| Event | When |
| --- | --- |
| `view_item` | Product page or quick view opened |
| `add_to_cart` | The API accepted the item |
| `view_cart` | Cart page opened with items in it |
| `checkout_login_prompt` | Signed-out shopper pressed checkout and was asked to register |
| `begin_checkout` | Checkout or guest checkout opened with items |
| `purchase` | Order placed (cash, card on delivery, CliQ) or card payment confirmed. Once per order number |
| `payment_failed` | `failure_reason`: `declined`, `timeout`, `status_check_failed`, `gateway_unavailable` |
| `search` / `search_no_results` | Typing settled; `search_term`. Emails and phone numbers are dropped |

WhatsApp orders keep their existing `whatsapp_order_click` event and are not
counted as purchases.

Never add names, emails, phone numbers or addresses to these events.

## Turning it on in Tag Manager (once, after the site is deployed)

1. Tag Manager > container `GTM-NJF7T45N` > Admin > Import Container.
2. Choose `gtm-shopping-steps.json`, the existing workspace, then **Merge** and
   **Rename conflicting tags**. Do not choose Overwrite: it deletes existing tags.
3. Check that it adds 1 tag, 1 trigger and 2 variables and deletes nothing.
4. Use Preview on the site, open a product and add it to the cart, and check
   that "GA4 - Shopping steps" fired. Then Submit > Publish.

## Seeing where shoppers leave

GA4 > Explore > Funnel exploration, with the steps `view_item`, `add_to_cart`,
`begin_checkout`, `purchase`. Break down by Device category or Session source.
To list search terms or failure reasons, first register `search_term` and
`failure_reason` in Admin > Custom definitions (event scope).
