import { proxy } from "../../proxy";
export function GET(request: Request) {
  return proxy(request, "/api/v1/shop/incoming");
}
