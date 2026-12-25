export const privatePreviewPaths: Readonly<Record<string,string>> = Object.freeze({ collections: "/collections" });
export function previewOnly(feature: string) {
  return (process.env.GEME_PRIVATE_PREVIEW_FEATURES || "").split(",").map(s => s.trim()).includes(feature);
}
export function isPrivatePreviewPath(pathname: string) {
  return Object.entries(privatePreviewPaths).some(([feature,path]) =>
    previewOnly(feature) && (pathname === path || pathname.startsWith(path + "/")));
}
