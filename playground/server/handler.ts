import type { IncomingMessage, ServerResponse } from "node:http";
import { lists, PAGE_SIZE, type ListName } from "./mailbox.ts";
import { basicPage, indexPage, rowsHtml } from "./views.ts";

/** A form of the playground is far smaller. */
const BODY_LIMIT = 10_000;

const PAGES = new Map([
  ["/", indexPage],
  ["/basic", basicPage],
]);

export function handler(
  request: IncomingMessage,
  response: ServerResponse,
  next: () => void,
): void {
  // Split by hand: `new URL` takes a target that starts with `//` for a host,
  // and throws on some. Nothing here may throw, as not every server catches it.
  const target = request.url ?? "";
  const query = target.indexOf("?");
  const pathname = query === -1 ? target : target.slice(0, query);
  const searchParams = new URLSearchParams(query === -1 ? "" : target.slice(query + 1));
  if (request.method === "GET") {
    const page = PAGES.get(pathname);
    if (page) return html(response, 200, page());
    if (pathname === "/rows") return rows(response, searchParams);
  }
  if (request.method === "POST" && !isFromOwnPage(request)) return html(response, 403, "");
  if (request.method === "POST" && pathname === "/mailbox/reset") {
    return readForm(request, response, () => {
      lists.mailbox.reset();
      lists.log.reset();
      changed(request, response);
    });
  }
  next();
}

/**
 * Whether a change was asked for by a page of this server, or by no page at all, such as
 * with curl. A page of any other site can have the reader's browser send a form here, and
 * need not read the answer to do harm. An application leaves this to its framework, whose
 * CSRF protection does more.
 */
function isFromOwnPage(request: IncomingMessage): boolean {
  const { host, origin } = request.headers;
  // Another site can point a name of its own at this machine, and be its own origin then.
  const port = request.socket.localPort;
  if (host !== `127.0.0.1:${port}` && host !== `localhost:${port}`) return false;
  // Also refuses "null", which stands for an origin that the browser keeps to itself.
  if (origin !== undefined) return origin === `http://${host}`;
  // Another port of this machine is the same site, and still another origin.
  const site = request.headers["sec-fetch-site"];
  return site === undefined || site === "same-origin" || site === "none";
}

function html(
  response: ServerResponse,
  status: number,
  body: string,
  headers: Record<string, string> = {},
): void {
  response.writeHead(status, { ...headers, "Content-Type": "text/html; charset=utf-8" });
  response.end(body);
}

function isListName(name: string): name is ListName {
  return Object.hasOwn(lists, name);
}

/** The server contract of the README: a page of bare rows, and the version they belong to. */
function rows(response: ServerResponse, query: URLSearchParams): void {
  const name = query.get("list") ?? "";
  if (!isListName(name)) return html(response, 404, "");
  const offset = query.get("offset") ?? "";
  if (!/^\d+$/.test(offset) || Number(offset) % PAGE_SIZE !== 0) return html(response, 400, "");
  const list = lists[name];
  html(response, 200, rowsHtml(list, Number(offset)), {
    "X-Turbo-Virtual-Version": list.version,
  });
}

/** Reads an `application/x-www-form-urlencoded` body, or answers `413`. */
function readForm(
  request: IncomingMessage,
  response: ServerResponse,
  done: (form: URLSearchParams) => void,
): void {
  const chunks: Buffer[] = [];
  let size = 0;
  request.on("data", (chunk: Buffer) => {
    size += chunk.length;
    // The rest is read and dropped, so that the client can take the answer.
    if (size <= BODY_LIMIT) chunks.push(chunk);
  });
  request.on("end", () => {
    if (size > BODY_LIMIT) return html(response, 413, "");
    done(new URLSearchParams(Buffer.concat(chunks).toString("utf8")));
  });
}

/** Answers a change of the data: nothing to a script, the page it came from to a form. */
function changed(request: IncomingMessage, response: ServerResponse): void {
  if (request.headers.accept?.includes("application/json")) {
    response.writeHead(204);
  } else {
    response.writeHead(303, { Location: backTo(request) });
  }
  response.end();
}

/** The path and query of the `Referer`, if that is a page of this server. */
function backTo(request: IncomingMessage): string {
  const referer = URL.parse(request.headers.referer ?? "");
  if (referer?.origin !== `http://${request.headers.host}`) return "/";
  // A path that starts with two slashes names another host.
  return referer.pathname.startsWith("//") ? "/" : referer.pathname + referer.search;
}
