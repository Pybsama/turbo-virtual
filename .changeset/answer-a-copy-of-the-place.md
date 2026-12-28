---
"turbo-virtual": patch
---

`place` answers a copy; before, it was the object that the element kept, and writing to it could move the reader at the next refresh.
