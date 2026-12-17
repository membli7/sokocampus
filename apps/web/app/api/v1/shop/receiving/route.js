import { proxy } from "../../proxy";
export function POST(request) {
    return proxy(request, "/api/v1/shop/receiving");
}
