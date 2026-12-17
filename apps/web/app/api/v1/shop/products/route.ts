import { proxy } from "../../proxy";
function forward(request: Request) {
  return proxy(request, "/api/v1/shop/products");
}
export { forward as GET, forward as POST };
