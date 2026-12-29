---
"turbo-virtual": patch
---

Support CSS `zoom` on the element that scrolls or an ancestor of it. Before, `reveal()` went to another row there, and the reader was moved when a row above changed height. A page with `zoom` that scrolls by the window is still not supported.
