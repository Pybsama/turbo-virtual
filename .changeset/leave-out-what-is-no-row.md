---
"turbo-virtual": patch
---

A list that is morphed to another `src` leaves out a child of the new list whose HTML holds no element, as a `body` element that a script put there; before, the text "null" stood in its place and moved the rows.
