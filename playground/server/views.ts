import { lists, PAGE_SIZE, type ListName, type Mailbox, type Message } from "./mailbox.ts";

export const SCENARIOS = [
  {
    path: "/basic",
    title: "Basic",
    summary: "Scroll a long mailbox that fetches its rows as they come into view.",
  },
  {
    path: "/live",
    title: "Live changes",
    summary: "Change the list and keep your place while the page morphs.",
  },
  {
    path: "/frame",
    title: "In a Turbo Frame",
    summary: "Reload the frame around the list without losing your place.",
  },
  {
    path: "/stale",
    title: "Out of date",
    summary: "See what happens when the list changes behind the page.",
  },
  {
    path: "/without-turbo",
    title: "Without Turbo",
    summary: "Run the element on a page that does not load Turbo.",
  },
  {
    path: "/log",
    title: "Opens at the end",
    summary: "Read a log that opens at its newest entry and stays there as it grows.",
  },
];

const entities: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};

export function escape(text: string): string {
  return text.replace(/[&<>"']/g, (character) => entities[character]!);
}

function link(href: string, text: string, current: string): string {
  const mark = href === current ? ' aria-current="page"' : "";
  return `<a href="${escape(href)}"${mark}>${escape(text)}</a>`;
}

// Filled by the script. Permanent, so that a render does not empty it again.
const STATUS_PANEL = `<aside id="status" aria-labelledby="status-title" data-turbo-permanent>
<h2 id="status-title">Status</h2>
<dl>
<dt>Rows in the DOM</dt>
<dd data-status="mounted"></dd>
<dt>Rows in the list</dt>
<dd data-status="total"></dd>
<dt>Place</dt>
<dd data-status="place"></dd>
<dt>Version</dt>
<dd data-status="version"></dd>
<dt>Out of date</dt>
<dd data-status="stale"></dd>
</dl>
<h3>Observed requests</h3>
<ol data-status="requests"></ol>
<h3>Events</h3>
<ol data-status="events"></ol>
</aside>`;

export function layout(options: {
  title: string;
  path: string;
  turbo?: boolean;
  /** Whether the page has a list, for the status panel to report on. */
  status?: boolean;
  body: string;
}): string {
  const entry = options.turbo === false ? "/client/without-turbo.ts" : "/client/main.ts";
  const navigation = [{ path: "/", title: "Index" }, ...SCENARIOS]
    .map(({ path, title }) => link(path, title, options.path))
    .join("\n");
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="turbo-refresh-method" content="morph">
<meta name="turbo-refresh-scroll" content="preserve">
<title>${escape(options.title)}</title>
<script type="module" src="/@vite/client"></script>
<script type="module" src="${entry}"></script>
</head>
<body>
<nav aria-label="Scenarios">
${navigation}
</nav>
<div class="columns">
<main>
${options.body}
</main>
${options.status ? STATUS_PANEL : ""}
</div>
</body>
</html>
`;
}

export function indexPage(): string {
  const items = SCENARIOS.map(
    ({ path, title, summary }) => `<li>${link(path, title, "/")}: ${escape(summary)}</li>`,
  ).join("\n");
  return layout({
    title: "turbo-virtual playground",
    path: "/",
    body: `<h1>turbo-virtual playground</h1>
<ul>
${items}
</ul>`,
  });
}

// The average height of a row in a wide window (113 to 185 px by the lines of
// its body), so that the scrollbar is about right before rows are measured.
const ESTIMATE = 150;

export function rowHtml(message: Message): string {
  const unread = message.unread ? " unread" : "";
  const star = message.starred ? '\n<span class="star">Starred</span>' : "";
  // The element does not count a margin of the row itself, so the space around the text
  // is padding. That also keeps any margin of an element in the row inside it. A morph
  // that changes the row empties the note, as the field has no value here.
  return `<li id="${escape(message.id)}" class="message${unread}" tabindex="-1">
<div class="from">${escape(message.from)}${star}</div>
<div class="subject">${escape(message.subject)}</div>
<div class="body">${escape(message.body)}</div>
<input aria-label="Note" placeholder="Note" autocomplete="off">
</li>`;
}

export function rowsHtml(list: Mailbox, offset: number): string {
  return list.page(offset).map(rowHtml).join("\n");
}

export function listHtml(
  name: ListName,
  options: { anchor?: "end"; recover?: boolean; announce?: boolean } = {},
): string {
  const list = lists[name];
  // The rows the reader opens on are in the page; the rest come from `src`.
  const inline =
    options.anchor === "end" ? Math.floor(Math.max(0, list.size - 1) / PAGE_SIZE) * PAGE_SIZE : 0;
  const attributes = [
    `id="list"`,
    `src="${escape(`/rows?list=${name}`)}"`,
    `keys="${escape(list.keys.join(" "))}"`,
    `version="${escape(list.version)}"`,
    `page-size="${PAGE_SIZE}"`,
    `estimate="${ESTIMATE}"`,
    options.anchor === "end" && `anchor="end"`,
    options.recover && `recover="auto"`,
    options.announce && "announce-position",
  ];
  return `<turbo-virtual-list ${attributes.filter(Boolean).join(" ")}>
<p class="summary">${list.size.toLocaleString("en-US")} messages</p>
<ul id="rows" role="list" data-turbo-virtual-list>
${rowsHtml(list, inline)}
</ul>
<template data-turbo-virtual-placeholder><li class="placeholder"></li></template>
</turbo-virtual-list>`;
}

export function basicPage(): string {
  return layout({
    title: "Basic - turbo-virtual playground",
    path: "/basic",
    status: true,
    body: `<h1>Basic</h1>
<p>The mailbox has 10,000 messages, and only those near the view are in the DOM. Scroll, and the others arrive as pages of HTML. Or go straight to one by its id, from msg_1 to msg_10000.</p>
<form id="go-to">
<label>Go to message <input name="key" placeholder="msg_5000" autocomplete="off" required></label>
<label>Align <select name="align">
<option>start</option>
<option>center</option>
<option>end</option>
</select></label>
<button>Go</button>
</form>
<p id="go-to-status" role="status"></p>
${listHtml("mailbox")}`,
  });
}
