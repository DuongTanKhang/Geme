import { sitemapService } from "../lib/sitemap-data";

export const dynamic = "force-dynamic";
export async function GET(_request: Request, { params }: { params: Promise<{ sitemapFile: string }> }) {
  return sitemapService.response((await params).sitemapFile);
}
