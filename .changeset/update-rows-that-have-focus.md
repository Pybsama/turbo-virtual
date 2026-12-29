---
"turbo-virtual": minor
---

A row that has focus is now updated by a refresh like any other row, and the field that has focus keeps its value, selection and content. Before, the whole row was left as it was, which also kept a row stale when the element itself had put focus there: on the neighbor of a removed row, or with `reveal(key, { focus: true })`.

What changes for an application:

- `pin` only says which rows stay in the DOM. A row is left as it is only when it has the attribute `data-turbo-virtual-pin`.
- In a row with focus, only the field with focus is protected. Put `data-turbo-virtual-pin` on a row with more than one field while it is being edited, and give fields a stable `id`.
- When an update removes or disables the element that has focus, focus goes to another element in its row that can take it, or to the row. When there is none, focus is where the browser puts it.
- Without Turbo, a row with focus on something inside it is still left as it is. A row that has focus itself can be updated unless the row is itself a field. For example, a focused `contenteditable` row stays unchanged.
