/** Tells the Windows window program (windows/shop.mjs) that this software, and not another one, is on this port. */
export function GET() {
  return Response.json({ app: "meezan-pos" }, { headers: { "Cache-Control": "no-store" } });
}
