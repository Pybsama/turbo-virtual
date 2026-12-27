import type { IncomingMessage, ServerResponse } from "node:http";
import { indexPage } from "./views.ts";

export function handler(
  request: IncomingMessage,
  response: ServerResponse,
  next: () => void,
): void {
  // The base only makes the relative request URL parsable.
  const { pathname } = new URL(request.url ?? "/", "http://localhost");
  if (request.method === "GET" && pathname === "/") {
    response.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    response.end(indexPage());
    return;
  }
  next();
}
