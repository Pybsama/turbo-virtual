import type { IncomingMessage, ServerResponse } from "node:http";
import { lists, PAGE_SIZE, type ListName, type Mailbox } from "./mailbox.ts";
import { setNotice, takeNotice } from "./notice.ts";
import { heldCount, hold, isRowsMode, release, rowsMode, setRowsMode } from "./settings.ts";
import {
  basicPage,
  frameListPage,
  framePage,
  indexPage,
  listSettings,
  livePage,
  logPage,
  rowsHtml,
  stalePage,
  withoutTurboPage,
  type ListSettings,
} from "./views.ts";

/** A form of the playground is far smaller. */
const BODY_LIMIT = 10_000;

const PAGES = new Map<string, (settings: ListSettings, notice: string) => string>([
  ["/", indexPage],
  ["/basic", basicPage],
  ["/live", livePage],
  ["/frame", framePage],
  ["/frame/list", frameListPage],
  ["/stale", stalePage],
  ["/without-turbo", withoutTurboPage],
  ["/log", logPage],
]);

/** How far away a message is moved. */
const FAR = 2_000;

/** How long rows take when they are slow, in ms. */
const SLOW = 800;

/** Changes of a list as a whole. Each answers whether it was made. */
const CHANGES = new Map<string, (list: Mailbox, form: URLSearchParams) => boolean>([
  ["/mailbox/add", (list) => list.add() !== undefined],
  ["/mailbox/append", append],
  ["/mailbox/shuffle", (list) => (list.shuffle(), true)],
]);

/** Changes that mean one message. Each answers whether the list has it. */
const MESSAGE_CHANGES = new Map<string, (list: Mailbox, id: string) => boolean>([
  ["/mailbox/remove", (list, id) => list.remove(id)],
  ["/mailbox/move", moveFar],
  ["/mailbox/star", (list, id) => list.toggleStar(id)],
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
    // Taken for every page, also one that does not show it: later it would mean nothing.
    if (page) return html(response, 200, page(listSettings(searchParams), takeNotice()));
    if (pathname === "/rows") return rows(response, searchParams);
    if (pathname === "/order") return order(response, searchParams);
    if (pathname === "/settings") {
      return json(response, { rows: rowsMode(), held: heldCount() });
    }
  }
  if (request.method === "POST" && !isFromOwnPage(request)) return html(response, 403, "");
  if (request.method === "POST" && (CHANGES.has(pathname) || MESSAGE_CHANGES.has(pathname))) {
    return readForm(request, response, (form) => change(request, response, pathname, form));
  }
  if (request.method === "POST" && pathname === "/mailbox/reset") {
    return readForm(request, response, () => {
      // First: rows that were held belong to the order from before the reset.
      setRowsMode("normal");
      lists.mailbox.reset();
      lists.log.reset();
      setNotice("");
      changed(request, response);
    });
  }
  if (request.method === "POST" && pathname === "/settings") {
    return readForm(request, response, (form) => {
      const mode = form.get("rows") ?? "";
      if (!isRowsMode(mode)) return html(response, 400, "");
      setRowsMode(mode);
      changed(request, response);
    });
  }
  if (request.method === "POST" && pathname === "/settings/release") {
    return readForm(request, response, () => {
      release();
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

function json(response: ServerResponse, value: unknown): void {
  response.writeHead(200, { "Content-Type": "application/json" });
  response.end(JSON.stringify(value));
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
  const answer = () =>
    html(response, 200, rowsHtml(list, Number(offset)), {
      "X-Turbo-Virtual-Version": list.version,
    });
  // A server of your own only needs the last of these.
  switch (rowsMode()) {
    case "failing":
      response.writeHead(503, { "Content-Type": "text/plain; charset=utf-8" });
      response.end("Rows are set to fail.");
      return;
    case "slow": {
      const timer = setTimeout(answer, SLOW);
      response.on("close", () => clearTimeout(timer));
      return;
    }
    case "held":
      // Also when the reader has scrolled on, and the list has given the request up.
      response.on("close", hold(answer));
      return;
    case "normal":
      answer();
  }
}

/** The order of a list and its version, for a script that sets both itself. */
function order(response: ServerResponse, query: URLSearchParams): void {
  const name = query.get("list") ?? "";
  if (!isListName(name)) return html(response, 404, "");
  const { keys, version } = lists[name];
  json(response, { keys: keys.join(" "), version });
}

/** Changes a list as the path says, or refuses to. */
function change(
  request: IncomingMessage,
  response: ServerResponse,
  pathname: string,
  form: URLSearchParams,
): void {
  const name = form.get("list") ?? "mailbox";
  if (!isListName(name)) return html(response, 404, "");
  const list = lists[name];
  const changeMessage = MESSAGE_CHANGES.get(pathname);
  if (!changeMessage) return changed(request, response, CHANGES.get(pathname)!(list, form));
  // "The top message" was read off an order. In another one the reader would see
  // something else there, so the change is not made, whatever the id.
  const done = form.get("version") === list.version && changeMessage(list, form.get("id") ?? "");
  changed(request, response, done);
}

/** Adds `count` messages at the end: 5 if the form does not say, and at most 100. */
function append(list: Mailbox, form: URLSearchParams): boolean {
  const count = Number(form.get("count") ?? 5);
  if (!Number.isInteger(count) || count < 1 || count > 100) return false;
  list.append(count);
  return true;
}

/** Moves a message far down the list, or far up where the list ends before that. */
function moveFar(list: Mailbox, id: string): boolean {
  const index = list.keys.indexOf(id);
  return list.move(id, index + FAR < list.size ? index + FAR : index - FAR);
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

/**
 * Answers a change of the data: only a status to a script, the page it came from to a
 * form. A form that was refused gets that too, as the page then shows the list as it is, and says so.
 */
function changed(request: IncomingMessage, response: ServerResponse, done = true): void {
  if (request.headers.accept?.includes("application/json")) {
    response.writeHead(done ? 204 : 409);
  } else {
    if (!done) setNotice("That change was not made: the list had changed. Try again.");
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
