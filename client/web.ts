import { Platform } from "react-native";

/** Device-only plugin preferences; these never pass through the daemon's settings API. */
export function readDevicePreference(key: string): string | null {
  if (Platform.OS !== "web") throw new Error("Web device storage called on native");
  return localStorage.getItem(key);
}

export function writeDevicePreference(key: string, value: string): void {
  if (Platform.OS !== "web") throw new Error("Web device storage called on native");
  localStorage.setItem(key, value);
}

/** Composite board navigation takes DOM focus off the previously clicked card. */
export function focusTaskBoard(node: unknown): void {
  if (Platform.OS !== "web") return;
  (node as HTMLElement | null)?.focus?.({ preventScroll: true });
}

/** Only the card body counts; a nested button keeps its own Enter/Space action. */
/** The task card in focus: its id, host (`hostKeyOf`, empty for the board's own), and provider subagent parent (`null` for real tasks). */
export function focusedTaskCard(node: unknown): { id: string; host: string | null; subagentParentId: string | null } | null {
  const id = focusedTaskCardId(node);
  if (id === null) return null;
  const active = document.activeElement as HTMLElement | null;
  const host = active?.getAttribute?.("data-bctaskhost") ?? "";
  const subParent = active?.getAttribute?.("data-bctasksubparent");
  return {
    id,
    host: host === "" ? null : host,
    subagentParentId: subParent === null || subParent === undefined || subParent === "" ? null : subParent,
  };
}

export function focusedTaskCardId(node: unknown): string | null {
  if (Platform.OS !== "web" || typeof document === "undefined") return null;
  const root = node as HTMLElement | null;
  const active = document.activeElement;
  return root && active && root.contains(active) ? active.getAttribute?.("data-bctaskcard") ?? null : null;
}

/** Option+R refreshes the visible board, including while its more menu is open. */
export function bindBoardRefreshShortcut(node: unknown, refresh: () => void): () => void {
  if (Platform.OS !== "web" || typeof document === "undefined" || !node) return () => {};
  const root = node as HTMLElement;
  const doc = document;
  const keydown = (event: KeyboardEvent) => {
    if (!event.altKey || event.code !== "KeyR" || event.metaKey || event.ctrlKey || event.shiftKey || event.isComposing || event.defaultPrevented) return;
    const active = doc.activeElement;
    if (active && active !== doc.body && !root.contains(active)) return;
    if (editable(active) || root.querySelector('[data-testid="task-card-menu"]')) return;
    event.preventDefault();
    event.stopPropagation();
    if (!event.repeat) refresh();
  };
  doc.addEventListener("keydown", keydown, true);
  return () => doc.removeEventListener("keydown", keydown, true);
}


/** Row hover includes child actions and ends even when a leave event is lost. */
export function bindRowHover(node: unknown, enter: () => void, leave: () => void): () => void {
  if (Platform.OS !== "web") return () => {};
  const element = node as HTMLElement | null;
  if (!element) return () => {};
  const doc = element.ownerDocument;
  const view = doc.defaultView!;
  let active = false;
  let point: { x: number; y: number } | null = null;
  const end = () => {
    if (!active) return;
    active = false;
    doc.removeEventListener("pointermove", checkPointer, true);
    view.removeEventListener("scroll", checkScroll, true);
    view.removeEventListener("blur", end);
    leave();
  };
  const checkPointer = (event: PointerEvent) => {
    if (event.pointerType === "touch") return;
    point = { x: event.clientX, y: event.clientY };
    if (!element.contains(event.target as Node)) end();
  };
  const checkScroll = () => {
    if (point && !element.contains(doc.elementFromPoint(point.x, point.y))) end();
  };
  const start = (event: PointerEvent) => {
    if (event.pointerType === "touch") return;
    point = { x: event.clientX, y: event.clientY };
    if (active) return;
    active = true;
    doc.addEventListener("pointermove", checkPointer, true);
    view.addEventListener("scroll", checkScroll, true);
    view.addEventListener("blur", end);
    enter();
  };
  // Native DOM events do not depend on React's synthetic relatedTarget path.
  element.addEventListener("pointerenter", start);
  element.addEventListener("pointermove", start);
  element.addEventListener("pointerleave", end);
  return () => {
    element.removeEventListener("pointerenter", start);
    element.removeEventListener("pointermove", start);
    element.removeEventListener("pointerleave", end);
    end();
  };
}

/** A right click on the element, at its window point; the browser's own menu stays shut. */
/**
 * A keyboard shortcut riding a synthetic `contextmenu` event: the board sends
 * a focused card's menu key this way, and the card runs that row without
 * drawing the menu (`CardContextMenu`'s `shortcut`).
 */
export const MENU_SHORTCUT = "bcMenuShortcut";
export type MenuShortcutEvent = MouseEvent & { [MENU_SHORTCUT]?: string };

export function bindContextMenu(node: unknown, open: (point: { x: number; y: number }, target: EventTarget | null, shortcut?: string) => void): () => void {
  if (Platform.OS !== "web") return () => {};
  const element = node as HTMLElement | null;
  if (typeof element?.addEventListener !== "function") return () => {};
  const handle = (event: MouseEvent) => {
    event.preventDefault();
    open({ x: event.clientX, y: event.clientY }, event.target, (event as MenuShortcutEvent)[MENU_SHORTCUT]);
  };
  element.addEventListener("contextmenu", handle);
  return () => element.removeEventListener("contextmenu", handle);
}

/**
 * Lift an empty box to the top layer at a window point, so a menu hung from
 * it is clipped by no lane and covered by no later card. It stays in the
 * React tree (and the DOM's) where it was rendered.
 */
export function openPointLayer(node: unknown, point: { x: number; y: number }, close: () => void): () => void {
  if (Platform.OS !== "web") return () => {};
  const element = node as HTMLElement | null;
  if (typeof element?.showPopover !== "function") return () => {};
  element.setAttribute("popover", "manual");
  Object.assign(element.style, {
    position: "fixed", inset: "auto", left: `${point.x}px`, top: `${point.y}px`, width: "0px", height: "0px",
    margin: "0", padding: "0", border: "0", background: "transparent", overflow: "visible",
  });
  element.showPopover();
  const dismiss = dismissOutside(element, close);
  return () => {
    dismiss();
    if (element.matches(":popover-open")) element.hidePopover();
  };
}

/** The text box keeps its intrinsic scroll width even when CSS ellipsizes it. */
export function optionTextClipped(node: unknown): boolean {
  if (Platform.OS !== "web") return false;
  const text = node as HTMLElement | null;
  return !!text && text.scrollWidth > text.clientWidth;
}

/** Lift a question option above the lane, without moving the button's layout slot. */
export function openOptionExpansion(labelNode: unknown, panelNode: unknown, reduced: boolean) {
  const label = labelNode as HTMLElement;
  const panel = panelNode as HTMLElement;
  const button = label.parentElement!;
  const view = panel.ownerDocument.defaultView!;
  let frame = 0;
  let expanded = false;
  panel.setAttribute("popover", "manual");
  Object.assign(panel.style, {
    position: "fixed", inset: "auto", margin: "0", boxSizing: "border-box",
    maxWidth: "none", maxHeight: "none", overflow: "hidden", opacity: "1",
    transition: reduced ? "none" : "width 160ms ease-out, left 160ms ease-out",
  });
  const position = () => {
    const box = button.getBoundingClientRect();
    const width = expanded ? Math.min(label.scrollWidth + box.width - label.clientWidth + 1, view.innerWidth - 16) : box.width;
    const left = expanded ? Math.max(8, Math.min(box.left, view.innerWidth - width - 8)) : box.left;
    Object.assign(panel.style, { width: `${width}px`, height: `${box.height}px`, left: `${left}px`, top: `${box.top}px` });
  };
  panel.showPopover();
  position();
  // Commit the starting width before the next frame changes it.
  panel.getBoundingClientRect();
  view.addEventListener("resize", position);
  view.addEventListener("scroll", position, true);
  return {
    setExpanded(value: boolean) {
      view.cancelAnimationFrame(frame);
      expanded = value;
      frame = view.requestAnimationFrame(position);
    },
    close() {
      view.cancelAnimationFrame(frame);
      view.removeEventListener("resize", position);
      view.removeEventListener("scroll", position, true);
      panel.hidePopover();
    },
  };
}

/** Keep interactive toolbar details above timeline stacking contexts without moving their React tree. */
export function openToolbarDetailsLayer(
  node: unknown, anchor: unknown, side: "above" | "below", matchBounds?: unknown,
  onPlacement?: (placement: "above" | "below") => void,
  pointer?: { x: number; y: number; offsetX: number; gap: number },
): () => void {
  if (Platform.OS !== "web") return () => {};
  const panel = node as HTMLElement | null;
  const trigger = anchor as HTMLElement | null;
  const bounds = matchBounds as HTMLElement | null | undefined;
  if (!panel || !trigger) return () => {};
  const view = panel.ownerDocument.defaultView!;
  const originalStyle = panel.style.cssText;
  const originalPopover = panel.getAttribute("popover");
  const initial = panel.getBoundingClientRect();
  const offset = initial.left - trigger.getBoundingClientRect().left;
  panel.setAttribute("popover", "manual");
  Object.assign(panel.style, {
    position: "fixed", inset: "auto", margin: "0", border: "0", background: "transparent",
    overflow: "visible", width: pointer ? "max-content" : `${initial.width}px`, maxWidth: "calc(100vw - 16px)",
    maxHeight: `${Math.max(0, view.innerHeight - 16)}px`,
  });
  panel.showPopover();
  const position = () => {
    panel.style.maxHeight = `${Math.max(0, view.innerHeight - 16)}px`;
    const rect = trigger.getBoundingClientRect();
    const matched = bounds?.getBoundingClientRect();
    if (matched) panel.style.width = `${matched.width}px`;
    const { width, height } = panel.getBoundingClientRect();
    const above = (pointer ? pointer.y - pointer.gap : rect.top) - height;
    const below = pointer ? pointer.y + pointer.gap : rect.bottom;
    const fitsAbove = above >= 8;
    const fitsBelow = below + height <= view.innerHeight - 8;
    const placement = side === "above"
      ? (fitsAbove || !fitsBelow ? "above" : "below")
      : (fitsBelow || !fitsAbove ? "below" : "above");
    const top = placement === "above" ? above : below;
    const left = pointer ? pointer.x - pointer.offsetX : matched?.left ?? rect.left + offset;
    panel.style.left = `${Math.max(8, Math.min(left, view.innerWidth - width - 8))}px`;
    panel.style.top = `${Math.max(8, Math.min(top, view.innerHeight - height - 8))}px`;
    onPlacement?.(placement);
  };
  position();
  const observer = new view.ResizeObserver(position);
  observer.observe(panel);
  observer.observe(trigger);
  if (bounds) observer.observe(bounds);
  view.addEventListener("resize", position);
  return () => {
    observer.disconnect();
    view.removeEventListener("resize", position);
    if (panel.matches(":popover-open")) panel.hidePopover();
    if (originalPopover === null) panel.removeAttribute("popover");
    else panel.setAttribute("popover", originalPopover);
    panel.style.cssText = originalStyle;
  };
}

function editable(target: EventTarget | null): boolean {
  const element = target as HTMLElement | null;
  if (!element || typeof element.closest !== "function") return false;
  return element.isContentEditable || element.closest("input, textarea, select, [contenteditable='true']") !== null;
}

function dismissOutside(element: HTMLElement, close: () => void): () => void {
  const doc = element.ownerDocument;
  const dismiss = (event: Event) => {
    if (!element.contains(event.target as Node)) close();
  };
  doc.addEventListener("pointerdown", dismiss, true);
  doc.defaultView?.addEventListener("scroll", dismiss, true);
  return () => {
    doc.removeEventListener("pointerdown", dismiss, true);
    doc.defaultView?.removeEventListener("scroll", dismiss, true);
  };
}
