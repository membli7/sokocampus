import createClient from "openapi-fetch";
import { operations } from "./operations.js";
const client = createClient({ cache: "no-store" });
function operation(method) {
  return (path, options) => {
    if (!operations.has(method + " " + path)) throw Error("Unknown API operation");
    return client[method](path, options);
  };
}
export const api = { GET: operation("GET"), POST: operation("POST") };
