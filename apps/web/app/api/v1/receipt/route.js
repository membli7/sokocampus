import { proxy } from "../proxy";
export function GET(request) {
  const orderId = new URL(request.url).searchParams.get("orderId");
  return proxy(
    request,
    "/api/v1/receipt" + (orderId ? "?orderId=" + encodeURIComponent(orderId) : ""),
  );
}
