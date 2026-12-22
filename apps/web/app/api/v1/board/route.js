import { proxy } from "../proxy";
export function GET(request) {
  const incoming = new URL(request.url).searchParams;
  const params = new URLSearchParams();
  for (const key of ["cursor", "review", "thread"]) {
    if (incoming.has(key)) params.set(key, incoming.get(key));
  }
  return proxy(request, "/api/v1/board?" + params);
}
export function POST(request) {
  return proxy(request, "/api/v1/board");
}
