import { collectionFetch } from "../../../lib/collections-api";
export async function GET() {
  try { return Response.json(await collectionFetch<{available:boolean}>("/menu-status") || {available:false}, {headers:{"Cache-Control":"no-store"}}); }
  catch { return Response.json({available:false}, {headers:{"Cache-Control":"no-store"}}); }
}
