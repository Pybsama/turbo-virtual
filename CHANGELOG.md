# turbo-virtual

## 0.1.1

### Patch Changes

- [#19](https://github.com/myabc/turbo-virtual/pull/19) [`1f9d34a`](https://github.com/myabc/turbo-virtual/commit/1f9d34a5017909f7aa0c41e387a3fd22b0b2a85d) Thanks [@myabc](https://github.com/myabc)! - Focus stays in the list when rows are not focusable themselves: after a refresh removes the focused row, it goes to the first focusable element in the neighboring row, and `reveal(key, { focus: true })` focuses the first focusable element in the row; before, focus fell to `body` after the refresh, and `reveal` focused nothing.

- [#11](https://github.com/myabc/turbo-virtual/pull/11) [`658e2a4`](https://github.com/myabc/turbo-virtual/commit/658e2a4c699a22d6688ea1df891a5845588d2b55) Thanks [@myabc](https://github.com/myabc)! - The rows in view stay in place when rows around them load or change with heights that differ a lot from what the list expected; before, the list could jump.

- [#19](https://github.com/myabc/turbo-virtual/pull/19) [`df5e28b`](https://github.com/myabc/turbo-virtual/commit/df5e28bf0b35e753ad2685aa16b0eb6526d94939) Thanks [@myabc](https://github.com/myabc)! - A list that Turbo morphs needs a stable `id` on the element with `data-turbo-virtual-list`: the README now says so, and the element warns on the console when a morph has replaced a list element without one, which loses the reader's place.

- [#19](https://github.com/myabc/turbo-virtual/pull/19) [`2aaeaf4`](https://github.com/myabc/turbo-virtual/commit/2aaeaf4008005f96ccab865b912fa4a195cf1164) Thanks [@myabc](https://github.com/myabc)! - `reveal()` now works when it is called from a `keydown` or `pointerdown` listener; before, the event that called it counted as the reader taking over, and the promise resolved with `null`.

- [#19](https://github.com/myabc/turbo-virtual/pull/19) [`0a15826`](https://github.com/myabc/turbo-virtual/commit/0a15826552174d1583794011bb1849fb3c67ebb5) Thanks [@myabc](https://github.com/myabc)! - The element warns on the console when rows have a `margin-top` or `margin-bottom`, which it does not count in the height of the list.
