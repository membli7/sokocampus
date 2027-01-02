import { proxy } from "../proxy";
export function GET(request) {
  const incoming = new URL(request.url).searchParams;
  const params = new URLSearchParams();
  for (const key of ["cursor", "review", "thread", "view", "topic", "course"]) {
    for (const value of incoming.getAll(key)) params.append(key, value);
  }
  return proxy(request, "/api/v1/board?" + params);
}
export function POST(request) {
  return proxy(request, "/api/v1/board");
}
