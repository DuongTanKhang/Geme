import type { StoreCategory, StoreMaterial } from "./store-api";

const verifiedImages: Record<string, string> = {
  emerald: "/assets/geme-gemstones-emerald.png",
  opal: "/assets/gemstone-opal-thumb.webp",
  ruby: "/assets/gemstone-ruby-thumb.webp",
  aquamarine: "/assets/gemstone-aquamarine-thumb.webp",
  moonstone: "/assets/gemstone-moonstone-thumb.webp",
  "ngoc-bich": "/assets/gemstone-jadeite-thumb.webp",
  tourmaline: "/assets/gemstone-tourmaline-thumb.webp",
  peridot: "/assets/gemstone-peridot-thumb.webp",
};

export type GemstoneChoice = { id: string; name: string; slug: string; image: string; sortOrder: number };

export function gemstoneChoices(categories: StoreCategory[], materials: StoreMaterial[], publicSlugs?: ReadonlySet<string>): GemstoneChoice[] {
  const options = new Map<string, GemstoneChoice>();
  const add = (item: { id: string; name: string; slug: string; sortOrder: number }, image?: string | null) => {
    if (!item.slug || (publicSlugs && !publicSlugs.has(item.slug))) return;
    const choice = { ...item, image: image || verifiedImages[item.slug] || "" };
    const previous = options.get(item.slug);
    if (!previous || (!previous.image && choice.image)) options.set(item.slug, choice);
  };
  materials.filter(m => m.scope === "GEMSTONE" && m.kind === "STONE" && m.active).forEach(m => add(m, m.imageUrl));
  categories.filter(c => c.kind === "GEMSTONE" && c.status === "ACTIVE" && c.level === 2 &&
    (c.usage === "GEMSTONE_TYPE" || c.usage === "PRODUCT_CATEGORY")).forEach(c => add(c, c.bannerUrl));
  return [...options.values()].sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name, "vi"));
}
