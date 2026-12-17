import { proxy } from "../../proxy";
export function GET(request) {
  const cursor = new URL(request.url).searchParams.get("cursor");
  return proxy(
    request,
    "/api/v1/shop/slots" + (cursor ? "?cursor=" + encodeURIComponent(cursor) : ""),
  );
}
export function POST(request) {
  return proxy(request, "/api/v1/shop/slots");
}
