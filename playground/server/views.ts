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

export function layout(options: {
  title: string;
  path: string;
  turbo?: boolean;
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
<main>
${options.body}
</main>
</body>
</html>
`;
}

export function indexPage(): string {
  const items = SCENARIOS.map(
    ({ path, title, summary }) =>
      `<li><a href="${escape(path)}">${escape(title)}</a>: ${escape(summary)}</li>`,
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
