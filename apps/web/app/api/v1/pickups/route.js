import { proxy } from "../proxy";

export function GET(request) {
  // No planner details or account selectors are accepted upstream.
  if (new URL(request.url).search) {
    return Response.json(
      { code: "INVALID_INPUT", fieldErrors: {}, requestId: crypto.randomUUID() },
      { status: 400, headers: { "Cache-Control": "private, no-store" } },
    );
  }
  return proxy(request, "/api/v1/pickups");
}
