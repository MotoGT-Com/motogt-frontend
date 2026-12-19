/**
 * Product image URLs from the API should prefer WebP/AVIF at the origin.
 * When `VITE_PRODUCT_IMAGE_FORMAT` is set (e.g. `webp`), a format query is appended
 * for CDNs/APIs that honor it; otherwise the URL is unchanged.
 */
export function productImageWithFormatPreference(url: string | undefined | null): string {
  if (!url?.trim()) return "";
  const u = url.trim();
  const lower = u.toLowerCase();
  if (lower.endsWith(".webp") || lower.endsWith(".avif")) return u;

  const fmt =
    typeof import.meta.env.VITE_PRODUCT_IMAGE_FORMAT === "string"
      ? import.meta.env.VITE_PRODUCT_IMAGE_FORMAT.trim()
      : "";
  if (!fmt) return u;

  const sep = u.includes("?") ? "&" : "?";
  return `${u}${sep}format=${encodeURIComponent(fmt)}`;
}

/**
 * Widths and quality must match `images` in vercel.json: the optimizer rejects
 * anything else. Each extra width is another billed transformation per photo.
 */
export const OPTIMIZED_IMAGE_WIDTHS = [256, 384, 640, 828, 1280] as const;
export const OPTIMIZED_IMAGE_QUALITY = 75;
export const OPTIMIZED_IMAGE_HOSTS = [
  "d3azovqf360j9o.cloudfront.net",
  "motogt-images.s3.me-central-1.amazonaws.com",
] as const;

/** Set by vite.config.ts: the optimizer endpoint only exists on Vercel. */
const isOptimizerAvailable = import.meta.env.VITE_IMAGE_OPTIMIZER === "vercel";

function isOptimizable(url: string): boolean {
  if (!isOptimizerAvailable) return false;
  try {
    const { protocol, hostname } = new URL(url);
    return (
      protocol === "https:" &&
      (OPTIMIZED_IMAGE_HOSTS as readonly string[]).includes(hostname)
    );
  } catch {
    return false;
  }
}

/**
 * `src`/`srcSet` for a product photo. Originals are up to 1.6 MB, so on Vercel the
 * browser picks a resized WebP; elsewhere (dev, unknown hosts) it gets the original.
 */
export function productImageSources(url: string | undefined | null): {
  src: string;
  srcSet?: string;
} {
  const original = productImageWithFormatPreference(url);
  if (!isOptimizable(original)) return { src: original };

  const at = (width: number) =>
    `/_vercel/image?url=${encodeURIComponent(original)}&w=${width}&q=${OPTIMIZED_IMAGE_QUALITY}`;
  return {
    src: at(640),
    srcSet: OPTIMIZED_IMAGE_WIDTHS.map((w) => `${at(w)} ${w}w`).join(", "),
  };
}

export const PRODUCT_DETAIL_IMAGE_SIZES =
  "(max-width: 1024px) 100vw, min(1280px, 52vw)";
