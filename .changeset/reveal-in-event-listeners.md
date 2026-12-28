---
"turbo-virtual": patch
---

`reveal()` now works when it is called from a `keydown` or `pointerdown` listener; before, the event that called it counted as the reader taking over, and the promise resolved with `null`.
