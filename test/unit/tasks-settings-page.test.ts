const sidebarSupport = vi.hoisted(() => ({ enabled: true }));
vi.mock("../../client/tasks/board/sidebar-version", () => ({ useSidebarOverviewSupport: () => sidebarSupport.enabled }));
vi.mock("../../client/state/home-directory", () => ({ useHomeDirectory: () => "/Users/example" }));
import { resetHostLanguageForTests } from "../../client/i18n/host-language";
import { hostChildren, settleHostLayout } from "./helpers/yoga-host-layout";
import { deviceTasksStore } from "../../client/tasks/device-preferences";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_TASKS_SETTINGS as STOCK_SETTINGS, applyDensity, effectiveCard } from "../../shared/tasks-settings";
// These tests start from the board and the archived lane both off; the stock settings turn both on.
const DEFAULT_TASKS_SETTINGS = { ...STOCK_SETTINGS, enabled: false, board: { ...STOCK_SETTINGS.board, showArchived: false } };

const state = vi.hoisted(() => ({
  current: null as unknown,
  previews: [] as Array<Record<string, unknown>>,
}));
vi.mock("react-native", async () => import("./helpers/rn-mock"));
const surfacePaseo = vi.hoisted(() => ({}));
vi.mock("@getpaseo/plugin/client", () => ({ usePaseo: () => surfacePaseo, useSettings: () => state.current }));
vi.mock("@getpaseo/plugin/client/ui", async () => {
  // The plugin imports all of these from `client/ui` now; where both mocks name a key, the UI one wins.
  const fromReactNative = await (async () => {
    const React = await import("react");
    const Modal = Object.assign((props: { children?: React.ReactNode }) => React.createElement("Modal", null, props.children), { Content: (props: { children?: React.ReactNode }) => React.createElement("ModalContent", null, props.children) });
    return { TextInput: "TextInput", Icon: "Icon", Modal, useToast: () => ({ show() {}, error() {} }) };
  })();
  const fromUi = await (() => ({
    SettingsSelect: "SettingsSelect", TextInput: "TextInput",
    SidebarRow: () => { throw new Error("SidebarRow must render inside a sidebar item"); },
  }))();
  return { ...fromReactNative, ...fromUi };
});
vi.mock("../../client/ui/wide-host-column", () => ({ useWideHostColumn() {} }));
vi.mock("../../client/tasks/cards", async () => {
  const React = await import("react");
  const { useTasksFontScale } = await import("../../client/tasks/typography");
  return {
    StatusIcon: (props: Record<string, unknown>) => React.createElement("StatusIcon", props),
    TaskCardView: (props: Record<string, unknown>) => {
      state.previews.push({ ...props, fontScale: useTasksFontScale() });
      return React.createElement("TaskCardView", props);
    },
  };
});

const React = await import("react");
await import("./helpers/quiet-renderer");
const { default: TestRenderer, act } = await import("react-test-renderer");
const { TasksSettingsPanel } = await import("../../client/tasks/settings/tasks-panel");
const { resetTasksEnabled, setTasksBoardOpener, tasksEnabled } = await import("../../client/tasks/board/enabled");
const { SETTINGS_STRINGS } = await import("../../client/i18n/settings-page-strings");
const { resetEnabledNotice } = await import("../../client/tasks/settings/use-tasks-form");
const { BoardSettingsPage } = await import("../../client/settings-page");
const { SettingRow } = await import("../../client/settings-controls");
const { TASKS_SETTINGS_STRINGS } = await import("../../client/tasks/settings/strings");
const { StyleSheet } = await import("react-native");
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Renderer = ReturnType<typeof TestRenderer.create>;
type Node = Renderer["root"];

const theme = {
  colors: {
    surface0: "#ffffff", surface1: "#f6f6f7", surface2: "#ededef", border: "#e2e2e6",
    foreground: "#18181b", foregroundMuted: "#62626b", accent: "#2563eb", accentForeground: "#ffffff",
    statusSuccess: "#1f8a5b", statusWarning: "#a36a00", statusDanger: "#d92d20",
  },
};
const tokens = {
  typography: { ui: { size: 14 }, content: { size: 14, lineHeight: 20 } },
  isDark: false, fontUi: undefined, foreground: "#18181b", foregroundMuted: "#62626b", foregroundSubtle: "#9a9aa3",
  accent: "#2563eb", accentForeground: "#ffffff", warning: "#a36a00",
  v2: { surface0: "#ffffff", surface1: "#fafafa", surface2: "#ededef", border: "#e2e2e6" },
};
const look = (compact = false) => ({ compact, tokens: tokens as never, t: SETTINGS_STRINGS.en });

function makeSettings(extra: Record<string, unknown> = {}) {
  const api = {
    status: "ready", values: DEFAULT_TASKS_SETTINGS, revision: "r1", saving: false, saveError: null,
    save: vi.fn(async () => true), reset: vi.fn(async () => true), reload: vi.fn(async () => {}),
    ...extra,
  };
  state.current = api;
  return api;
}

function panel(compact = false, side = false) {
  let renderer!: Renderer;
  act(() => {
    renderer = TestRenderer.create(React.createElement(TasksSettingsPanel, { look: look(compact), theme: theme as never, side }));
  });
  return renderer;
}

const textOf = (node: Node | string): string =>
  typeof node === "string" ? node : node.children.map((child) => textOf(child as Node | string)).join("");
const byTestID = (r: Renderer, id: string) => r.root.findAll((node) => typeof node.type === "string" && node.props.testID === id);
const byLabel = (r: Renderer, label: string) => r.root.find((node) => typeof node.type === "string" && node.props.accessibilityLabel === label);
const bySwitch = (r: Renderer, label: string) =>
  r.root.find((node) => (node.type as unknown) === "Pressable" && node.props.accessibilityRole === "switch" && node.props.accessibilityLabel === label);
const button = (r: Renderer, label: string) =>
  r.root.find((node) => (node.type as unknown) === "Pressable" && node.props.accessibilityRole === "button" && node.props.accessibilityLabel === label);
const radio = (r: Renderer, group: string, label: string) =>
  byLabel(r, group).findAll((node) => (node.type as unknown) === "Pressable" && textOf(node) === label)[0]!;
const lastSaved = (api: ReturnType<typeof makeSettings>) => (api.save.mock.calls.at(-1) as unknown as [typeof DEFAULT_TASKS_SETTINGS, string])[0];

it("does not render an empty description as a native text node", () => {
  let r!: Renderer;
  act(() => { r = TestRenderer.create(React.createElement(SettingRow, { title: "Title", description: "", look: look(true) })); });
  expect(r.root.findAll((node) => (node.type as unknown) === "View").every((node) => !node.children.includes(""))).toBe(true);
  act(() => r.unmount());
});

it("records, cancels, clears and restores the device shortcut without saving host settings", async () => {
  vi.stubGlobal("__rnMockOS", "web");
  vi.stubGlobal("navigator", { platform: "MacIntel", userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/142.0 Electron/39.0 Safari/537.36" });
  const target = new EventTarget();
  vi.stubGlobal("window", target);
  const press = (code: string, modifiers = {}) => target.dispatchEvent(Object.assign(new Event("keydown", { cancelable: true }), { code, metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, repeat: false, isComposing: false, ...modifiers }));
  let r: Renderer | undefined;
  try {
    const api = makeSettings();
    r = panel();
    const current = () => textOf(byTestID(r!, "tasks-open-shortcut")[0]!);
    expect(current()).toBe("Command + Shift + Y");
    act(() => button(r!, "Change shortcut").props.onPress());
    expect(textOf(r.root)).toContain("Escape cancels.");
    await act(async () => { press("ShiftLeft", { shiftKey: true }); press("KeyJ"); });
    expect(current()).toBe("Command + Shift + Y");
    act(() => { press("Escape"); });
    expect(button(r, "Change shortcut")).toBeTruthy();
    expect(current()).toBe("Command + Shift + Y");
    act(() => button(r!, "Change shortcut").props.onPress());
    await act(async () => { press("KeyJ", { metaKey: true, altKey: true }); });
    expect(current()).toBe("Command + Option + J");
    expect(deviceTasksStore().snapshot().values?.openShortcut).toBe("Mod+Alt+KeyJ");
    await act(async () => button(r!, "Clear shortcut").props.onPress());
    expect(current()).toBe("Not assigned");
    await act(async () => button(r!, "Restore default shortcut").props.onPress());
    expect(current()).toBe("Command + Shift + Y");
    expect(api.save).not.toHaveBeenCalled();
    act(() => button(r!, "Change shortcut").props.onPress());
    act(() => { target.dispatchEvent(new Event("blur")); });
    expect(button(r, "Change shortcut")).toBeTruthy();
    act(() => button(r!, "Change shortcut").props.onPress());
    act(() => r!.unmount());
    r = undefined;
    press("KeyJ", { metaKey: true });
    expect(deviceTasksStore().snapshot().values?.openShortcut).toBe("Mod+Shift+KeyY");
  } finally {
    act(() => r?.unmount());
    vi.unstubAllGlobals();
  }
});

it("hides keyboard settings on native phones", () => {
  makeSettings();
  const r = panel(true);
  expect(byTestID(r, "tasks-open-shortcut")).toHaveLength(0);
  act(() => r.unmount());
});

beforeEach(() => {
  state.previews = [];
  resetHostLanguageForTests({ deviceLocales: () => ["en"] });
  resetTasksEnabled();
  resetEnabledNotice();
});

describe("Tasks settings entry", () => {
  it.each([12, 21])("sizes settings chrome from UI size %i", (base) => {
    makeSettings();
    const r = panel();
    act(() => r.update(React.createElement(TasksSettingsPanel, {
      look: { ...look(), tokens: { ...tokens, typography: { ui: { size: base }, content: { size: 18 } } } as never },
      theme: theme as never, side: false,
    })));
    const styleOf = (text: string) => r.root.find((node) => (node.type as unknown) === "Text" && node.props.children === text).props.style.flat();
    expect(Object.assign({}, ...styleOf(TASKS_SETTINGS_STRINGS.en.enabled)).fontSize).toBe(base);
    expect(Object.assign({}, ...styleOf(TASKS_SETTINGS_STRINGS.en.fields.gitStatus)).fontSize).toBe(base - 1);
    act(() => r.unmount());
  });
  it.each([
    ["en", true, 390], ["en", false, 720], ["en", false, 1280],
    ["zh", true, 390], ["zh", false, 720], ["zh", false, 1280],
  ] as const)("shows board settings immediately in the host language (%s, compact=%s, width=%s)", (language, compact, width) => {
    const api = makeSettings();
    resetHostLanguageForTests({ deviceLocales: () => [language] });
    const strings = TASKS_SETTINGS_STRINGS[language];
    let r!: Renderer;
    act(() => {
      r = TestRenderer.create(React.createElement(BoardSettingsPage, {
        theme: theme as never,
        layout: { platform: "web", compact } as never,
        host: {} as never,
      }));
    });
    try {
      const root = r.root.find((node) => typeof node.type === "string" && typeof node.props.onLayout === "function");
      act(() => root.props.onLayout({ nativeEvent: { layout: { width } } }));
      const enableSwitches = () => r.root.findAll((node) => typeof node.type === "string" && node.props.accessibilityLabel === strings.enabled);
      expect(r.root.findByType(TasksSettingsPanel).props.side).toBe(!compact && width >= 960);
      expect(textOf(r.root)).not.toContain(language === "zh" ? "聊天展示" : "Chat presentation");
      expect(enableSwitches()).toHaveLength(1);
      expect(enableSwitches()[0]!.props.accessibilityRole).toBe("switch");
      expect(byTestID(r, "tasks-preview-card")).toHaveLength(1);
      expect(api.save).not.toHaveBeenCalled();
      expect(api.reset).not.toHaveBeenCalled();
    } finally {
      act(() => r.unmount());
    }
  });

  it.each([true, false])("aligns the board preview with the host settings column (compact=%s)", (compact) => {
    makeSettings();
    let r!: Renderer;
    act(() => {
      r = TestRenderer.create(React.createElement(BoardSettingsPage, {
        theme: theme as never,
        layout: { platform: "web", compact } as never,
        host: {} as never,
      }));
    });
    try {
      const flat = (node: Node) => StyleSheet.flatten(node.props.style) ?? {};
      const root = r.root.find((node) => typeof node.type === "string" && typeof node.props.onLayout === "function");
      // Touch pulls the page out by 4, so a host column padded 16 meets the
      // phone board's 12. Desktop leaves the edge to that column.
      expect(flat(root).marginHorizontal).toBe(compact ? -4 : 0);
      expect(flat(root).paddingHorizontal).toBeUndefined();
      const tasksPreview = byTestID(r, "tasks-preview-card")[0]!;
      expect(flat(tasksPreview).marginHorizontal).toBeUndefined();
    } finally {
      act(() => r.unmount());
    }
  });
});

describe("Board settings", () => {
  it.each([false, true])("starts with Overview and no saved override (compact=%s)", (compact) => {
    const api = makeSettings({ values: STOCK_SETTINGS });
    const r = panel(compact);
    expect(radio(r, "Sidebar style", "Overview").props["aria-checked"]).toBe(true);
    expect(byTestID(r, "tasks-sidebar-preview")).toHaveLength(0);
    expect(byTestID(r, "sidebar-overview")).toHaveLength(1);
    const values = deviceTasksStore().snapshot().values;
    expect(values?.sidebarOverview).toBeUndefined();
    expect(values?.sidebarCount).toBeUndefined();
    expect(api.save).not.toHaveBeenCalled();
    act(() => r.unmount());
  });

  it.each([false, true])("places sidebar settings before preview and archive control with enable (compact=%s)", async (compact) => {
    const api = makeSettings();
    const r = panel(compact);
    const host = byTestID(r, "tasks-settings-panel")[0]!;
    const content = host.children as Node[];
    const switchSection = content[0]!;
    expect(textOf(switchSection)).toContain("Show the archived lane");
    expect(textOf(content[1]!)).toContain("Sidebar style");
    expect(content[2]!.findAll((node) => typeof node.type === "string" && node.props.testID === "tasks-preview-card")).toHaveLength(1);
    expect(byLabel(r, "Show the archived lane").props["aria-checked"]).toBe(false);
    await act(async () => byLabel(r, "Show the archived lane").props.onPress());
    expect(api.save).not.toHaveBeenCalled();
    expect(deviceTasksStore().snapshot().values?.showArchived).toBe(true);
  });

  it.each([["zh", 252], ["en", 260], ["zh", 360], ["en", 390]] as const)("keeps overview labels inside the %s sidebar at %i", async (language, width) => {
    resetHostLanguageForTests({ deviceLocales: () => [language] });
    makeSettings({ values: STOCK_SETTINGS });
    const r = panel(false);
    await act(async () => deviceTasksStore().update({ showArchived: true, sidebarOverview: true }));
    const frames = await settleHostLayout(() => byTestID(r, "sidebar-overview")[0]!, { width, wrapText: true });
    const cells = ["needs_input", "running", "review", "done", "archived"].map((lane) => frames.get(byTestID(r, "sidebar-overview-" + lane)[0]!)!);
    for (const cell of cells) {
      expect(cell.left).toBeGreaterThanOrEqual(0);
      expect(cell.left + cell.width).toBeLessThanOrEqual(width);
      expect(cell.width).toBeGreaterThanOrEqual(44);
    }
    expect(new Set(cells.slice(0, 3).map((cell) => cell.top)).size).toBe(1);
    expect(cells[3]!.top).toBeGreaterThan(cells[0]!.top);
    expect(cells[4]!.top).toBe(cells[3]!.top);
    expect(cells[3]!.width).toBeGreaterThan(cells[0]!.width);
    act(() => r.unmount());
  });

  it.each([["zh", 370], ["en", 304]] as const)("centers both history actions and aligns the %s phone card insets", async (language, width) => {
    resetHostLanguageForTests({ deviceLocales: () => [language] });
    makeSettings({ values: STOCK_SETTINGS });
    const r = panel(true);
    await act(async () => deviceTasksStore().update({ showArchived: true, sidebarOverview: true }));
    const card = byTestID(r, "sidebar-overview")[0]!;
    const frames = await settleHostLayout(() => card, { width, wrapText: true });
    const frame = frames.get(card)!;
    const history = ["done", "archived"].map((lane) => byTestID(r, "sidebar-overview-" + lane)[0]!);
    for (const button of history) {
      const cell = frames.get(button)!;
      expect(cell.height).toBeGreaterThanOrEqual(44);
      for (const child of hostChildren(button)) {
        const item = frames.get(child)!;
        expect(Math.abs(item.top + item.height / 2 - cell.top - cell.height / 2)).toBeLessThanOrEqual(1);
      }
    }
    const [left, right] = history.map((button) => frames.get(button)!);
    expect(right!.left - left!.left - left!.width).toBeCloseTo(8, 0);
    expect(left!.left - frame.left).toBe(frame.left + frame.width - right!.left - right!.width);
    const bottomInset = frame.top + frame.height - left!.top - left!.height;
    const title = frames.get(byTestID(r, "sidebar-overview-total")[0]!)!;
    expect(title.top - frame.top).toBe(bottomInset);
    expect(bottomInset).toBe(13); // 12pt padding plus the card border.
    expect(frame.left).toBe(2); // Keep the existing host-facing margins.
    expect(frame.left + frame.width).toBe(width - 2);
    expect(left!.left - frame.left).toBe(bottomInset);
    expect(title.left).toBe(left!.left);
    const toggleFill = frames.get(byTestID(r, "sidebar-overview-subtasks-fill")[0]!)!;
    expect(toggleFill.left + toggleFill.width).toBeCloseTo(right!.left + right!.width, 0);
    expect(frames.get(byTestID(r, "sidebar-overview-subtasks")[0]!)!.height).toBeGreaterThanOrEqual(44);
    expect(byTestID(r, "sidebar-overview-open")).toHaveLength(0);
    act(() => r.unmount());
  });

  it("keeps the legacy settings and preview with a saved overview on an older app", async () => {
    sidebarSupport.enabled = false;
    try {
      makeSettings();
      const r = panel(false);
      await act(async () => deviceTasksStore().update({ sidebarOverview: true }));
      expect(byTestID(r, "tasks-sidebar-preview")).toHaveLength(1);
      expect(byTestID(r, "sidebar-overview")).toHaveLength(0);
      expect(textOf(r.root)).not.toContain("Sidebar style");
      act(() => r.unmount());
    } finally {
      sidebarSupport.enabled = true;
    }
  });

  it("keeps the phone sidebar style on this device and switches back to the overview", async () => {
    resetHostLanguageForTests({ deviceLocales: () => ["zh"] });
    const api = makeSettings();
    const r = panel(true);
    expect(radio(r, "侧边栏样式", "新版概览").props["aria-checked"]).toBe(true);
    await act(async () => radio(r, "侧边栏样式", "旧版计数").props.onPress());
    act(() => r.unmount());
    const next = panel(true);
    expect(radio(next, "侧边栏样式", "旧版计数").props["aria-checked"]).toBe(true);
    expect(byTestID(next, "tasks-sidebar-preview")).toHaveLength(1);
    await act(async () => radio(next, "侧边栏样式", "新版概览").props.onPress());
    expect(byTestID(next, "tasks-sidebar-preview")).toHaveLength(0);
    expect(byTestID(next, "sidebar-overview")).toHaveLength(1);
    expect(deviceTasksStore().snapshot().values?.sidebarOverview).toBe(true);
    expect(api.save).not.toHaveBeenCalled();
    act(() => next.unmount());
  });

  it("defaults to the sidebar overview and restores the old count mode when switching to Classic", async () => {
    const api = makeSettings({ values: { ...DEFAULT_TASKS_SETTINGS, sidebar: { count: "input-only" } } });
    const r = panel(false);
    expect(radio(r, "Sidebar style", "Overview").props["aria-checked"]).toBe(true);
    expect(byTestID(r, "sidebar-overview")).toHaveLength(1);
    expect(byTestID(r, "sidebar-overview-archived")).toHaveLength(0);
    await act(async () => byLabel(r, "Show the archived lane").props.onPress());
    expect(byTestID(r, "sidebar-overview-archived")).toHaveLength(1);
    expect(api.save).not.toHaveBeenCalled();
    await act(async () => radio(r, "Sidebar style", "Classic").props.onPress());
    expect(radio(r, "Sidebar style", "Classic").props["aria-checked"]).toBe(true);
    expect(deviceTasksStore().snapshot().values?.sidebarOverview).toBe(false);
    expect(byTestID(r, "tasks-sidebar-preview-needs_input")).toHaveLength(1);
    expect(byTestID(r, "tasks-sidebar-preview-running")).toHaveLength(0);
  });

  it.each([ ["all", 3], ["input-only", 1], ["none", 0] ] as const)("shows sidebar count preview for %s", async (count, expected) => {
    makeSettings({ values: { ...DEFAULT_TASKS_SETTINGS, sidebar: { count } } });
    const r = panel(false);
    await act(async () => radio(r, "Sidebar style", "Classic").props.onPress());
    const preview = byTestID(r, "tasks-sidebar-preview")[0]!;
    expect(textOf(preview)).toContain("Tasks");
    expect(preview.findAll((node) => typeof node.type === "string" && node.props.testID?.startsWith("tasks-sidebar-preview-"))).toHaveLength(expected);
    expect(preview.findAll((node) => typeof node.type === "string" && node.props.testID === "hidden-tasks-count")).toHaveLength(count === "none" ? 0 : 1);
  });

  it("defaults sidebar count to hidden on compact native, saves local overrides, and clears override on restoreDefaults (#94)", async () => {
    const api = makeSettings({ values: { ...DEFAULT_TASKS_SETTINGS, sidebar: { count: "all" } } });
    const r = panel(true);
    await act(async () => radio(r, "Sidebar style", "Classic").props.onPress());
    const preview = byTestID(r, "tasks-sidebar-preview")[0]!;
    expect(preview.findAll((node) => typeof node.type === "string" && node.props.testID?.startsWith("tasks-sidebar-preview-"))).toHaveLength(0);
    await act(async () => byLabel(r, "Waiting · Running · Review").props.onPress());
    expect(api.save).not.toHaveBeenCalled();
    expect(deviceTasksStore().snapshot().values?.sidebarCount).toBe("all");
    const updatedPreview = byTestID(r, "tasks-sidebar-preview")[0]!;
    expect(updatedPreview.findAll((node) => typeof node.type === "string" && node.props.testID?.startsWith("tasks-sidebar-preview-"))).toHaveLength(3);

    // Resetting defaults clears the local sidebarCount override and resets the host's fallback sidebar count.
    await act(async () => button(r, "Reset · Restore the Tasks defaults").props.onPress());
    await act(async () => button(r, "Confirm · Restore the Tasks defaults").props.onPress());
    expect(deviceTasksStore().snapshot().values?.sidebarCount).toBeNull();
    expect(byTestID(r, "sidebar-overview")).toHaveLength(1);
    expect(deviceTasksStore().snapshot().values?.sidebarOverview).toBe(true);
    await act(async () => radio(r, "Sidebar style", "Classic").props.onPress());
    const resetPreview = byTestID(r, "tasks-sidebar-preview")[0]!;
    expect(resetPreview.findAll((node) => typeof node.type === "string" && node.props.testID?.startsWith("tasks-sidebar-preview-"))).toHaveLength(0);
  });

  it("restores a legacy host sidebar count to the default on non-compact desktop when resetting defaults (#94)", async () => {
    const api = makeSettings({ values: { ...DEFAULT_TASKS_SETTINGS, enabled: true, sidebar: { count: "all" } } });
    const r = panel(false);
    await act(async () => button(r, "Reset · Restore the Tasks defaults").props.onPress());
    await act(async () => button(r, "Confirm · Restore the Tasks defaults").props.onPress());
    expect(api.save).toHaveBeenCalledWith(expect.objectContaining({ enabled: true, sidebar: { count: "none" } }), expect.any(String));
    expect(deviceTasksStore().snapshot().values?.sidebarCount).toBeNull();
  });
  it("opens the hidden-task example from the sidebar preview", async () => {
    makeSettings({ values: { ...DEFAULT_TASKS_SETTINGS, sidebar: { count: "all" } } });
    const r = panel(false);
    await act(async () => radio(r, "Sidebar style", "Classic").props.onPress());
    const button = byTestID(r, "hidden-tasks-count")[0]!;
    expect(button.props.accessibilityLabel).toBe("1 hidden task");
    act(() => button.props.onPress());
    const shown = r.root.findAll((node) => typeof node.type === "string" && node.props.card?.id === "example");
    expect(shown).toHaveLength(1);
    expect(shown[0]!.props.card.location.workspaceTitle).toBe("Example workspace");
    expect(shown[0]!.props.card.provider).toBe("claude");
    expect(shown[0]!.props.card.thinkingLabel).toBe("High");
    expect(shown[0]!.props.fields.provider).toBe(true);
    expect(shown[0]!.props.fields.thinking).toBe(true);
    // The preview has no board to clear, so the dialog offers no clear action there.
    expect(r.root.findAll((node) => node.props.testID === "hidden-tasks-clear-filters")).toHaveLength(0);
  });

  it("shows only the hidden count in the web hover hint", async () => {
    makeSettings({ values: { ...DEFAULT_TASKS_SETTINGS, sidebar: { count: "all" } } });
    const setAttribute = vi.fn();
    (globalThis as { __rnMockOS?: string }).__rnMockOS = "web";
    let r!: Renderer;
    try {
      act(() => {
        r = TestRenderer.create(React.createElement(TasksSettingsPanel, { look: look(), theme: theme as never, side: false }), {
          createNodeMock: (element) => (element.props as { testID?: string }).testID === "hidden-tasks-count" ? { setAttribute } : null,
        });
      });
      await act(async () => radio(r, "Sidebar style", "Classic").props.onPress());
      expect(setAttribute).toHaveBeenCalledWith("title", "1 hidden task");
    } finally {
      act(() => r?.unmount());
      delete (globalThis as { __rnMockOS?: string }).__rnMockOS;
    }
  });

  it("keeps phone tabs scrollable and switches the preview lane", () => {
    makeSettings();
    const r = panel(true);
    const scroll = byTestID(r, "tasks-preview-tabs-scroll")[0]!;
    expect(scroll.props.horizontal).toBe(true);
    const tabs = scroll.findAll((node) => (node.type as unknown) === "Pressable" && node.props.accessibilityRole === "tab");
    expect(tabs).toHaveLength(4);
    act(() => tabs[1]!.props.onPress());
    expect(byTestID(r, "tasks-preview-lane-running")).toHaveLength(1);
  });

  it("shows subtasks by default, and its switch saves hidden subtasks once turned off", async () => {
    const api = makeSettings();
    const r = panel(false);
    expect(bySwitch(r, "Show subtasks").props["aria-checked"]).toBe(true);
    await act(async () => bySwitch(r, "Show subtasks").props.onPress());
    expect(api.save).not.toHaveBeenCalled();
    expect(deviceTasksStore().snapshot().values?.hideSubtasks).toBe(true);
  });

  it("turns off the groups with no active tasks from the board options, on by default", async () => {
    const api = makeSettings();
    const r = panel(false);
    expect(byLabel(r, "Show all").props["aria-checked"]).toBe(true);
    await act(async () => byLabel(r, "Show all").props.onPress());
    expect(api.save).not.toHaveBeenCalled();
    expect(deviceTasksStore().snapshot().values?.showEmptyGroups).toBe(false);
  });

  it.each([
    ["en", false], ["en", true], ["zh", false], ["zh", true],
  ] as const)("merges the intro and enable switch into one card (%s, compact=%s)", (language, compact) => {
    makeSettings();
    resetHostLanguageForTests({ deviceLocales: () => [language] });
    let r!: Renderer;
    act(() => {
      r = TestRenderer.create(React.createElement(BoardSettingsPage, {
        theme: theme as never,
        layout: { platform: "web", compact } as never,
        host: {} as never,
      }));
    });
    const strings = TASKS_SETTINGS_STRINGS[language];
    const intro = SETTINGS_STRINGS[language].pageIntro;
    const textNodes = r.root.findAll((node) => (node.type as unknown) === "Text");
    expect(textNodes.filter((node) => textOf(node).includes(intro))).toHaveLength(1);
    expect(textNodes.some((node) => textOf(node) === `${strings.enabledHint}\n${intro}`)).toBe(true);
    expect(byLabel(r, strings.enabled).props.accessibilityRole).toBe("switch");
    expect(byTestID(r, "tasks-preview-card")).toHaveLength(1);
    act(() => r.unmount());
  });

  it("picking a preset writes every switch", async () => {
    const api = makeSettings();
    const r = panel();
    await act(async () => radio(r, "Card density", "Full").props.onPress());
    expect(api.save).toHaveBeenCalledWith(applyDensity(DEFAULT_TASKS_SETTINGS, "full"), "r1");
  });

  it("offers Custom only once the switches are hand-edited, and picking it writes nothing", async () => {
    const api = makeSettings();
    const r = panel();
    expect(byLabel(r, "Card density").findAll((node) => textOf(node) === "Custom")).toHaveLength(0);
    act(() => r.unmount());
    const custom = { ...DEFAULT_TASKS_SETTINGS, density: "custom" as const };
    makeSettings({ values: custom, save: api.save });
    const again = panel();
    await act(async () => radio(again, "Card density", "Custom").props.onPress());
    expect(api.save).not.toHaveBeenCalled();
  });

  it("the lane width saves narrow, default or wide and keeps the other board options", async () => {
    const api = makeSettings();
    const r = panel();
    expect(textOf(r.root)).toContain("Phones show one lane at a time.");
    await act(async () => radio(r, "Lane width", "Wide").props.onPress());
    expect(api.save).not.toHaveBeenCalled();
    expect(deviceTasksStore().snapshot().values?.laneWidth).toBe("wide");
  });

  it("saves title line limits on this device and updates the preview immediately", async () => {
    const api = makeSettings();
    const r = panel();
    expect(byLabel(r, "Title lines").props.accessibilityRole).toBe("radiogroup");
    expect(radio(r, "Title lines", "2").props["aria-checked"]).toBe(true);
    expect(state.previews.some((preview) => preview.titleLines === 2)).toBe(true);
    await act(async () => radio(r, "Title lines", "4").props.onPress());
    expect(deviceTasksStore().snapshot().values?.titleLines).toBe("4");
    expect(api.save).not.toHaveBeenCalled();
    expect(state.previews.some((preview) => preview.titleLines === 4)).toBe(true);
    await act(async () => radio(r, "Title lines", "All").props.onPress());
    expect(deviceTasksStore().snapshot().values?.titleLines).toBe("all");
    expect(state.previews.some((preview) => preview.titleLines === null)).toBe(true);
    act(() => r.unmount());
  });

  it("shows local changes from another surface and ignores later host layout values", async () => {
    const api = makeSettings();
    const r = panel();
    await act(async () => deviceTasksStore().update({ showArchived: true, hideSubtasks: true, showEmptyGroups: false, laneWidth: "wide" }));
    expect(byLabel(r, "Show the archived lane").props["aria-checked"]).toBe(true);
    expect(bySwitch(r, "Show subtasks").props["aria-checked"]).toBe(false);
    expect(byLabel(r, "Show all").props["aria-checked"]).toBe(false);
    makeSettings({ values: { ...DEFAULT_TASKS_SETTINGS }, save: api.save });
    act(() => r.update(React.createElement(TasksSettingsPanel, { look: look(), theme: theme as never, side: false })));
    expect(byLabel(r, "Show the archived lane").props["aria-checked"]).toBe(true);
    expect(bySwitch(r, "Show subtasks").props["aria-checked"]).toBe(false);
    expect(api.save).not.toHaveBeenCalled();
    await act(async () => byLabel(r, "Git status").props.onPress());
    expect(lastSaved(api).board).toEqual(DEFAULT_TASKS_SETTINGS.board);
    expect(deviceTasksStore().snapshot().values?.laneWidth).toBe("wide");
    act(() => r.unmount());
  });

  it("saves the plan chip independently and changes density", async () => {
    const api = makeSettings();
    const r = panel();
    expect(byTestID(r, "tasks-field-preview")).toHaveLength(1);
    await act(async () => byLabel(r, "Plan capsule").props.onPress());
    expect(lastSaved(api).card.plan).toBe(false);
    expect(lastSaved(api).density).toBe("custom");
    act(() => r.unmount());
  });

  it("a field chip flips its field and makes the density custom", async () => {
    const api = makeSettings();
    const r = panel();
    const chip = byLabel(r, "Git status");
    expect(chip.props.accessibilityState).toEqual({ checked: false });
    await act(async () => chip.props.onPress());
    const saved = lastSaved(api);
    expect(saved.card.gitStatus).toBe(true);
    expect(saved.density).toBe("custom");
  });

  it("the preview draws every sample card with the switches being edited", () => {
    const values = { ...DEFAULT_TASKS_SETTINGS, card: { ...DEFAULT_TASKS_SETTINGS.card, branch: false } };
    makeSettings({ values });
    panel();
    expect(state.previews.length).toBeGreaterThan(0);
    for (const shown of state.previews) expect(shown.fields).toEqual(effectiveCard(values, false));
    expect((state.previews.at(-1)!.fields as { branch: boolean }).branch).toBe(false);
  });

  it.each([14, 21])("provides the board's font scale to settings preview cards at UI base %i", (base) => {
    makeSettings();
    let r!: Renderer;
    act(() => {
      r = TestRenderer.create(React.createElement(TasksSettingsPanel, {
        look: look(),
        theme: { ...theme, typography: { fontSize: { ui: base } } } as never,
        side: false,
      }));
    });
    expect(state.previews.length).toBeGreaterThan(0);
    expect(state.previews.every((card) => card.fontScale === base / 14)).toBe(true);
    act(() => r.unmount());
  });

  it("uses the phone's minimal card on a phone when asked", () => {
    const values = { ...DEFAULT_TASKS_SETTINGS, mobile: { compactCards: true } };
    makeSettings({ values });
    panel(true);
    const phoneCard = state.previews.findLast((card) => card.compact === true)!;
    expect(phoneCard.fields).toEqual(effectiveCard(values, true));
    expect(phoneCard.compact).toBe(true);
  });

  it("on a desktop page, draws the board as a phone does when the preview's device switch says so", () => {
    const values = { ...DEFAULT_TASKS_SETTINGS, mobile: { compactCards: true } };
    makeSettings({ values });
    const r = panel();
    expect(byTestID(r, "tasks-preview-phone")).toHaveLength(0);
    expect(state.previews.at(-1)!.compact).toBe(false);
    act(() => radio(r, "Preview for", "Mobile").props.onPress());
    expect(byTestID(r, "tasks-preview-phone")).toHaveLength(1);
    expect(byTestID(r, "tasks-preview-tabs")).toHaveLength(1);
    expect(state.previews.at(-1)!.compact).toBe(true);
    expect(state.previews.at(-1)!.fields).toEqual(effectiveCard(values, true));
    act(() => radio(r, "Preview for", "Desktop").props.onPress());
    expect(byTestID(r, "tasks-preview-phone")).toHaveLength(0);
    expect(state.previews.at(-1)!.compact).toBe(false);
    // A phone page has no switch: its preview is the phone's already.
    const phone = panel(true);
    expect(phone.root.findAll((node) => typeof node.type === "string" && node.props.accessibilityLabel === "Preview for")).toHaveLength(0);
  });

  it("the switch saves enabled, tells where the entry went, and opens the board", async () => {
    const api = makeSettings();
    const open = vi.fn();
    setTasksBoardOpener(open);
    const r = panel();
    const toggle = byLabel(r, "Enable the Tasks board");
    expect(toggle.props.accessibilityRole).toBe("switch");
    expect(toggle.props["aria-checked"]).toBe(false);
    expect(byTestID(r, "tasks-enabled-notice")).toHaveLength(0);
    await act(async () => toggle.props.onPress());
    expect(lastSaved(api)).toEqual({ ...DEFAULT_TASKS_SETTINGS, enabled: true });
    // The host's record answers with the saved value.
    makeSettings({ values: { ...DEFAULT_TASKS_SETTINGS, enabled: true }, save: api.save });
    act(() => r.update(React.createElement(TasksSettingsPanel, { look: look(), theme: theme as never, side: false })));
    // The store the sidebar entry follows is on.
    expect(tasksEnabled()).toBe(true);
    const notice = byTestID(r, "tasks-enabled-notice")[0]!;
    expect(textOf(notice)).toContain("Tasks is now at the top of the sidebar.");
    // Reopening the Tasks tab mounts a fresh form: the notice holds.
    act(() => r.unmount());
    const other = panel();
    expect(byTestID(other, "tasks-enabled-notice")).toHaveLength(1);
    act(() => button(other, "Open board").props.onPress());
    expect(open).toHaveBeenCalledTimes(1);
    // Opened: the notice has done its job.
    expect(byTestID(other, "tasks-enabled-notice")).toHaveLength(0);
  });

  it("an entry that was on already says nothing about where it appeared", () => {
    makeSettings({ values: { ...DEFAULT_TASKS_SETTINGS, enabled: true } });
    const r = panel();
    expect(byTestID(r, "tasks-enabled-notice")).toHaveLength(0);
    expect(tasksEnabled()).toBe(true);
  });

  it("ignores a second edit while the first saves", async () => {
    const api = makeSettings({ saving: true });
    const r = panel();
    await act(async () => byLabel(r, "Git status").props.onPress());
    expect(api.save).not.toHaveBeenCalled();
  });

  it("reset asks first, then keeps the board on", async () => {
    const api = makeSettings({ values: { ...applyDensity(DEFAULT_TASKS_SETTINGS, "full"), enabled: true } });
    const r = panel();
    await act(async () => button(r, "Reset · Restore the Tasks defaults").props.onPress());
    expect(api.save).not.toHaveBeenCalled();
    expect(textOf(r.root)).toContain("This restores card, board and sidebar options to their defaults.");
    await act(async () => button(r, "Confirm · Restore the Tasks defaults").props.onPress());
    expect(api.reset).not.toHaveBeenCalled();
    expect(lastSaved(api)).toEqual({ ...STOCK_SETTINGS, board: { ...STOCK_SETTINGS.board, showArchived: false }, enabled: true });
    expect(deviceTasksStore().snapshot().values).toMatchObject({ showArchived: true, hideSubtasks: false, laneWidth: "default", showEmptyGroups: true });
  });

  it("the armed reset can be cancelled", async () => {
    const api = makeSettings();
    const r = panel();
    await act(async () => button(r, "Reset · Restore the Tasks defaults").props.onPress());
    await act(async () => button(r, "Cancel · Restore the Tasks defaults").props.onPress());
    expect(r.root.findAll((node) => node.props.accessibilityLabel === "Confirm · Restore the Tasks defaults")).toHaveLength(0);
    expect(api.save).not.toHaveBeenCalled();
  });

  it("an invalid record offers a reset and no options", async () => {
    const api = makeSettings({ status: "invalid", error: "bad", revision: "r9", values: undefined });
    const r = panel();
    expect(byTestID(r, "tasks-board-preview")).toHaveLength(0);
    expect(textOf(r.root)).toContain("The saved Tasks settings are unusable: bad");
    await act(async () => button(r, "Reset · Restore the Tasks defaults").props.onPress());
    await act(async () => button(r, "Confirm · Restore the Tasks defaults").props.onPress());
    expect(api.reset).toHaveBeenCalledTimes(1);
  });

  it("a refused save reloads and says so", async () => {
    const api = makeSettings({ save: vi.fn(async () => false) });
    const r = panel();
    await act(async () => byLabel(r, "Git status").props.onPress());
    expect(api.reload).toHaveBeenCalled();
    expect(textOf(r.root)).toContain("reloaded the latest");
  });

  it("wide, keeps the option columns below the preview", () => {
    makeSettings();
    const r = panel(false, true);
    const host = r.root.find((node) => node.props.testID === "tasks-settings-panel");
    const columns = host.findAll((node) => (node.type as unknown) === "View" && node.props.style?.flexDirection === "row" && node.props.style?.gap === 24);
    expect(columns.length).toBeGreaterThan(0);
  });
});

it.each(["Mod+Alt+KeyJ", null])("keeps the device shortcut %s until the user chooses Paseo", async (openShortcut) => {
  vi.stubGlobal("__rnMockOS", "web");
  const { setHostShortcuts } = await import("../../client/tasks/open-shortcut");
  setHostShortcuts(true);
  const api = makeSettings();
  const r = panel();
  try {
    await act(async () => deviceTasksStore().update({ openShortcut }));
    expect(byTestID(r, "tasks-open-shortcut")).toHaveLength(1);
    expect(deviceTasksStore().current()?.openShortcut).toBe(openShortcut);
    await act(async () => button(r, "Manage in Paseo").props.onPress());
    expect(textOf(r.root)).toContain("Settings → Shortcuts");
    expect(byTestID(r, "tasks-open-shortcut")).toHaveLength(0);
    expect(api.save).not.toHaveBeenCalled();
  } finally {
    act(() => r.unmount());
    setHostShortcuts(false);
    vi.unstubAllGlobals();
  }
});
