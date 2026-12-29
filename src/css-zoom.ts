/**
 * How much CSS `zoom` magnifies `element`, its ancestors' included. Client coordinates count
 * the px of the page: that many for each px of its `scrollTop`, `offsetHeight` and styles.
 */
export function zoomOf(element: Element): number {
  // Older browsers do not have it.
  return (element as Partial<Pick<Element, "currentCSSZoom">>).currentCSSZoom ?? 1;
}
