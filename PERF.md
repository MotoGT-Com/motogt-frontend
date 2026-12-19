# Performance log

Read this before trying a new speed idea, and add to it afterwards, including ideas that did not work.

**How it was measured (2026-12-19):** Lighthouse, mobile settings, production build served locally with recorded
production API answers and 200 ms added per request. Two to four runs per step. These are lab numbers, not real visitors.

| Page | Score | Main image visible (LCP) | Page weight | Requests |
|---|---|---|---|---|
| Home | 68–71 → **86–88** | 4.7–5.1 s → **2.0 s** | 36 MB → **1.8 MB** | ~300 → ~135 |
| Motorcycles | 80–85 → **95–99** | 3.7 s → **1.2–1.3 s** | 17.5 MB → **0.9 MB** | ~212 → ~122 |
| Product | 72–75 → **94–98** | 5.5–6.5 s → **1.7–1.8 s** | 3.4 MB → **1.6 MB** | – → ~107 |

Weights exclude ~300 KB of Google Tag Manager, which only loaded in the last session's runs.

| Step | Result | Verdict |
|---|---|---|
| Load a card's second photo on hover only | Motorcycles 17.5 → 3.1 MB | kept |
| `prefetch="intent"` instead of `"render"` | Home ~300 → 154 requests, less main-thread work | kept |
| Resized photos through Vercel (`ProductImage`) | Product LCP 5.5 → 1.7 s; home 14 → 2.6 MB | kept |
| Same for menus, cart, search and tiles | Home 2.6 → 1.75 MB, score unchanged | kept for the bytes |
| Hover menus fetch data when first opened | ~15 fewer requests and API calls, score unchanged | kept for API load |
| Only 4 flags bundled, sign-in window on demand | ~6 fewer requests, score within noise | kept for the bytes |
| First row of motorcycle tiles loads first | LCP 3.4–3.7 → 1.3 s | kept |
| `fetchPriority="high"` on the home banner preload | Home LCP 4.0–6.2 → 2.0 s, score 64–72 → 86–88 | kept |

## Still slow

- Home page main-thread blocking (TBT) is ~450 ms; good is under 200 ms.
- Photo resizing only runs on Vercel and counts against the plan's image transformations. If the quota runs out,
  photos fall back to the originals. `vercel.json` and `app/lib/product-image.ts` must list the same sizes and hosts.
