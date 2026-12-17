import { proxy } from "../../proxy";
export function GET(request) {
  return proxy(request, "/api/v1/shop/report" + new URL(request.url).search);
}
