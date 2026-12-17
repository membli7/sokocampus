import { proxy } from "../../proxy";
function forward(request) {
    return proxy(request, "/api/v1/shop/products");
}
export { forward as GET, forward as POST };
