// Register a feature here AND gate every page-data/API/sitemap entry before enabling it.
// Unknown features cannot receive grants. Existing public pages remain public by default.
export const previewFeatures = { collections: "/collections" } as const;
export type PreviewFeature = keyof typeof previewFeatures;
export function isPreviewFeature(value: unknown): value is PreviewFeature {
  return typeof value === "string" && Object.hasOwn(previewFeatures, value);
}
export function previewOnly(feature: PreviewFeature, env = process.env): boolean {
  return (env.GEME_PRIVATE_PREVIEW_FEATURES || "").split(",").map(s => s.trim()).includes(feature);
}
export function previewOwner(adminId: string, role: string, env = process.env): boolean {
  return ["SUPER_ADMIN", "ADMIN"].includes(role) &&
    (env.GEME_PRIVATE_PREVIEW_OWNER_IDS || "").split(",").map(s => s.trim()).includes(adminId);
}

export type VisibilityMode = "public" | "private" | "hidden";
export const visibilityKey = (feature: PreviewFeature) => "storefront.visibility." + feature;
export function isVisibilityMode(value: unknown): value is VisibilityMode {
  return value === "public" || value === "private" || value === "hidden";
}
export async function readVisibility(db: { siteSetting: { findUnique: (args: any) => Promise<{value: unknown} | null> } }, feature: PreviewFeature): Promise<VisibilityMode> {
  const setting = await db.siteSetting.findUnique({ where: { key: visibilityKey(feature) }, select: { value: true } });
  if (!setting) return previewOnly(feature) ? "private" : "public";
  // An invalid saved setting must never expose private content.
  return isVisibilityMode(setting.value) ? setting.value : "hidden";
}
