export async function GET(_request: Request, { params }: { params: Promise<{ probe: string }> }) {
  const { probe } = await params;
  if (probe !== "live" && probe !== "ready") return new Response(null, { status: 404 });
  try {
    const response = await fetch(
      "http://127.0.0.1:" + process.env.API_PORT + "/api/v1/health/" + probe,
      { cache: "no-store", signal: AbortSignal.timeout(6000) },
    );
    return Response.json(await response.json(), {
      status: response.status,
      headers: {
        "Cache-Control": "no-store",
        "X-Request-Id": response.headers.get("X-Request-Id") ?? "",
      },
    });
  } catch {
    return Response.json(
      { code: "API_UNAVAILABLE", fieldErrors: {}, requestId: crypto.randomUUID() },
      { status: 502, headers: { "Cache-Control": "no-store" } },
    );
  }
}
