import type { PluginTheme } from "@getpaseo/plugin";
import {
  interfaceFamily,
  resolveTypography,
  type TypographyPlatform,
} from "../ui/tokens/typography";
import type { HostAppearance } from "../ui/tokens/host-appearance-shim";

export type PluginSurfaceColors = PluginTheme["colors"];

export const radiusV2 = {
  card: 8,
  block: 6,
  chip: 4,
  pill: 999,
  /** Menus and task panel popovers. */
  menu: 10,
  overlay: 12,
  bubble: 16,
} as const;

export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24 } as const;

export const fontUi: string | undefined = undefined;

interface Rgba {
  r: number;
  g: number;
  b: number;
  a: number;
}

function parseColor(color: string): Rgba | null {
  const value = color.trim();
  if (value.startsWith("#")) {
    let hex = value.slice(1);
    if (hex.length === 3 || hex.length === 4) {
      hex = [...hex].map((c) => c + c).join("");
    }
    if (!/^[0-9a-f]{6}([0-9a-f]{2})?$/i.test(hex)) return null;
    const channel = (i: number) => Number.parseInt(hex.slice(i, i + 2), 16);
    return {
      r: channel(0),
      g: channel(2),
      b: channel(4),
      a: hex.length === 8 ? channel(6) / 255 : 1,
    };
  }
  const body = /^rgba?\(([^)]+)\)$/i.exec(value)?.[1];
  if (!body) return null;
  const [r, g, b, a = 1] = body
    .split(/[\s,/]+/)
    .filter(Boolean)
    .map(Number);
  if (r === undefined || g === undefined || b === undefined) return null;
  if ([r, g, b, a].some(Number.isNaN)) return null;
  return { r, g, b, a };
}

/** `color` at `alpha` opacity, multiplied with any alpha it already has. Unparseable colours pass through. */
export function withAlpha(color: string, alpha: number): string {
  const rgba = parseColor(color);
  if (!rgba) return color;
  const a = Number((rgba.a * alpha).toFixed(3));
  return `rgba(${rgba.r}, ${rgba.g}, ${rgba.b}, ${a})`;
}

/** Linear blend from `from` towards `to`; `t = 0` returns `from`. */
export function mix(from: string, to: string, t: number): string {
  const a = parseColor(from);
  const b = parseColor(to);
  if (!a || !b) return from;
  const channel = (x: number, y: number) =>
    Math.round(x + (y - x) * t)
      .toString(16)
      .padStart(2, "0");
  return `#${channel(a.r, b.r)}${channel(a.g, b.g)}${channel(a.b, b.b)}`;
}

/** Interpolate in premultiplied sRGB so a translucent host border stays light over any surface. */
export function mixBorder(border: string, tint: string, t: number): string {
  const a = parseColor(border);
  const b = parseColor(tint);
  if (!a || !b || (a.a === 1 && b.a === 1)) return mix(border, tint, t);
  const left = a.a * (1 - t);
  const right = b.a * t;
  const alpha = left + right;
  if (!alpha) return "transparent";
  const channel = (x: number, y: number) => Math.round((x * left + y * right) / alpha);
  return `rgba(${channel(a.r, b.r)}, ${channel(a.g, b.g)}, ${channel(a.b, b.b)}, ${Number(alpha.toFixed(3))})`;
}

export function textSelectionFill(colors: Pick<PluginTheme["colors"], "surface0">): string {
  return withAlpha("#1C76F2", isDarkSurface(colors.surface0) ? 0.3 : 0.2);
}

function isDarkSurface(color: string): boolean {
  const rgba = parseColor(color);
  if (!rgba) return true;
  return (0.299 * rgba.r + 0.587 * rgba.g + 0.114 * rgba.b) / 255 < 0.5;
}

interface ThemeTokenOptions {
  platform: TypographyPlatform;
  theme: PluginTheme;
  appearance: HostAppearance | null;
}

export type ExtendedThemeTokens = ReturnType<typeof buildThemeTokens>;

export function buildThemeTokens(colors: PluginSurfaceColors, { platform, theme, appearance }: ThemeTokenOptions) {
  const typography = resolveTypography(theme, {
    uiFont: "host", monoFont: "host", customMonoFont: "", codeFontSize: null,
  }, platform, appearance);
  const isDark = isDarkSurface(colors.surface0);
  return {
    isDark,
    typography,
    fontUi: interfaceFamily(typography, "host", platform),
    foreground: colors.foreground,
    foregroundMuted: colors.foregroundMuted,
    foregroundSubtle: withAlpha(colors.foregroundMuted, 0.6),
    accent: colors.accent,
    accentForeground: colors.accentForeground,
    warning: colors.statusWarning || (isDark ? "#d9a53f" : "#a36a00"),
    danger: colors.statusDanger,
    v2: {
      surface0: colors.surface0,
      surface1: colors.surface1,
      surface2: colors.surface2,
      border: colors.border || withAlpha(colors.foreground, isDark ? 0.09 : 0.1),
    },
  };
}
