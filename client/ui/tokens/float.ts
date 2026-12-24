export function scrollEdgeShadow(isDark: boolean, direction: "down" | "up" = "down"): string {
  return `0px ${direction === "down" ? 5 : -5}px 8px -4px rgba(0, 0, 0, ${isDark ? 0.36 : 0.14})`;
}
