import { collectionFetch } from "../../../lib/collections-api";
import { previewSessionHeaders } from "../../../lib/private-preview";
export async function GET() {
  try { return Response.json(await collectionFetch<{available:boolean}>("/menu-status", await previewSessionHeaders()) || {available:false}, {headers:{"Cache-Control":"private, no-store"}}); }
  catch { return Response.json({available:false}, {headers:{"Cache-Control":"private, no-store"}}); }
}
