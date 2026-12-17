import { proxy } from "../../proxy";
export function POST(request: Request) {
  return proxy(request, "/api/v1/shop/receiving");
}
