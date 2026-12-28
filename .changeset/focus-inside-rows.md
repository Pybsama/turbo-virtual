---
"turbo-virtual": patch
---

Focus stays in the list when rows are not focusable themselves: after a refresh removes the focused row, it goes to the first focusable element in the neighboring row, and `reveal(key, { focus: true })` focuses the first focusable element in the row; before, focus fell to `body` after the refresh, and `reveal` focused nothing.
