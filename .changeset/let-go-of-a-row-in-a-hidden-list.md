---
"turbo-virtual": patch
---

A row that a refresh put in the DOM to take the focus is let go of when the list is hidden and refreshed again before the row has loaded. Before, it stayed in the DOM, and was not updated, until focus next entered the list.
