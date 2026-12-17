import { proxy } from "../../proxy";
const path = "/api/v1/shop/queue";
export function GET(request) {
  const query = new URL(request.url).searchParams;
  const params = new URLSearchParams();
  for (const k of ["cursor", "status", "search"]) if (query.get(k)) params.set(k, query.get(k));
  return proxy(request, path + "?" + params);
}
export function POST(request) {
  return proxy(request, path);
}
