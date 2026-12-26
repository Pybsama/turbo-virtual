# turbo-virtual

A custom element, `<turbo-virtual-list>`, that keeps only the rows near the viewport of a long server-rendered list in the DOM, for applications using Hotwire Turbo. Work in progress.

## Accessibility, unverified

`<turbo-virtual-list>` can tell assistive technology where each row stands in the whole list. With the `announce-position` attribute, rows get `aria-setsize` and `aria-posinset`, and placeholders `aria-hidden="true"`. No screen reader has been tried with it, so it is off by default.

To check, start the fixture server:

```sh
npm run build && node test/fixtures/server.ts
```

Then open both pages in Safari with VoiceOver on (Command-F5):

- Without the attributes: <http://localhost:4600/?kind=cards>
- With them: <http://localhost:4600/?kind=cards&announce=1>

Move through the rows with VoiceOver (Control-Option-Right Arrow, or Tab), far enough that new rows are loaded, and compare the two pages:

- Is each row announced as "N of 2,000", with N its place in the whole list and not among the rows in the DOM?
- Are placeholders skipped? They show while rows load. To hold that state, run `curl 'http://localhost:4600/admin?op=hold'`, then scroll a long way; `op=release` in place of `op=hold` lets the rows arrive.

The default stays off until the result is recorded here.

Result: not yet checked.
