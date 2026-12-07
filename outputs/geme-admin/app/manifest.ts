import type { MetadataRoute } from "next";

const adminBasePath = (process.env.NEXT_PUBLIC_BASE_PATH || "").replace(/\/+$/, "");
const adminRoot = `${adminBasePath}/`;

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: adminRoot,
    name: "GEME Admin POS",
    short_name: "GEME POS",
    description: "GEME quản lý và bán hàng tại cửa hàng",
    start_url: adminRoot,
    scope: adminRoot,
    display: "standalone",
    background_color: "#f5f7f5",
    theme_color: "#0f4c3a",
    lang: "vi",
  };
}
