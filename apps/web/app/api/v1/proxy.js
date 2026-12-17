export async function proxy(request, path) {
  const headers = new Headers();
  for (const name of ["cookie", "origin", "x-csrf", "content-type"]) {
    const value = request.headers.get(name);
    if (value) headers.set(name, value);
  }
  try {
    const upstream = await fetch("http://127.0.0.1:" + process.env.API_PORT + path, {
      method: request.method,
      headers,
      body: request.method === "POST" ? await request.text() : undefined,
      cache: "no-store",
      signal: AbortSignal.timeout(10000),
    });
    const out = new Headers({
      "Cache-Control": "private, no-store",
      "X-Request-Id": upstream.headers.get("x-request-id") ?? "",
    });
    const next = upstream.headers.get("x-next-cursor");
    if (next) out.set("X-Next-Cursor", next);
    for (const cookie of upstream.headers.getSetCookie()) out.append("Set-Cookie", cookie);
    if (upstream.ok && upstream.headers.get("content-type")?.startsWith("text/csv")) {
      out.set("Content-Type", "text/csv; charset=utf-8");
      out.set("Content-Disposition", "attachment; filename=shop-report.csv");
      return new Response(upstream.body, { headers: out });
    }
    return Response.json(await upstream.json(), { status: upstream.status, headers: out });
  } catch {
    return Response.json(
      { code: "API_UNAVAILABLE", fieldErrors: {}, requestId: crypto.randomUUID() },
      { status: 502, headers: { "Cache-Control": "no-store" } },
    );
  }
}
