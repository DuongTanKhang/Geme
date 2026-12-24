"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import type { StoreCategory, StoreProduct, StorePromotion } from "../lib/store-api";
import { formatStorePrice } from "../lib/store-format";
import { formatStorePromotionPeriod, getStoreProductPrice } from "../lib/store-promotion";
import { trackMarketingCartAdd } from "../lib/marketing-tracking";
import { measureChatgptEvent } from "../lib/chatgpt-measurement";
import { trackGa4Event } from "../lib/ga4";
import { useWishlist } from "./wishlist-provider";
import { ProductPhoto } from "./product-photo";
import { ProductMediaLightbox, type GalleryMedia } from "./product-media-lightbox";
import { useGallerySwipe } from "./use-gallery-swipe";
import { formatJewelryDimension, formatPhysicalDimensions, formatProductDetailMetadata } from "../lib/product-detail-metadata";

type DetailTab = "description" | "reviews";
type DetailPolicyLinkKey = "care" | "warranty" | "delivery" | "returns";

const detailPolicyLinks = [
  { key: "care", label: "Bảo quản trang sức", href: "/blog/cam-nang-da-quy" },
  { key: "warranty", label: "Chính sách bảo hành", href: "/chinh-sach/bao-hanh" },
  { key: "delivery", label: "Giao hàng và thanh toán", href: "/chinh-sach/mua-hang" },
  { key: "returns", label: "Đổi trả và hoàn tiền", href: "/chinh-sach/doi-tra" },
] as const;

const variantKey = (variant: NonNullable<StoreProduct["variants"]>[number]) => `${variant.shape ?? ""}::${variant.quality}::${variant.beadSize ?? ""}::${variant.carat ?? ""}::${variant.gemstoneQuality ?? ""}`;
const bangleShapeName = (shape?: string | null) => ({ ROUND: "Tròn", OVAL: "Oval", SQUARE: "Vuông" } as Record<string, string>)[String(shape || "").toUpperCase()] || "";

function HeartIcon({ filled = false }: { filled?: boolean }) {
  return <svg viewBox="0 0 24 24" fill={filled ? "currentColor" : "none"} aria-hidden="true"><path d="M20.8 8.8c0 5-8.8 10.3-8.8 10.3S3.2 13.8 3.2 8.8A4.5 4.5 0 0 1 12 6.5a4.5 4.5 0 0 1 8.8 2.3Z" /></svg>;
}

function PolicyIcon({ kind }: { kind: DetailPolicyLinkKey }) {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
    {kind === "care" && <>
      <path d="m12 3 7 4v8l-7 6-7-6V7l7-4Z" />
      <path d="m5 7 7 4 7-4M12 11v10M8.5 5l7 4" />
    </>}
    {kind === "warranty" && <>
      <path d="M12 3 19 6v5c0 4.6-3 8.1-7 10-4-1.9-7-5.4-7-10V6l7-3Z" />
      <path d="m9 12 2 2 4-4" />
    </>}
    {kind === "delivery" && <>
      <path d="M3 6h11v11H3zM14 10h4l3 3v4h-7z" />
      <circle cx="7" cy="18" r="1.6" />
      <circle cx="18" cy="18" r="1.6" />
    </>}
    {kind === "returns" && <>
      <path d="M8 7H4V3" />
      <path d="M4 7a8 8 0 1 1-1 8" />
      <path d="M12 8v4l3 2" />
    </>}
  </svg>;
}

function RelatedProductCard({ product }: { product: StoreProduct }) {
  const image = product.images[0];
  return <article>
    <Link className="detail-related-photo" href={`/san-pham/${encodeURIComponent(product.slug)}`} prefetch aria-label={`Xem ${product.name}`}>
      <ProductPhoto url={image?.url} alt={image?.alt || product.name} sizes="(max-width: 640px) 42vw, 200px" />
      {product.isNew && <span className="detail-related-new">Mới</span>}
    </Link>
    <Link className="detail-related-name" href={`/san-pham/${encodeURIComponent(product.slug)}`} prefetch>{product.name}</Link>
    <strong>{product.kind === "GEMSTONE" && product.isPremiumGemstone ? "Liên hệ" : product.price ? formatStorePrice(product.price) : "Liên hệ"}</strong>
    {product.materialOption?.name && <small>{product.materialOption.name}</small>}
  </article>;
}

export function StoreProductDetail({
  product,
  categoryTrail = [],
  relatedProducts = [],
  promotions = [],
}: {
  product: StoreProduct;
  categoryTrail?: StoreCategory[];
  relatedProducts?: StoreProduct[];
  promotions?: StorePromotion[];
}) {
  const viewedForChatgpt = useRef("");
  useEffect(() => {
    const track = () => {
      if (viewedForChatgpt.current === product.id) return;
      if (measureChatgptEvent("contents_viewed", [{ id: product.sku || product.id, name: product.name, content_type: "product" }])) viewedForChatgpt.current = product.id;
    };
    track();
    window.addEventListener("geme:chatgpt-pixel-ready", track);
    window.addEventListener("geme:chatgpt-consent", track);
    return () => { window.removeEventListener("geme:chatgpt-pixel-ready", track); window.removeEventListener("geme:chatgpt-consent", track); };
  }, [product.id, product.sku, product.name]);
  const images = product.images;
  const productVariants = useMemo(
    () => product.variants.slice().sort((a, b) => a.sortOrder - b.sortOrder),
    [product.variants],
  );
  const availableVariants = useMemo(
    () => productVariants.filter((variant) => variant.stock > 0),
    [productVariants],
  );
  const availableSphereItems = useMemo(
    () => (product.sphereItems || []).filter((item) => item.status === "AVAILABLE" && item.price > 0 && item.imageUrls.length > 0),
    [product.sphereItems],
  );
  const [activeImage, setActiveImage] = useState(0);
  const [lightboxSource, setLightboxSource] = useState("");
  const [failedImages, setFailedImages] = useState<Set<string>>(() => new Set());
  const detailGalleryRef = useRef<HTMLDivElement>(null);
  const detailMainImageRef = useRef<HTMLDivElement>(null);
  const technicalVideoRef = useRef<HTMLVideoElement>(null);
  const [detailImageRatio, setDetailImageRatio] = useState(1.067);
  const [activeTab, setActiveTab] = useState<DetailTab>("description");
  const [selectedVariantKey, setSelectedVariantKey] = useState(() => {
    const first = availableVariants[0];
    return first ? variantKey(first) : "";
  });
  const [selectedSphereItemId, setSelectedSphereItemId] = useState(() => availableSphereItems[0]?.id || "");
  const [quantity, setQuantity] = useState(1);
  const { favoriteIds, toggleFavorite } = useWishlist();
  const isSaved = favoriteIds.has(product.id);
  const [wishlistNotice, setWishlistNotice] = useState("");
  const [wishlistPending, setWishlistPending] = useState(false);
  const [cartNotice, setCartNotice] = useState("");

  const handleFavorite = async () => {
    if (wishlistPending) return;
    setWishlistNotice("");
    setWishlistPending(true);
    try {
      await toggleFavorite(product);
      setWishlistNotice(isSaved ? "Đã bỏ khỏi danh sách yêu thích." : "Đã thêm vào danh sách yêu thích.");
    }
    catch (error) { setWishlistNotice(error instanceof Error ? error.message : "Không cập nhật được danh sách yêu thích."); }
    finally { setWishlistPending(false); }
  };

  const selectedVariant = availableVariants.find(
    (variant) => variantKey(variant) === selectedVariantKey,
  ) ?? availableVariants[0];
  const selectedSphereItem = availableSphereItems.find((item) => item.id === selectedSphereItemId) ?? availableSphereItems[0];
  const normalizedCategoryPath = [...categoryTrail.map((category) => category.name), product.category?.name || ""].join(" ").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[đĐ]/g, "d").toLocaleLowerCase("vi");
  const normalizedProductName = product.name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[đĐ]/g, "d").toLocaleLowerCase("vi");
  const bangleProduct = normalizedCategoryPath.includes("vong kieng") || normalizedProductName.includes("kieng");
  const bangleVariants = bangleProduct && productVariants.some((variant) => Boolean(variant.shape));
  const bangleShapes = [...new Set(availableVariants.map((variant) => variant.shape).filter((shape): shape is string => Boolean(shape)))];
  const selectedShape = selectedVariant?.shape || bangleShapes[0] || "";
  const gemstonePricingMode = product.category?.pricingMode || "GEMSTONE_SIZE";
  const gemstoneCaratPricing = product.kind === "GEMSTONE" && ["GEMSTONE_CARAT", "GEMSTONE_CARAT_AND_QUALITY"].includes(gemstonePricingMode);
  const gemstoneCaratQualityPricing = product.kind === "GEMSTONE" && gemstonePricingMode === "GEMSTONE_CARAT_AND_QUALITY";
  const variantsForShape = bangleVariants ? availableVariants.filter((variant) => variant.shape === selectedShape) : availableVariants;
  const qualities = [...new Set(variantsForShape.map((variant) => variant.quality))];
  const selectedQuality = selectedVariant?.quality ?? qualities[0];
  const gemstoneQualities = [...new Set(availableVariants.map((variant) => variant.gemstoneQuality).filter((quality): quality is string => Boolean(quality)))];
  const selectedGemstoneQuality = selectedVariant?.gemstoneQuality || gemstoneQualities[0];
  const sizesForQuality = variantsForShape.filter((variant) => variant.quality === selectedQuality && variant.beadSize);
  const caratsForSelection = availableVariants.filter((variant) => variant.quality === selectedQuality && (!gemstoneCaratQualityPricing || variant.gemstoneQuality === selectedGemstoneQuality) && variant.carat != null);
  const priceProduct = selectedSphereItem ? { ...product, price: selectedSphereItem.price, originalPrice: null } : product;
  const priceDetails = getStoreProductPrice(priceProduct, promotions, selectedVariant);
  const { salePrice: price, originalPrice, promotion: activePromotion } = priceDetails;
  const promotionPeriod = activePromotion ? formatStorePromotionPeriod(activePromotion) : "";
  const stock = product.hasWeightItems ? (selectedSphereItem ? 1 : 0) : selectedVariant ? selectedVariant.stock : product.stockKg && product.stockKg > 0 ? product.stockKg : product.stock;
  const material = product.materialOption?.name || product.gemstoneType?.name;
  const variantImages = (selectedVariant?.imageUrls || []).map((url, index) => ({ url, alt: [product.name, bangleShapeName(selectedVariant?.shape), selectedVariant?.quality, selectedVariant?.beadSize].filter(Boolean).join(" · "), sortOrder: index, isPrimary: index === 0 }));
  const sphereImages = (selectedSphereItem?.imageUrls || []).map((url, index) => ({ url, alt: `${product.name} · ${new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 3 }).format(selectedSphereItem?.weightKg || 0)} kg`, sortOrder: index, isPrimary: index === 0 }));
  const fallbackImages = bangleProduct ? images.slice(0, 1) : images;
  const displayImages = (product.hasWeightItems ? sphereImages : variantImages.length ? variantImages : fallbackImages).slice(0, bangleProduct ? 1 : 10);
  const galleryMedia: GalleryMedia[] = [
    ...displayImages.map((image) => ({ kind: "image" as const, image })),
    ...(selectedVariant?.videoUrl ? [{ kind: "variant-video" as const, url: selectedVariant.videoUrl }] : []),
  ];
  const activeImageIndex = Math.min(activeImage, Math.max(galleryMedia.length - 1, 0));
  const activeMedia = galleryMedia[activeImageIndex];
  const gallerySource = JSON.stringify([product.id, selectedVariantKey, selectedSphereItemId]);
  const navigateGallery = (direction: -1 | 1) => {
    const count = galleryMedia.length;
    if (count > 1) setActiveImage(previous => (Math.min(previous, count - 1) + direction + count) % count);
  };
  const swipe = useGallerySwipe(navigateGallery, galleryMedia.length > 1, () => setLightboxSource(gallerySource));
  useEffect(() => {
    const gallery = detailGalleryRef.current;
    const frame = detailMainImageRef.current;
    if (!gallery || !frame) return;

    const fitImageFrame = () => {
      const thumbnails = gallery.querySelector<HTMLElement>(".detail-thumbnails");
      const gap = Number.parseFloat(window.getComputedStyle(gallery).columnGap) || 0;
      const mobile = window.matchMedia("(max-width: 650px)").matches;
      const sideThumbnailWidth = thumbnails && !mobile ? thumbnails.getBoundingClientRect().width + gap : 0;
      const availableWidth = Math.max(0, gallery.clientWidth - sideThumbnailWidth);
      const maxHeight = Math.max(200, Math.min(mobile ? 680 : 740, window.innerHeight - (mobile ? 190 : 180)));
      const width = Math.min(availableWidth, maxHeight * detailImageRatio);
      frame.style.width = `${width}px`;
      frame.style.height = `${width / detailImageRatio}px`;
    };

    fitImageFrame();
    window.addEventListener("resize", fitImageFrame);
    const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(fitImageFrame) : null;
    observer?.observe(gallery);
    return () => {
      window.removeEventListener("resize", fitImageFrame);
      observer?.disconnect();
    };
  }, [detailImageRatio, activeImageIndex]);
  const reviewCount = product.reviews?.length ?? 0;
  const averageRating = reviewCount
    ? (product.reviews!.reduce((total, review) => total + review.rating, 0) / reviewCount).toFixed(1)
    : null;
  const detailDescriptionText = product.fullDescription?.trim() || "";
  const technicalImage = product.technicalImageUrl?.trim() || "";
  const technicalVideo = product.technicalVideoUrl?.trim() || "";
  const displayTechnicalImage = technicalImage && !failedImages.has(technicalImage) ? technicalImage : "";
  const displayTechnicalVideo = technicalVideo && !failedImages.has(technicalVideo) ? technicalVideo : "";
  const hasDescription = Boolean(detailDescriptionText);
  const hasTechnicalMedia = Boolean(displayTechnicalVideo || displayTechnicalImage);
  const detailLayout = hasDescription
    ? hasTechnicalMedia ? "full" : "copy-specs"
    : hasTechnicalMedia ? "media-specs" : "specs-only";
  useEffect(() => {
    if (displayTechnicalVideo && technicalVideoRef.current?.error) {
      setFailedImages(previous => new Set(previous).add(displayTechnicalVideo));
    }
  }, [displayTechnicalVideo, activeTab]);
  const beadSizes = [...new Set(productVariants.map((variant) => variant.beadSize).filter((size): size is string => Boolean(size)))];
  const qualityNames = [...new Set(productVariants.map((variant) => variant.quality))];
  const sizeOnlyVariants = normalizedCategoryPath.includes("vong tay") || normalizedCategoryPath.includes("lac tay")
    ? productVariants.length > 0 && productVariants.every((variant) => variant.quality === "Kích thước")
    : false;
  const minVariantPrice = productVariants.length ? Math.min(...productVariants.map((variant) => Math.round(variant.price * (gemstoneCaratPricing ? Number(variant.carat || 0) : 1)))) : 0;
  const maxVariantPrice = productVariants.length ? Math.max(...productVariants.map((variant) => Math.round(variant.price * (gemstoneCaratPricing ? Number(variant.carat || 0) : 1)))) : 0;
  const physicalDimensions = formatPhysicalDimensions(product.lengthCm, product.widthCm, product.heightCm);
  const formattedWeight = typeof product.weightGrams === "number" && Number.isFinite(product.weightGrams) && product.weightGrams > 0
    ? new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 2 }).format(product.weightGrams)
    : null;

  const setQuality = (quality: string) => {
    const next = availableVariants.find((variant) => (!bangleVariants || variant.shape === selectedShape) && variant.quality === quality);
    if (next) {
      setSelectedVariantKey(variantKey(next));
      setQuantity(1);
      setActiveImage(0);
    }
  };
  const setSize = (beadSize: string) => {
    const next = availableVariants.find((variant) => (!bangleVariants || variant.shape === selectedShape) && variant.quality === selectedQuality && variant.beadSize === beadSize);
    if (next) {
      setSelectedVariantKey(variantKey(next));
      setQuantity(1);
      setActiveImage(0);
    }
  };
  const setBangleShape = (shape: string) => {
    const next = availableVariants.find((variant) => variant.shape === shape);
    if (next) { setSelectedVariantKey(variantKey(next)); setQuantity(1); setActiveImage(0); }
  };
  const setGemstoneQuality = (quality: string) => {
    const next = availableVariants.find((variant) => variant.quality === selectedQuality && variant.gemstoneQuality === quality && (!gemstoneCaratPricing || variant.carat === selectedVariant?.carat))
      ?? availableVariants.find((variant) => variant.quality === selectedQuality && variant.gemstoneQuality === quality);
    if (next) { setSelectedVariantKey(variantKey(next)); setQuantity(1); setActiveImage(0); }
  };
  const setCarat = (carat: number) => {
    const next = caratsForSelection.find((variant) => Number(variant.carat) === carat);
    if (next) { setSelectedVariantKey(variantKey(next)); setQuantity(1); setActiveImage(0); }
  };
  const setSphereItem = (sphereItemId: string) => {
    const next = availableSphereItems.find((item) => item.id === sphereItemId);
    if (next) { setSelectedSphereItemId(next.id); setQuantity(1); setActiveImage(0); }
  };

  const categoryName = categoryTrail[categoryTrail.length - 1]?.name || product.category?.name;
  const jewelryDimension = product.kind === "JEWELRY" ? formatJewelryDimension(product.widthCm, product.lengthCm) : null;
  const detailMeta = formatProductDetailMetadata({ kind: product.kind, metalMaterial: product.metalMaterial, stoneName: material, stoneShape: product.stoneShape, jewelryDimension: jewelryDimension?.value });
  const detailSpecs: Array<[string, string]> = [["Mã sản phẩm", selectedVariant?.sku || product.sku]];
  if (product.kind === "JEWELRY" && product.metalMaterial) detailSpecs.push(["Chất liệu kim loại", product.metalMaterial]);
  if (material) detailSpecs.push([product.kind === "GEMSTONE" ? "Loại đá" : "Đá chủ", material]);
  if (product.kind === "JEWELRY" && product.stoneShape) detailSpecs.push(["Hình dáng đá", product.stoneShape]);
  if (jewelryDimension) detailSpecs.push([jewelryDimension.label, jewelryDimension.value]);
  else if (product.kind !== "JEWELRY" && physicalDimensions) detailSpecs.push(["Kích thước", physicalDimensions]);
  if (categoryName) detailSpecs.push(["Danh mục", categoryTrail.map((category) => category.name).join(" / ") || categoryName]);
  if (formattedWeight) detailSpecs.push(["Khối lượng", `${formattedWeight} g`]);
  if (bangleProduct && selectedVariant?.shape) detailSpecs.push(["Dáng kiềng", bangleShapeName(selectedVariant.shape)]);
  if (bangleProduct && selectedVariant?.quality) detailSpecs.push(["Chất lượng", selectedVariant.quality]);
  if (bangleProduct && selectedVariant?.beadSize) detailSpecs.push(["Size", selectedVariant.beadSize]);
  if (qualityNames.length > 0 && !sizeOnlyVariants && !bangleVariants) detailSpecs.push([product.kind === "GEMSTONE" ? "Dạng cắt" : "Chất lượng", qualityNames.join(", ")]);
  if (gemstoneQualities.length > 0) detailSpecs.push(["Chất lượng đá", gemstoneQualities.join(", ")]);
  if (beadSizes.length > 0 && !bangleVariants) detailSpecs.push([sizeOnlyVariants ? "Kích thước vòng" : product.kind === "GEMSTONE" ? "Size mặt đá" : "Kích thước hạt", beadSizes.join(" / ")]);
  if (gemstoneCaratPricing) {
    const carats = [...new Set(productVariants.map((variant) => variant.carat).filter((carat): carat is number => carat != null && carat > 0))];
    if (carats.length) detailSpecs.push(["Carat", `${carats.join(" / ")} ct`]);
  }
  if (minVariantPrice > 0) detailSpecs.push(["Khoảng giá phiên bản", minVariantPrice === maxVariantPrice ? formatStorePrice(minVariantPrice) : `${formatStorePrice(minVariantPrice)} – ${formatStorePrice(maxVariantPrice)}`]);

  useEffect(() => {
    if (price <= 0) return;
    const variantLabel = [selectedVariant?.shape, selectedVariant?.quality, selectedVariant?.beadSize, selectedVariant?.carat != null ? `${selectedVariant.carat} ct` : "", selectedVariant?.gemstoneQuality, selectedSphereItem?.weightKg != null ? `${selectedSphereItem.weightKg} kg` : ""].filter(Boolean).join(" · ");
    const track = () => trackGa4Event("view_item", {
      currency: "VND",
      value: price,
      items: [{ item_id: selectedVariant?.sku || product.sku || product.id, item_name: product.name, item_category: categoryName || product.kind, ...(variantLabel ? { item_variant: variantLabel } : {}), price, quantity: 1 }],
    });
    track();
    window.addEventListener("geme:ga4-ready", track);
    return () => window.removeEventListener("geme:ga4-ready", track);
  }, [categoryName, price, product.id, product.kind, product.name, product.sku, selectedSphereItem?.id, selectedSphereItem?.weightKg, selectedVariant?.sku, selectedVariant?.shape, selectedVariant?.quality, selectedVariant?.beadSize, selectedVariant?.carat, selectedVariant?.gemstoneQuality]);

  const makeCartLine = () => ({
      key: `${product.id}:${selectedSphereItem?.id || selectedVariant?.id || selectedVariantKey}`,
      productId: product.id,
      variantId: selectedSphereItem ? null : selectedVariant?.id || null,
      sphereItemId: selectedSphereItem?.id || null,
      quantityKg: selectedSphereItem?.weightKg ?? null,
      weightKg: selectedSphereItem?.weightKg ?? null,
      slug: product.slug,
      name: product.name,
      sku: selectedVariant?.sku || product.sku,
      price,
      shape: selectedVariant?.shape || null,
      quality: sizeOnlyVariants ? null : selectedVariant?.quality || product.sphereQuality || null,
      beadSize: selectedVariant?.beadSize || null,
      carat: selectedVariant?.carat ?? null,
      gemstoneQuality: selectedVariant?.gemstoneQuality || null,
      quantity,
      stock,
    });

  const addToCart = () => {
    if (stock <= 0) return;
    const key = "geme-cart-v1";
    const cartLine = makeCartLine();
    let cart: typeof cartLine[] = [];
    try {
      const saved = JSON.parse(sessionStorage.getItem(key) || "[]");
      if (Array.isArray(saved)) cart = saved;
    } catch { /* Start with an empty in-session cart if stored data is invalid. */ }
    const existing = cart.find((item) => item.key === cartLine.key);
    if (existing) existing.quantity = Math.min(stock, Number(existing.quantity) + quantity);
    else cart.push(cartLine);
    sessionStorage.setItem(key, JSON.stringify(cart));
    void trackMarketingCartAdd();
    measureChatgptEvent("items_added", [{ id: cartLine.sku || product.id, name: product.name, content_type: "product", quantity, amount: Number(cartLine.price), currency: "VND" }], Number(cartLine.price) * quantity);
    trackGa4Event("add_to_cart", {
      currency: "VND",
      value: Number(cartLine.price) * Number(quantity),
      items: [{ item_id: cartLine.sku || product.id, item_name: product.name, item_category: categoryName || product.kind, item_variant: [cartLine.shape, cartLine.quality, cartLine.beadSize, cartLine.carat != null ? `${cartLine.carat} ct` : "", cartLine.gemstoneQuality].filter(Boolean).join(" · "), price: Number(cartLine.price), quantity: Number(quantity) }],
    });
    window.dispatchEvent(new CustomEvent("geme:cart-updated", { detail: { count: cart.reduce((sum, item) => sum + Number(item.quantity || 0), 0) } }));
    setCartNotice(`${product.name} đã được thêm vào giỏ hàng.`);
  };

  const buyNow = () => {
    if (stock <= 0) return;
    sessionStorage.setItem("geme-checkout-v1", JSON.stringify([makeCartLine()]));
    window.location.assign("/thanh-toan?mua-ngay=1");
  };

  return <>
    <nav className="detail-breadcrumb" aria-label="Đường dẫn">
      <a href="/">Trang chủ</a><span>/</span>
      {categoryTrail.map((category) => <span className="detail-breadcrumb-part" key={category.id}>
        <a href={`/san-pham?danh-muc=${encodeURIComponent(category.slug)}`}>{category.name}</a><span>/</span>
      </span>)}
      <span>{product.name}</span>
    </nav>

    <main className="product-detail-page">
      <section className="detail-top">
        <div ref={detailGalleryRef} className={"detail-gallery" + (galleryMedia.length > 1 ? " has-thumbnails" : "")}>
          {galleryMedia.length > 1 && <div className="detail-thumbnails" aria-label="Ảnh và video sản phẩm">
            {galleryMedia.map((media, index) => <button type="button" key={media.kind + index} className={activeImageIndex === index ? "is-active" : ""} onClick={() => setActiveImage(index)} aria-label={media.kind === "variant-video" ? "Xem video biến thể" : "Xem ảnh " + (index + 1)}>
              {media.kind === "image" ? <ProductPhoto url={media.image.url} alt={media.image.alt || product.name} loading="lazy" sizes="66px" /> : <span className="detail-video-thumbnail" aria-hidden="true">▶</span>}
            </button>)}
          </div>}
          <div ref={detailMainImageRef} className="detail-main-image">
            {activeMedia?.kind === "variant-video"
              ? <video className="detail-variant-video" src={activeMedia.url} controls playsInline preload="metadata" aria-label={"Video " + (selectedVariant?.sku || product.name)} onLoadedMetadata={(event) => { const video = event.currentTarget; if (video.videoWidth && video.videoHeight) setDetailImageRatio(video.videoWidth / video.videoHeight); }} />
              : activeMedia?.kind === "image" && activeMedia.image.url && !failedImages.has(activeMedia.image.url)
                ? <button type="button" className="detail-photo-open" aria-label="Phóng to ảnh sản phẩm" {...swipe.handlers} onClick={event => {
                    if (swipe.shouldSuppressClick(event)) { event.preventDefault(); event.stopPropagation(); return; }
                    setLightboxSource(gallerySource);
                  }}>
                    <ProductPhoto key={activeMedia.image.url} className={activeImageIndex > 0 ? "detail-active-photo" : ""} url={activeMedia.image.url} alt={activeMedia.image.alt || product.name} loading="eager" onError={() => { const url = activeMedia.image.url; setFailedImages(old => new Set(old).add(url)); }} onLoad={event => { const image = event.currentTarget; if (image.naturalWidth && image.naturalHeight) setDetailImageRatio(image.naturalWidth / image.naturalHeight); }} />
                  </button>
                : <ProductPhoto alt={product.name} />}
            <button className={`detail-image-heart${isSaved ? " is-saved" : ""}`} type="button" aria-label={isSaved ? "Bỏ khỏi danh sách yêu thích" : "Thêm vào danh sách yêu thích"} aria-pressed={isSaved} aria-busy={wishlistPending} disabled={wishlistPending} onClick={(event) => { event.preventDefault(); event.stopPropagation(); void handleFavorite(); }}><HeartIcon filled={isSaved} /></button>
            {galleryMedia.length > 1 && <>
              <button className="detail-image-arrow is-prev" type="button" onClick={() => navigateGallery(-1)} aria-label="Ảnh trước">‹</button>
              <button className="detail-image-arrow is-next" type="button" onClick={() => navigateGallery(1)} aria-label="Ảnh tiếp theo">›</button>
              <span className="detail-image-count">{activeImageIndex + 1}/{galleryMedia.length}</span>
            </>}
          </div>
        </div>

        {lightboxSource === gallerySource && activeMedia && <ProductMediaLightbox media={galleryMedia} index={activeImageIndex} productName={product.name} navigate={navigateGallery} onClose={() => setLightboxSource("")} />}

        <div className="detail-info">
          <span className="eyebrow">{product.kind === "GEMSTONE" ? "ĐÁ QUÝ" : categoryName?.toLocaleUpperCase("vi") || "TRANG SỨC"}</span>
          <h1>{product.name}</h1>
          <div className="detail-price-line">
            {activePromotion && <span className="detail-promo-badge">−{activePromotion.value}%</span>}
            <strong>{price ? formatStorePrice(price) : "Liên hệ"}</strong>
            {originalPrice > price && <del>{formatStorePrice(originalPrice)}</del>}
          </div>
          {promotionPeriod && <small className="detail-promo-period">{promotionPeriod}</small>}
          {detailMeta && <p className="detail-product-meta">{detailMeta}</p>}
          {(product.isNew || product.isPremiumGemstone) && <div className="detail-meta-chip-list">
            {product.isNew && <span className="detail-new-chip">Sản phẩm mới</span>}
            {product.isPremiumGemstone && <span className="detail-premium-chip">Hàng cao cấp</span>}
          </div>}
          {product.description?.trim() && <p className="detail-summary">{product.description}</p>}

          {bangleVariants && bangleShapes.length > 0 && <fieldset className="detail-size-picker">
            <legend>Dáng kiềng: <strong>{bangleShapeName(selectedShape)}</strong></legend>
            <div className="store-detail-quality-list">{bangleShapes.map((shape) => <button type="button" key={shape} className={selectedShape === shape ? "is-selected" : ""} onClick={() => setBangleShape(shape)}>{bangleShapeName(shape)}</button>)}</div>
          </fieldset>}
          {qualities.length > 0 && <fieldset className="detail-size-picker">
            <legend>{bangleVariants ? "Chất lượng kiềng" : product.kind === "GEMSTONE" ? "Dạng cắt" : "Chất lượng"}: <strong>{selectedQuality}</strong></legend>
            <div className="store-detail-quality-list">{qualities.map((quality) => <button type="button" key={quality} className={selectedQuality === quality ? "is-selected" : ""} onClick={() => setQuality(quality)}>{quality}</button>)}</div>
          </fieldset>}
          {gemstoneQualities.length > 0 && <fieldset className="detail-size-picker">
            <legend>Chất lượng đá: <strong>{selectedGemstoneQuality}</strong></legend>
            <div className="store-detail-quality-list">{gemstoneQualities.map((quality) => <button type="button" key={quality} className={selectedGemstoneQuality === quality ? "is-selected" : ""} onClick={() => setGemstoneQuality(quality)}>{quality}</button>)}</div>
          </fieldset>}
      {product.hasWeightItems && <fieldset className="detail-size-picker">
        <div className="store-detail-quality-list store-weight-item-options">{availableSphereItems.map((item) => {
          const weight = new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 3 }).format(item.weightKg);
          return <button type="button" key={item.id} className={selectedSphereItem?.id === item.id ? "is-selected" : ""} onClick={() => setSphereItem(item.id)} aria-label={`${weight} kg`}><span>{weight} kg</span></button>;
        })}</div>
      </fieldset>}
          {gemstoneCaratPricing && caratsForSelection.length > 0 && <fieldset className="detail-size-picker">
            <legend>Trọng lượng: <strong>{selectedVariant?.carat} ct</strong></legend>
            <div className="store-detail-quality-list">{caratsForSelection.map((variant) => <button type="button" key={variantKey(variant)} className={Number(selectedVariant?.carat) === Number(variant.carat) ? "is-selected" : ""} onClick={() => setCarat(Number(variant.carat))}>{variant.carat} ct</button>)}</div>
          </fieldset>}
          {sizesForQuality.length > 0 && <fieldset className="detail-size-picker">
            <legend>{bangleVariants ? "Size kiềng" : sizeOnlyVariants ? "Kích thước vòng" : product.kind === "GEMSTONE" ? "Size mặt đá" : "Kích thước hạt"}: <strong>{selectedVariant?.beadSize}</strong></legend>
            <div>{sizesForQuality.map((variant) => <button type="button" key={variant.beadSize} className={selectedVariant?.beadSize === variant.beadSize ? "is-selected" : ""} onClick={() => setSize(variant.beadSize || "")} title={`${variant.stock} sản phẩm còn hàng`}>
              {variant.beadSize}
            </button>)}</div>
          </fieldset>}

          <div className="detail-stock-sku"><div className="detail-stock-status" role="status">{product.isPremiumGemstone ? "Liên hệ để được tư vấn và kiểm tra tình trạng hàng" : product.hasWeightItems ? selectedSphereItem ? "Còn hàng" : "Các món đang chờ cập nhật ảnh hoặc giá" : stock > 0 ? "Còn hàng" : "Tạm hết hàng"}</div><small>Mã sản phẩm: {selectedVariant?.sku || product.sku}</small></div>
          {product.isPremiumGemstone
            ? <div className="detail-contact-only"><a href="/lien-he">LIÊN HỆ GEME ĐỂ ĐƯỢC TƯ VẤN</a></div>
          : <div className={`detail-buy-row${stock === 0 ? " detail-buy-row--sold-out" : ""}`}>
            {stock > 0 && !product.hasWeightItems && <div className="detail-quantity" aria-label="Số lượng">
              <button type="button" onClick={() => setQuantity((value) => Math.max(1, value - 1))} aria-label="Giảm số lượng">−</button>
              <span>{quantity}</span>
              <button type="button" onClick={() => setQuantity((value) => Math.min(Math.max(stock, 1), value + 1))} aria-label="Tăng số lượng" disabled={stock === 0 || quantity >= stock}>+</button>
            </div>}
            {stock > 0 && <button className="detail-buy-now" type="button" onClick={buyNow}>MUA NGAY</button>}
            <button className="detail-add-cart" type="button" onClick={addToCart} disabled={stock === 0}>{stock > 0 ? "BỎ VÀO GIỎ HÀNG" : "TẠM HẾT HÀNG"}</button>
          </div>}
          {cartNotice && <p className="detail-cart-notice" role="status">{cartNotice}</p>}
          <button className={`detail-wishlist${isSaved ? " is-saved" : ""}`} type="button" aria-label={isSaved ? "Bỏ khỏi danh sách yêu thích" : "Thêm vào danh sách yêu thích"} aria-pressed={isSaved} aria-busy={wishlistPending} disabled={wishlistPending} onClick={(event) => { event.preventDefault(); event.stopPropagation(); void handleFavorite(); }}><HeartIcon filled={isSaved} />{isSaved ? "Đã lưu yêu thích" : "Thêm vào danh sách yêu thích"}</button>
          {wishlistNotice && <p className="detail-cart-notice" role="status">{wishlistNotice}</p>}
          <div className="detail-share"><span>Chia sẻ:</span><button type="button" onClick={() => window.open(`https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(window.location.href)}`, "_blank", "noopener,noreferrer")} aria-label="Chia sẻ Facebook">f</button></div>
        </div>
      </section>

      <section className="detail-content">
        <div className="detail-tabs" role="tablist" aria-label="Thông tin chi tiết">
          <button type="button" role="tab" aria-selected={activeTab === "description"} className={activeTab === "description" ? "is-active" : ""} onClick={() => setActiveTab("description")}>MÔ TẢ SẢN PHẨM</button>
          <button type="button" role="tab" aria-selected={activeTab === "reviews"} className={activeTab === "reviews" ? "is-active" : ""} onClick={() => setActiveTab("reviews")}>ĐÁNH GIÁ ({reviewCount})</button>
        </div>

        {activeTab === "description" && <>
          <div className="detail-description-grid" data-layout={detailLayout} role="tabpanel">
            {hasDescription && <div className="detail-description-copy"><h2>Chi tiết thiết kế</h2><p className="detail-full-description">{detailDescriptionText}</p></div>}
            {hasTechnicalMedia && <div className="detail-technical-media">
              {displayTechnicalVideo ? <video ref={technicalVideoRef} className="detail-story-image detail-story-video" src={displayTechnicalVideo} controls playsInline preload="metadata" aria-label={`${product.name} - video kỹ thuật`} onError={() => setFailedImages(previous => new Set(previous).add(displayTechnicalVideo))} /> : <ProductPhoto className="detail-story-image" url={displayTechnicalImage} alt={`${product.name} - ảnh kỹ thuật`} sizes="(max-width: 680px) 90vw, 360px" onError={() => setFailedImages(previous => new Set(previous).add(displayTechnicalImage))} />}
            </div>}
            <div className="detail-specs"><h3>THÔNG SỐ KỸ THUẬT</h3><table><tbody>{detailSpecs.map(([label, value]) => <tr key={label}><th scope="row">{label}</th><td>{value}</td></tr>)}</tbody></table></div>
          </div>
          <nav className="detail-policy-links" aria-label="Thông tin hỗ trợ sản phẩm">
            {detailPolicyLinks.map(item => <Link key={item.key} href={item.href} className="detail-policy-link">
              <PolicyIcon kind={item.key} />
              <span>{item.label}</span>
            </Link>)}
          </nav>
        </>}

        {activeTab === "reviews" && <div className="detail-review-panel" role="tabpanel">
          <div className="detail-review-summary"><strong>{averageRating || "—"}</strong><span>{reviewCount ? `★ ${reviewCount} đánh giá đã duyệt` : "Chưa có đánh giá"}</span></div>
          {reviewCount > 0 ? <div className="detail-review-list">{product.reviews!.map((review, index) => <article key={`${review.createdAt}-${index}`}>
            <div><strong>{review.customerName || "Khách hàng GEME"}{review.verifiedPurchase && <small className="detail-review-verified"> · Đã mua hàng</small>}</strong><span>{"★".repeat(Math.max(0, Math.min(5, review.rating)))}</span></div>
            {review.title && <h3>{review.title}</h3>}{review.content && <p>{review.content}</p>}
          </article>)}</div> : <p className="detail-review-empty">Đánh giá đã được duyệt sẽ hiển thị tại đây.</p>}
        </div>}
      </section>

      {relatedProducts.length > 0 && <section className="detail-related">
        <div className="detail-related-heading"><h2>SẢN PHẨM CÙNG LOẠI</h2><a href={`/san-pham?danh-muc=${encodeURIComponent(product.category?.slug || "")}`}>Xem tất cả <span>→</span></a></div>
        <div className="detail-related-grid">{relatedProducts.map((related) => <RelatedProductCard key={related.id} product={related} />)}</div>
      </section>}
    </main>
  </>;
}
