import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

const CLOUDFRONT = "https://d3azovqf360j9o.cloudfront.net/products/JETOUR T2/110050/Sec.webp";

async function loadProductImage(optimizer: string) {
  vi.resetModules();
  vi.stubEnv("VITE_IMAGE_OPTIMIZER", optimizer);
  return import("~/lib/product-image");
}

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(path);
    return path.endsWith(".tsx") ? [path] : [];
  });
}

afterEach(() => vi.unstubAllEnvs());

describe("product photos", () => {
  it("are requested resized on Vercel, with the URL safely encoded", async () => {
    const { productImageSources } = await loadProductImage("vercel");
    const { src, srcSet } = productImageSources(CLOUDFRONT);

    const url = new URL(src, "https://motogt.com");
    expect(url.pathname).toBe("/_vercel/image");
    expect(url.searchParams.get("url")).toBe(CLOUDFRONT);
    expect(srcSet).toContain("&w=384&q=75 384w");
  });

  it("use the original file outside Vercel, and for hosts the optimizer rejects", async () => {
    const dev = await loadProductImage("");
    expect(dev.productImageSources(CLOUDFRONT)).toEqual({ src: CLOUDFRONT });

    const vercel = await loadProductImage("vercel");
    for (const url of ["/car-placeholder.png", "https://example.com/a.jpg"]) {
      expect(vercel.productImageSources(url)).toEqual({ src: url });
    }
  });

  it("only ask for sizes, quality and hosts that vercel.json allows", async () => {
    const lib = await loadProductImage("vercel");
    const { images } = JSON.parse(readFileSync("vercel.json", "utf8"));

    expect(images.sizes).toEqual([...lib.OPTIMIZED_IMAGE_WIDTHS]);
    expect(images.qualities).toContain(lib.OPTIMIZED_IMAGE_QUALITY);
    expect(
      images.remotePatterns.map((p: { hostname: string }) => p.hostname)
    ).toEqual([...lib.OPTIMIZED_IMAGE_HOSTS]);
  });
});

describe("prefetching", () => {
  it('never uses prefetch="render", which loads every linked page on each visit', () => {
    const offenders = sourceFiles("app").filter((file) =>
      /prefetch\s*=\s*"render"/.test(readFileSync(file, "utf8"))
    );
    expect(offenders).toEqual([]);
  });
});

describe("home banner", () => {
  it("is preloaded with high priority, ahead of scripts and other photos", async () => {
    const { links } = await import("~/routes/_main._index");
    expect(links()).toContainEqual(
      expect.objectContaining({ rel: "preload", as: "image", fetchPriority: "high" })
    );
  });
});
