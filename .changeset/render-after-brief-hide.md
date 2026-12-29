---
"turbo-virtual": patch
---

Rows asked for again with `invalidate()`, `retry()` or a new `source` while the list is hidden for a moment are fetched once it is shown; before, only `reveal()` saw to that.
