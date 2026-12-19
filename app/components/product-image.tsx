import { useState, type ComponentProps } from "react";
import { productImageSources } from "~/lib/product-image";

type ProductImageProps = Omit<ComponentProps<"img">, "src" | "srcSet" | "sizes"> & {
  src: string;
  /** How wide the image is drawn, so the browser can pick the right file. */
  sizes: string;
  /** The original had already failed before React could listen for `onError`. */
  onEarlyFailure?: () => void;
};

/**
 * Product photo at the size it is displayed. If the resized version cannot be
 * loaded (e.g. optimizer quota reached), falls back to the original file, and
 * only then reports `onError`.
 */
export function ProductImage({ src, sizes, alt, onError, onEarlyFailure, ...props }: ProductImageProps) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const sources = productImageSources(src);
  const isOptimized = Boolean(sources.srcSet) && failedSrc !== src;

  // An image that failed before hydration never fires `onError` in React.
  const recoverEarlyFailure = (img: HTMLImageElement | null) => {
    if (!img?.complete || img.naturalWidth > 0 || !img.currentSrc) return;
    if (isOptimized) setFailedSrc(src);
    else onEarlyFailure?.();
  };

  return (
    <img
      {...props}
      ref={recoverEarlyFailure}
      alt={alt}
      sizes={isOptimized ? sizes : undefined}
      srcSet={isOptimized ? sources.srcSet : undefined}
      src={isOptimized ? sources.src : src}
      onError={(event) => {
        if (isOptimized) setFailedSrc(src);
        else onError?.(event);
      }}
    />
  );
}
