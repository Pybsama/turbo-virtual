import type { TurboGlobal } from "@hotwired/turbo";

/** `window.Turbo`, when the page runs Turbo. */
export function pageTurbo(): TurboGlobal | undefined {
  return typeof Turbo === "undefined" ? undefined : Turbo;
}
