// Checked by `pnpm run typecheck`, and never run.
import { expectTypeOf } from "vitest";
import type { LoadErrorDetail, StaleDetail, TurboVirtualListElement } from "./index.ts";

// As in the README's example.
const list = document.querySelector("turbo-virtual-list")!;
expectTypeOf(list).toEqualTypeOf<TurboVirtualListElement>();
expectTypeOf(list.reveal("card_31")).resolves.toEqualTypeOf<HTMLElement | null>();

// Both events bubble.
list.addEventListener("turbo-virtual:stale", (event) => {
  expectTypeOf(event).toEqualTypeOf<CustomEvent<StaleDetail>>();
});
document.addEventListener("turbo-virtual:error", (event) => {
  expectTypeOf(event).toEqualTypeOf<CustomEvent<LoadErrorDetail>>();
});
window.addEventListener("turbo-virtual:stale", (event) => {
  expectTypeOf(event.detail.reason).toEqualTypeOf<"version" | "rows">();
});
