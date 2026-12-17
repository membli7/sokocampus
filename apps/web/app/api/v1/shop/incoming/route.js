import { proxy } from "../../proxy";
export function GET(request) {
    const query = new URLSearchParams();
    for (const cursor of new URL(request.url).searchParams.getAll("cursor"))
        query.append("cursor", cursor);
    return proxy(request, "/api/v1/shop/incoming" + (query.size ? "?" + query : ""));
}
