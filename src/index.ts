import { TurboVirtualListElement } from "./turbo-virtual-list-element.ts";

export { TurboVirtualListElement };
export type { LoadErrorDetail, StaleDetail } from "./events.ts";
export { HttpPageSource } from "./http-page-source.ts";
export type { Page, PageRow, PageSource } from "./page-loader.ts";
export type { Place } from "./place.ts";
export type { RevealAlign, RevealOptions } from "./reveal.ts";

// Both builds, or one of them twice, can end up in a page.
if (!customElements.get("turbo-virtual-list")) {
  customElements.define("turbo-virtual-list", TurboVirtualListElement);
}
