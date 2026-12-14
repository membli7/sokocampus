async function forward(request: Request, { params }: { params: Promise<{ scope?: string[] }> }) {
  const { scope = [] } = await params;
  if (
    scope.length !== 0 &&
    (scope.length !== 2 || request.method !== "GET" || scope.some((s) => !/^\w+$/.test(s)))
  )
    return new Response(null, { status: 404 });
  const headers = new Headers();
  for (const name of ["cookie", "origin", "x-csrf", "content-type"]) {
    const value = request.headers.get(name);
    if (value) headers.set(name, value);
  }
  try {
    const upstream = await fetch(
      "http://127.0.0.1:" +
        process.env.API_PORT +
        "/api/v1/identity" +
        scope.map((s) => "/" + s).join(""),
      {
        method: request.method,
        headers,
        body: request.method === "POST" ? await request.text() : undefined,
        cache: "no-store",
        signal: AbortSignal.timeout(10000),
      },
    );
    const out = new Headers({
      "Cache-Control": "private, no-store",
      "X-Request-Id": upstream.headers.get("x-request-id") ?? "",
    });
    for (const cookie of upstream.headers.getSetCookie()) out.append("Set-Cookie", cookie);
    return Response.json(await upstream.json(), { status: upstream.status, headers: out });
  } catch {
    return Response.json(
      { code: "API_UNAVAILABLE", fieldErrors: {}, requestId: crypto.randomUUID() },
      { status: 502, headers: { "Cache-Control": "no-store" } },
    );
  }
}
export { forward as GET, forward as POST };
