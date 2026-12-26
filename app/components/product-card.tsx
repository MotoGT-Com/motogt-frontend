// Product listing card used on product grids and car-specific listings.
// Handles:
// - Linking to the product details page
// - Fit-check status vs all user's garage cars
// - Wishlist (favorites) toggle
// - Add-to-cart interaction
import { SimpleCard } from "./ui/card";
import { ProductImage } from "./product-image";
import { productImageSources } from "~/lib/product-image";
import { CheckIcon, ImageIcon, Loader2, XIcon } from "lucide-react";
import { Button } from "./ui/button";
import { Link, href, useLocation, useRouteLoaderData } from "react-router";
import { cn } from "~/lib/utils";
import {
  isCarCareProductType,
  isVehicleFitmentProductType,
} from "~/lib/constants";
import type { GetApiHomeExteriorProductsResponse, ProductItem, UserCarsResponse, } from "~/lib/client";
import { useCartManager } from "~/lib/cart-manager";
import { useFavoritesManager } from "~/lib/favorites-manager";
import {
  useId,
  useState,
  useEffect,
  useLayoutEffect,
  useMemo,
  useCallback,
  useRef,
} from "react";
import type { Route } from "../routes/+types/_main";
import { HoverCard, HoverCardContent, HoverCardTrigger } from "./ui/hover-card";
import { garageCarsQueryOptions } from "~/lib/queries";
import { useQuery } from "@tanstack/react-query";
import { useGuestGarageCars } from "~/hooks/use-guest-garage-cars";
import { FitmentBadge } from "./fitment-badge";
import { FavoritesButton } from "./favorites-button";
import { GaragePopupTrigger } from "./garage-popup-trigger";
import { useProductQuickView } from "~/context/ProductQuickViewContext";
import { WhatsAppButton } from "./whatsapp-button";
import getLocalizedTranslation from "~/lib/get-locale-translation";
import { buildProductPath } from "~/lib/product-url";
import {
  comingSoonButtonClassName,
  getProductAvailabilityFromProduct,
  productHasVariants,
} from "~/lib/product-availability";
import { useTranslation } from "react-i18next";
import { useCurrency } from "~/hooks/use-currency";
import { useState as useReactState } from "react";

type UserCar = UserCarsResponse["data"]["userCars"][0];
type FavoriteItem = ProductItem | GetApiHomeExteriorProductsResponse["data"][0];

/** Intrinsic size for layout reservation (4:3). Matches aspect-[4/3] box. */
const PRODUCT_CARD_IMAGE_WIDTH = 800;
const PRODUCT_CARD_IMAGE_HEIGHT = 600;

/** How wide the photo is drawn in the two-/three-column product grids. */
const PRODUCT_GRID_IMAGE_SIZES =
  "(max-width: 767px) 45vw, (max-width: 1280px) 32vw, 400px";

/**
 * Product image: fixed aspect-ratio box + shimmer until load to minimize CLS.
 * Shows an empty placeholder when there is no image (or the image fails to load).
 */
function ProductImagePlaceholder({
  className,
  label,
}: {
  className?: string;
  label?: string;
}) {
  return (
    <div
      className={cn(
        "relative w-full aspect-[4/3] overflow-hidden rounded-md bg-muted/40",
        className
      )}
      aria-hidden={!label}
      role={label ? "img" : undefined}
      aria-label={label}
    >
      <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-muted-foreground">
        <ImageIcon className="size-10 opacity-35" strokeWidth={1.25} />
        {label ? (
          <span className="text-[11px] font-medium tracking-wide opacity-50">
            {label}
          </span>
        ) : null}
      </div>
    </div>
  );
}

function BlurUpImage({
  src,
  alt,
  sizes,
  className,
}: {
  src: string;
  alt: string;
  sizes: string;
  className?: string;
}) {
  const [isLoaded, setIsLoaded] = useState(false);
  const [hasError, setHasError] = useState(false);
  const frameRef = useRef<HTMLDivElement>(null);

  const displaySrc = src?.trim() ?? "";

  const frameClass = cn(
    "relative w-full aspect-[4/3] overflow-hidden rounded-md bg-muted/30",
    className
  );

  // Cached / already-decoded images often fire `load` before React attaches onLoad — check `complete`.
  useLayoutEffect(() => {
    if (!displaySrc) return;

    setIsLoaded(false);
    setHasError(false);

    const img = frameRef.current?.querySelector("img");
    if (img?.complete && img.naturalWidth > 0) setIsLoaded(true);
  }, [displaySrc]);

  if (!displaySrc || hasError) {
    return <ProductImagePlaceholder className={className} />;
  }

  return (
    <div ref={frameRef} className={frameClass}>
      {!isLoaded && (
        <div
          className="absolute inset-0 z-[1] skeleton-shimmer rounded-md"
          aria-hidden
        />
      )}
      <ProductImage
        src={displaySrc}
        alt={alt}
        width={PRODUCT_CARD_IMAGE_WIDTH}
        height={PRODUCT_CARD_IMAGE_HEIGHT}
        sizes={sizes}
        loading="lazy"
        decoding="async"
        className={cn(
          "absolute inset-0 h-full w-full object-contain transition-opacity duration-300 ease-out",
          isLoaded ? "opacity-100" : "opacity-0"
        )}
        onLoad={() => setIsLoaded(true)}
        onError={() => {
          setHasError(true);
          setIsLoaded(true);
        }}
        onEarlyFailure={() => {
          setHasError(true);
          setIsLoaded(true);
        }}
      />
    </div>
  );
}

/**
 * ProductCard Component
 *
 * A reusable product card component that displays product information, handles
 * fitment checking against user's garage cars, and provides interactions for
 * wishlist and cart functionality.
 *
 * Features:
 * - Responsive design (mobile and desktop layouts)
 * - Fitment badge showing compatibility with user's garage cars
 * - Image hover effect (shows secondary image on hover when available)
 * - Wishlist toggle functionality
 * - Add to cart functionality
 * - Clickable card that navigates to product details page
 *
 * @param product - Product data (union type to support different API responses)
 * @param className - Optional additional CSS classes
 * @param onFavorite - Optional callback fired when favorite status changes
 *
 * @example
 * ```tsx
 * <ProductCard
 *   product={productData}
 *   className="custom-class"
 * />
 * ```
 */
function ProductCard({
  product,
  className,
  onFavorite,
  carFilter,
  imageOrder = "secondary-first",
  imageSizes = PRODUCT_GRID_IMAGE_SIZES,
}: {
  product: ProductItem | GetApiHomeExteriorProductsResponse["data"][0];
  className?: string;
  onFavorite?: () => void;
  carFilter?: {
    carBrand?: string | null;
    carModel?: string | null;
    carYear?: number | string | null;
    carTrim?: string | null;
    carId?: string | null;
  };
  /**
   * Default card image: secondary-first everywhere except motorcycles
   * (primary-first). Car care products are always primary-first.
   */
  imageOrder?: "primary-first" | "secondary-first";
  /** `sizes` for the photo when the card is not in a product grid. */
  imageSizes?: string;
}) {
  // Global layout loader gives us auth info.
  const loaderData =
    useRouteLoaderData<Route.ComponentProps["loaderData"]>("routes/_main");
  // Mutations for cart and favorites are encapsulated in their own hooks.
  const { addToCartMutation } = useCartManager(loaderData?.isAuthenticated);
  const { toggleFavoritesMutation, favoritesQuery } = useFavoritesManager(
    loaderData?.isAuthenticated
  );
  const id = useId();
  const [isHovered, setIsHovered] = useState(false);
  const { t, i18n } = useTranslation("common");
  const location = useLocation();
  const productName = getLocalizedTranslation(product.translations)?.name;
  const productPath = buildProductPath(product);
  const { openProductQuickView } = useProductQuickView();
  const availability = getProductAvailabilityFromProduct(product);
  const hasVariants = productHasVariants(product);
  const primaryImage = product.mainImage ?? product.secondaryImage ?? "";
  const secondaryImage = product.secondaryImage ?? product.mainImage ?? "";
  // Car care cards lead with the product photo (primary) wherever they appear;
  // their secondary is a brand card (e.g. 3D Detailing) shown on hover.
  const effectiveImageOrder =
    product.productType && isCarCareProductType(product.productType)
      ? "primary-first"
      : imageOrder;
  const [defaultImage, hoverImage] =
    effectiveImageOrder === "primary-first"
      ? [primaryImage, secondaryImage]
      : [secondaryImage, primaryImage];
  const cardImageSrc = isHovered ? hoverImage : defaultImage;

  // Fetch the hover image only once the pointer is on the card, and swap when it
  // is ready. Loading it on mount downloaded two images for every card on the page.
  const isPointerOverRef = useRef(false);
  const handleMouseEnter = () => {
    isPointerOverRef.current = true;
    if (!hoverImage || hoverImage === defaultImage) return;
    const image = new Image();
    image.onload = () => {
      if (isPointerOverRef.current) setIsHovered(true);
    };
    const sources = productImageSources(hoverImage);
    image.sizes = imageSizes;
    if (sources.srcSet) image.srcset = sources.srcSet;
    image.src = sources.src;
  };
  const handleMouseLeave = () => {
    isPointerOverRef.current = false;
    setIsHovered(false);
  };
  
  // Currency hook for price conversion
  const { selectedCurrency, convertPrice } = useCurrency();
  const [convertedPrice, setConvertedPrice] = useReactState<number | null>(null);
  const [isLoadingPrice, setIsLoadingPrice] = useReactState(false);
  
  // Convert price when currency changes
  useEffect(() => {
    const productCurrency = (product as any).currency || "JOD";
    
    if (selectedCurrency === productCurrency) {
      setConvertedPrice(product.price);
      return;
    }
    
    setIsLoadingPrice(true);
    convertPrice(product.price, productCurrency)
      .then(result => {
        setConvertedPrice(result.convertedAmount);
      })
      .catch(() => {
        setConvertedPrice(product.price); // Fallback to original
      })
      .finally(() => {
        setIsLoadingPrice(false);
      });
  }, [product.price, selectedCurrency, convertPrice]);
  
  // Fetch all cars from the user's garage
  const garageCarsQuery = useQuery({
    ...garageCarsQueryOptions,
    enabled: loaderData?.isAuthenticated,
  });

  const guestCars = useGuestGarageCars(!loaderData?.isAuthenticated);

  const userCars: UserCar[] = loaderData?.isAuthenticated
    ? (garageCarsQuery.data?.userCars ?? [])
    : (guestCars as unknown as UserCar[]);

  // Check which cars from the garage are compatible with this product
  const compatibleCars = userCars.filter((userCar: UserCar) => {
    return product.carCompatibility?.some((car) => {
      const matchesCar =
        `${car.carBrand} ${car.carModel}` ===
        `${userCar.carDetails.brand} ${userCar.carDetails.model}`;

      // Check year range compatibility if year is available
      if (matchesCar && userCar.carDetails.yearFrom) {
        const yearFrom = car.carYearFrom ?? 0;
        const yearTo = car.carYearTo;
        const userYear = userCar.carDetails.yearFrom;
        return (
          yearFrom <= userYear &&
          (yearTo === null || yearTo >= userYear)
        );
      }

      return matchesCar; // Fallback if no year specified
    });
  });

  const hasCompatibleCars = compatibleCars.length > 0;
  const totalGarageCars = userCars.length;

  const searchParamsSource = useMemo(() => {
    if (location.search) {
      return new URLSearchParams(location.search);
    }
    if (typeof window !== "undefined") {
      return new URLSearchParams(window.location.search);
    }
    return new URLSearchParams();
  }, [location.search]);
  const filterCarBrand =
    carFilter?.carBrand ??
    searchParamsSource.get("carBrand") ??
    searchParamsSource.get("carMake");
  const filterCarModel =
    carFilter?.carModel ?? searchParamsSource.get("carModel");
  const filterCarYear =
    carFilter?.carYear ?? searchParamsSource.get("carYear");
  const filterCarId = carFilter?.carId ?? searchParamsSource.get("carId");
  const hasCarFilter = Boolean(
    filterCarBrand || filterCarModel || filterCarYear || filterCarId
  );
  // Display label - prefer active filter, otherwise show compatible garage car,
  // otherwise fall back to first compatibility entry if available.
  const compatibleCarLabels = compatibleCars.map(
    (userCar) => `${userCar.carDetails.brand} - ${userCar.carDetails.model}`
  );
  const compatibilityLabel = product?.carCompatibility?.length
    ? `${product.carCompatibility[0].carBrand} - ${product.carCompatibility[0].carModel}`
    : "";
  const displayLabel =
    compatibleCarLabels.length > 0
      ? `${compatibleCarLabels[0]}${
          compatibleCarLabels.length > 1
            ? ` +${compatibleCarLabels.length - 1}`
            : ""
        }`
      : compatibilityLabel;

  const isCarPartProduct = useMemo(() => {
    const code = product?.productType?.code?.toLowerCase();
    const slug = product?.productType?.slug?.toLowerCase();
    if (code || slug) {
      return isVehicleFitmentProductType({ code, slug });
    }
    if (hasCarFilter) {
      return true;
    }
    return Boolean(product?.carCompatibility?.length);
  }, [
    product?.productType?.code,
    product?.productType?.slug,
    product?.carCompatibility,
    hasCarFilter,
  ]);

  const isFilteredCarCompatible = useMemo(() => {
    if (!hasCarFilter || !product?.carCompatibility?.length) return false;
    return product.carCompatibility.some((car) => {
      const brandMatch = filterCarBrand
        ? car.carBrand?.toLowerCase() === filterCarBrand.toLowerCase()
        : true;
      const modelMatch = filterCarModel
        ? car.carModel?.toLowerCase() === filterCarModel.toLowerCase()
        : true;
      const yearFilter = filterCarYear ? Number(filterCarYear) : null;
      const yearMatch = yearFilter
        ? (car.carYearFrom ?? 0) <= yearFilter &&
          (car.carYearTo === null || car.carYearTo >= yearFilter)
        : true;
      return brandMatch && modelMatch && yearMatch;
    });
  }, [
    hasCarFilter,
    product?.carCompatibility,
    filterCarBrand,
    filterCarModel,
    filterCarYear,
  ]);

  // Memoize base favorite check to avoid recalculating on every render
  const baseIsFavorite = useMemo(() => {
    if (loaderData?.isAuthenticated) {
      return (
        favoritesQuery.data?.items.some(
          (item: FavoriteItem) => item.id === product.id
        ) ??
        product.in_favs ??
        false
      );
    }
    return (
      favoritesQuery.data?.items.some(
        (item: FavoriteItem) => item.id === product.id
      ) ?? false
    );
  }, [
    favoritesQuery.data?.items,
    product.id,
    product.in_favs,
    loaderData?.isAuthenticated,
  ]);

  // Local state for optimistic updates
  const [optimisticFavorite, setOptimisticFavorite] = useState<boolean | null>(
    null
  );

  // Use optimistic state if available, otherwise use base state
  const isFavorite =
    optimisticFavorite !== null ? optimisticFavorite : baseIsFavorite;

  // Reset optimistic state when query data updates (after mutation completes)
  useEffect(() => {
    if (
      optimisticFavorite !== null &&
      !toggleFavoritesMutation.isPending &&
      favoritesQuery.data
    ) {
      setOptimisticFavorite(null);
    }
  }, [favoritesQuery.data, toggleFavoritesMutation.isPending]);

  // Click handler - optimized for instant visual feedback
  const handleFavoriteClick = useCallback(() => {
    const newFavoriteState = !isFavorite;

    // Update optimistic state immediately (no flushSync needed - React batches are fast enough)
    setOptimisticFavorite(newFavoriteState);

    // Fire mutation in background
    toggleFavoritesMutation.mutate(
      {
        ...product,
        isFavorite: isFavorite ?? false,
      },
      {
        onError: () => {
          // Revert on error
          setOptimisticFavorite(null);
        },
        onSuccess: () => {
          onFavorite?.();
        },
      }
    );
  }, [isFavorite, product, toggleFavoritesMutation, onFavorite]);

  /**
   * Persist enough information so that when the user returns from the
   * product details page we can restore scroll position and the card
   * they last interacted with.
   */
  const handleStorageSession = () => {
    try {
      sessionStorage.setItem("shop:lastCardId", String(product.id));
      sessionStorage.setItem("shop:lastScrollY", String(window.scrollY));
    } catch {}
  };

  /**
   * Fitment Badge Component
   *
   * Renders a badge indicating product fitment status for the user's garage cars.
   * Shows different states:
   * - "Add Your Car" - when user is not authenticated or has no cars in garage
   * - "Fits Your Car" - when product is compatible with at least one garage car
   * - "Doesn't Fit Your Car" - when product is not compatible with any garage car
   *
   * On desktop, clicking the badge opens a hover card showing detailed fitment
   * information for all cars in the user's garage.
   *
   * @returns JSX element or null if product is not a car part
   */
  const fitmentBadge = () => {
    if (!isCarPartProduct && !hasCarFilter) return null;

    if (!loaderData) {
      return (
        <div className="z-20 relative">
          <FitmentBadge variant="add-car" />
        </div>
      );
    }

    return totalGarageCars === 0 ? (
      <HoverCard openDelay={300}>
        <HoverCardTrigger asChild>
          <div className="z-20 relative cursor-pointer">
            <FitmentBadge variant="add-car" />
          </div>
        </HoverCardTrigger>
        <HoverCardContent className="w-[280px] z-[60] p-0" side="top">
          <div
            className="bg-[#F2F2F2] rounded-[2px] border border-[#E6E6E6] overflow-hidden"
            style={{ boxShadow: "0 4px 10px 0 rgba(0, 0, 0, 0.10)" }}
          >
            <div className="px-4 pt-4 pb-3">
              <h4 className="text-sm font-semibold text-black leading-[1.5] mb-2">
                {t("fitmnetLabel.title")}
              </h4>
              <p className="text-xs font-medium text-[rgba(0,0,0,0.7)] leading-[1.5]">
                {t("fitmnetLabel.desceription")}
              </p>
            </div>
            <div className="px-4 pb-4">
              <GaragePopupTrigger className="text-xs font-medium text-[#908B9B] hover:text-[#000000] transition-colors underline">
                {t("fitmnetLabel.linkText")}
              </GaragePopupTrigger>
            </div>
          </div>
        </HoverCardContent>
      </HoverCard>
    ) : (
      <HoverCard openDelay={200}>
        <HoverCardTrigger asChild>
          <div className="z-20 relative cursor-pointer">
            <FitmentBadge
              variant={hasCompatibleCars ? "fit" : "no-fit"}
              clickable={false}
            />
          </div>
        </HoverCardTrigger>
        <HoverCardContent className="w-[320px] z-[60] p-0" side="top">
          <div
            className="bg-[#F2F2F2] rounded-[2px] border border-[#E6E6E6] overflow-hidden"
            style={{ boxShadow: "0 4px 10px 0 rgba(0, 0, 0, 0.10)" }}
          >
            {/* Header */}
            <div className="px-4 pt-4 pb-3 border-b border-[#E6E6E6]">
              <h4 className="text-sm font-semibold text-black leading-[1.5]">
                Fitment for Your Garage:
              </h4>
            </div>

            {/* Car List */}
            <div className="divide-y divide-[#E6E6E6]">
              {userCars.map((userCar: UserCar, index: number) => {
                const isCompatibleCar = compatibleCars.some(
                  (c: UserCar) => c.id === userCar.id
                );
                return (
                  <div
                    key={userCar.id}
                    className="px-4 py-3 hover:bg-[#E6E6E6] transition-colors"
                  >
                    <div className="flex items-start justify-between gap-4">
                      {/* Car Info */}
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-medium text-black uppercase tracking-wide leading-[1.4] mb-0.5">
                          {userCar.carDetails.brand} {userCar.carDetails.model}
                        </p>
                      </div>

                      {/* Fitment Status */}
                      <div className="flex-shrink-0">
                        {isCompatibleCar ? (
                          <div className="flex items-center gap-1.5">
                            <CheckIcon className="size-4 text-[#1d9200] flex-shrink-0" />
                            <span className="text-xs font-medium text-[#1d9200] whitespace-nowrap">
                              Fits
                            </span>
                          </div>
                        ) : (
                          <div className="flex items-center gap-1.5">
                            <XIcon className="size-4 text-[#cf172f] flex-shrink-0" />
                            <span className="text-xs font-medium text-[#cf172f] whitespace-nowrap">
                              Doesn't Fit
                            </span>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </HoverCardContent>
      </HoverCard>
    );
  };

  const fitmentBadgeEl = fitmentBadge();

  return (
    <SimpleCard
      id={`product-card-${product.id}`}
      data-card-id={product.id}
      className={cn(
        "p-3 rounded-lg flex flex-col relative isolate min-w-0 h-full min-h-0",
        className
      )}
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
    >
      {/* Clickable overlay that turns the whole card into a link, while
          allowing inner buttons (wishlist / add-to-cart) to stay interactive. */}
      {product.id ? (
        <button
          type="button"
          className="absolute right-0 bottom-0 z-10 h-full w-full cursor-pointer border-0 bg-transparent p-0 text-left"
          onClick={() => {
            handleStorageSession();
            openProductQuickView(String(product.id));
          }}
        >
          <span className="sr-only">{productName || "Product"}</span>
        </button>
      ) : null}

      {/* Header row: compatible car label + fit-check CTA / status */}
      {displayLabel || fitmentBadgeEl ? (
        <div
          className={cn(
            "mb-2 flex shrink-0 items-center justify-start md:mb-4 md:justify-between",
            !fitmentBadgeEl && "hidden md:flex"
          )}
        >
          {displayLabel ? (
            <p className="hidden md:block text-sm capitalize font-semibold text-muted-foreground">
              {displayLabel.toLocaleLowerCase()}
            </p>
          ) : null}
          {fitmentBadgeEl}
        </div>
      ) : null}

      {/* Fixed aspect image — reserves space immediately; shimmer until loaded */}
      <div className="shrink-0 w-full mb-2 md:mb-3">
        <BlurUpImage
          key={isHovered ? "hover" : "default"}
          src={cardImageSrc}
          alt={productName || "Product Image"}
          sizes={imageSizes}
        />
      </div>

      {displayLabel ? (
        <div className="mb-2 shrink-0 md:hidden">
          <p className="text-[10px] capitalize font-semibold text-[rgba(0,0,0,0.5)] leading-[20px]">
            {displayLabel.toLocaleLowerCase()}
          </p>
        </div>
      ) : null}

      {/* Title + commerce: flex-1 keeps bottom actions aligned in grid rows */}
      <div className="flex min-h-0 flex-1 flex-col justify-between gap-2">
        <h3
          className="min-h-[3.75rem] break-words font-semibold capitalize text-sm md:text-lg leading-snug line-clamp-3 md:line-clamp-2 md:min-h-[3.25rem]"
          aria-hidden="true"
        >
          {(productName || "Product").toLocaleLowerCase()}
        </h3>

        {/* Price + wishlist + add-to-cart actions */}
        <div className="shrink-0 space-y-2.5 md:space-y-4">
        <div className="flex items-center justify-between gap-1">
          <span className="font-bold text-sm tabular-nums">
            {isLoadingPrice ? (
              <span className="inline-block w-16 h-4 bg-gray-200 animate-pulse rounded"></span>
            ) : (
              `${selectedCurrency} ${(convertedPrice ?? product.price).toFixed(2)}`
            )}
          </span>
          <FavoritesButton
            isFavorite={isFavorite ?? false}
            isLoading={toggleFavoritesMutation.isPending}
            onClick={handleFavoriteClick}
            className="z-20 relative shrink-0"
          />
        </div>
        <div className="flex flex-col items-center gap-1.5 md:gap-2">
          {availability === "in_stock" ? (
            <Button
              className="w-full z-20 relative font-koulen"
              onClick={() => {
                if (hasVariants) {
                  openProductQuickView(String(product.id));
                  return;
                }
                addToCartMutation.mutate({
                  productId: product.id,
                  itemCode: product.itemCode,
                  productTranslations: product.translations.map(t => ({ name: t.name, slug: t.slug, languageCode: t.languageCode })),
                  productImage: product.mainImage || "",
                  unitPrice: product.price,
                  quantity: 1,
                });
              }}
              disabled={addToCartMutation.isPending}
            >
              {addToCartMutation.isPending ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin mr-2" />
                  Adding...
                </>
              ) : hasVariants ? (
                t("status.selectOptions")
              ) : (
                t("buttons.addToCart")
              )}
            </Button>
          ) : availability === "coming_soon" ? (
            <Button
              className={cn(
                "w-full z-20 relative font-koulen",
                comingSoonButtonClassName
              )}
              disabled
            >
              {t("status.comingSoon")}
            </Button>
          ) : (
            <Button
              className="w-full z-20 relative font-koulen"
              disabled
              variant="secondary"
            >
              {t("status.outOfStock")}
            </Button>
          )}
          <WhatsAppButton
            className="w-full z-20 relative text-[11px] whitespace-normal leading-tight h-auto py-2 gap-1 md:text-sm md:whitespace-nowrap md:h-9 md:gap-2"
            items={[
              {
                productName: productName || "Product",
                itemCode: product.itemCode || "-",
                price: (convertedPrice ?? product.price).toFixed(2),
                productUrl: productPath,
              },
            ]}
            currency={selectedCurrency}
            lang={i18n.language}
            gtmTracking={{
              mode: "pdp",
              productName: productName || "Product",
              productSku: product.itemCode || "-",
              productPrice: Number(
                ((convertedPrice ?? product.price) ?? 0).toFixed(2)
              ),
              productMake: hasCarFilter
                ? (filterCarBrand ?? "")
                : (product.carCompatibility?.[0]?.carBrand ?? ""),
              productModel: hasCarFilter
                ? (filterCarModel ?? "")
                : (product.carCompatibility?.[0]?.carModel ?? ""),
            }}
          />
        </div>
      </div>
      </div>
    </SimpleCard>
  );
}

/**
 * Skeleton version of `ProductCard` used while product data is loading.
 * Mirrors the main card layout to avoid layout shift.
 */
function ProductCardSkeleton() {
  return (
    <SimpleCard
      className={cn(
        "flex h-full min-h-0 min-w-0 flex-shrink-0 flex-col rounded-lg p-3"
      )}
    >
      <div className="mb-2 flex h-6 shrink-0 items-center justify-between md:mb-4">
        <span className="skeleton-shimmer h-4 w-24 rounded-md" aria-hidden />
        <span className="skeleton-shimmer h-8 w-16 rounded-md" aria-hidden />
      </div>

      <div className="relative mb-2 aspect-[4/3] w-full shrink-0 overflow-hidden rounded-md md:mb-3">
        <div className="absolute inset-0 skeleton-shimmer rounded-md" aria-hidden />
      </div>

      <div className="flex min-h-0 flex-1 flex-col justify-between gap-2">
        <div className="min-h-[3.75rem] space-y-2 md:min-h-[3.25rem]">
          <div className="skeleton-shimmer h-4 w-full rounded-md" aria-hidden />
          <div className="skeleton-shimmer h-4 w-[85%] rounded-md" aria-hidden />
          <div className="skeleton-shimmer h-4 w-[70%] rounded-md md:hidden" aria-hidden />
        </div>

        <div className="shrink-0 space-y-2.5 md:space-y-4">
          <div className="flex items-center justify-between">
            <span className="skeleton-shimmer h-4 w-20 rounded-md" aria-hidden />
            <span className="skeleton-shimmer size-8 rounded-md" aria-hidden />
          </div>
          <div className="flex flex-col gap-1.5 md:gap-2">
            <div className="skeleton-shimmer h-9 w-full rounded-md" aria-hidden />
            <div className="skeleton-shimmer h-9 w-full rounded-md" aria-hidden />
          </div>
        </div>
      </div>
    </SimpleCard>
  );
}

export { ProductCard, ProductCardSkeleton };
