---
"turbo-virtual": patch
---

A list that Turbo morphs needs a stable `id` on the element with `data-turbo-virtual-list`: the README now says so, and the element warns on the console when a morph has replaced a list element without one, which loses the reader's place.
