import { Platform, type TextProps, type ViewProps } from "react-native";

// Keep selection styling inside board surfaces, including menus rendered in portals.
export const pluginRoot = { dataSet: { otbroot: "" } } as unknown as ViewProps;

const STYLE_ELEMENT_ID = "only-the-board-text-selection";
let current: string | undefined;

export function textSelectionRule(fill: string): string {
  return `[data-otbroot] ::selection { background-color: ${fill}; }`;
}

/** Records the theme's fill, and on web rewrites the page rule when it changes. */
export function applyTextSelection(fill: string, web: boolean): void {
  current = fill;
  if (web) ensureTextSelectionStyle(fill);
}

export function ensureTextSelectionStyle(fill: string): void {
  if (typeof document === "undefined" || !document.head) return;
  const rule = textSelectionRule(fill);
  let style = document.getElementById(STYLE_ELEMENT_ID) as HTMLStyleElement | null;
  if (style?.textContent === rule) return;
  if (!style) {
    style = document.createElement("style");
    style.id = STYLE_ELEMENT_ID;
    document.head.appendChild(style);
  }
  style.textContent = rule;
}

const NONE: Pick<TextProps, "selectionColor"> = {};

/** Android's `selectionColor` for a selectable `Text`; nothing elsewhere or before a theme resolved. */
export function selectionColorProps(): Pick<TextProps, "selectionColor"> {
  return Platform.OS === "android" && current !== undefined ? { selectionColor: current } : NONE;
}
