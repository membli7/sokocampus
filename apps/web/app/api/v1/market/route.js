import { proxy } from "../proxy";
export function GET(request) {
    return proxy(request, "/api/v1/market");
}
