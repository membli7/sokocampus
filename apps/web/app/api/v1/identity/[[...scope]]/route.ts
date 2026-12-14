import { proxy } from "../../proxy";
async function forward(request: Request, { params }: { params: Promise<{ scope?: string[] }> }) {
  const { scope = [] } = await params;
  if (
    scope.length !== 0 &&
    (scope.length !== 2 || request.method !== "GET" || scope.some((s) => !/^\w+$/.test(s)))
  )
    return new Response(null, { status: 404 });
  return proxy(request, "/api/v1/identity" + scope.map((s) => "/" + s).join(""));
}
export { forward as GET, forward as POST };
