import type { PluginClientContext } from "@getpaseo/plugin/client";
import { Platform } from "react-native";
import { settingsRpc } from "@getpaseo/plugin";
import { TASKS_SETTINGS, tasksSettingsSchema } from "../../shared/tasks-settings";
import {
  setTasksBoardOpener,
  setTasksEnabled,
  setTasksSettingsOpener,
  setTasksStartupRead,
  subscribeTasksEnabled,
  tasksEnabled,
} from "./board/enabled";
import { encodeBoardParams, lastBoardParams } from "./board/params";
import { BOARD_STRINGS } from "./board/strings";
import { registerBoardNavigation } from "./board/navigation-shortcuts";
import { subscribeHostLanguage } from "../i18n/host-language";
import { onTasksLanguageChange, resolveTasksLanguage } from "./i18n";
import { SETTINGS_SCREEN_ID } from "../settings-tab";
import {
  TasksBoardScreen,
  TasksSidebarEntry,
  cancelChunkLater,
  chunkNow,
  requestChunk,
  requestChunkLater,
  setChunkClient,
  subscribeChunk,
} from "./chunk/load";
import { deviceTasksStore } from "./device-preferences";
import { deviceBoardPreferences } from "./device-store";
import { bindTasksShortcut, setHostShortcuts, usesHostShortcut } from "./open-shortcut";

/** The board's screen id; `openScreen({ screenId: TASKS_SCREEN_ID })` opens it. */
export const TASKS_SCREEN_ID = "tasks";

const KEYWORDS = ["tasks", "board", "kanban", "agents", "看板", "任务"];

/** The board with the filters it was last shown with. */
const boardRoute = () => ({ screenId: TASKS_SCREEN_ID, params: encodeBoardParams(lastBoardParams()) });

// Keep the screen registered so a saved route still offers a way to turn the board on.
export function contributeTasks(client: PluginClientContext): () => void {
  let live = true;
  // The board's code comes in a chunk (`chunk/entry.ts`): here at once in a
  // checkout, or after a reconnect; otherwise fetched when someone opens the
  // board, or after startup for the sidebar row. Its data layer reads from
  // this host's plugin server once it is here.
  setChunkClient(client);
  let stopData: (() => void) | null = null;
  const startData = () => {
    const chunk = chunkNow();
    if (live && chunk && !stopData) stopData = chunk.startTasksData(client);
  };
  const unsubscribeChunk = subscribeChunk(startData);
  startData();
  let language = resolveTasksLanguage();

  // The pinned SDK predates the host's action registry.
  type OpenContext = Pick<PluginClientContext, "openScreen">;
  type Remove = () => void;
  const actions = client as PluginClientContext & {
    addAction?(item: { id: string; title: string; icon?: string; context: "global"; run?(context: OpenContext): void }): Remove;
    addKeybinding?(item: { action: string; combo: string; when?: { scope: string } }): Remove;
    addCommandCenterItem(item: { id: string; action: string; keywords: string[] }): Remove;
  };
  const native = Platform.OS === "web" && typeof actions.addAction === "function" && typeof actions.addKeybinding === "function";
  setHostShortcuts(native);
  const open = (context: OpenContext) => {
    const chunk = chunkNow();
    if (chunk) chunk.prefetchBoardFromCommand();
    else requestChunk();
    context.openScreen(boardRoute());
  };
  const registerCommands = (useHost: boolean) => {
    const command = { id: "open-tasks", keywords: KEYWORDS };
    const label = { title: BOARD_STRINGS[language].openBoard, icon: "SquareKanban", context: "global" as const };
    if (useHost) {
      const action = "tasks.open";
      const removeAction = actions.addAction!({ ...label, id: action, run: open });
      const removeBinding = actions.addKeybinding!({ action, combo: "Mod+Shift+Y" });
      const removeCommand = actions.addCommandCenterItem({ ...command, action });
      return () => { removeCommand(); removeBinding(); removeAction(); };
    }
    const unbind = bindTasksShortcut(deviceTasksStore, () => {
      requestChunk();
      client.openScreen(boardRoute());
    });
    const removeCommand = client.addCommandCenterItem({ ...command, ...label, onSelect: open });
    return () => { unbind(); void removeCommand(); };
  };
  const registerBoard = () => {
    const removeSidebar = client.addSidebarHeaderItem({ id: "tasks", title: BOARD_STRINGS[language].name, Component: TasksSidebarEntry });
    const removeNavigation = registerBoardNavigation(actions, language);
    const store = native ? deviceTasksStore() : null;
    let useHost = usesHostShortcut(store?.current()?.openShortcut);
    let removeCommands = registerCommands(useHost);
    const unsubscribe = store?.subscribe(() => {
      const next = usesHostShortcut(store.current()?.openShortcut);
      if (next === useHost) return;
      removeCommands();
      useHost = next;
      removeCommands = registerCommands(next);
    });
    return () => {
      unsubscribe?.();
      removeNavigation?.();
      removeCommands();
      void removeSidebar();
    };
  };

  // The screen stays registered whatever the setting: the host resolves a
  // board route (a reload, a restored tab, a link) once, before the startup
  // read could register it, and a registration costs nothing until the screen
  // is open. Its title is a function, so it follows the language in place.
  // `safeAreaBottom: false` lets the board paint its lane tint to the screen
  // edge on mobile hosts that support it, clearing `safeAreaInsets.bottom`
  // inside scrollable lists and floating controls instead.
  const removeScreen = (
    client.addScreen as (contribution: Parameters<PluginClientContext["addScreen"]>[0] & { safeAreaBottom?: boolean }) => ReturnType<PluginClientContext["addScreen"]>
  )({
    id: TASKS_SCREEN_ID,
    title: () => BOARD_STRINGS[resolveTasksLanguage()].name,
    Component: TasksBoardScreen,
    safeAreaBottom: false,
  });
  setTasksSettingsOpener(() => {
    client.openSettings(SETTINGS_SCREEN_ID);
  });
  // The settings page's "Open board", once the switch is on.
  setTasksBoardOpener(() => client.openScreen(boardRoute()));
  let removeBoard: (() => void) | null = null;
  const applyEnabled = () => {
    const on = live && tasksEnabled() === true;
    if (on && !removeBoard) {
      removeBoard = registerBoard();
      // Warm the board after startup so opening it can reuse the code.
      requestChunkLater();
    } else if (!on && removeBoard) {
      removeBoard();
      removeBoard = null;
      cancelChunkLater();
      // No warm subscription outlives the entry points.
      chunkNow()?.releaseBoardPrefetch();
    }
  };
  const relabel = () => {
    const next = resolveTasksLanguage();
    if (!live || next === language) return;
    language = next;
    if (removeBoard) {
      removeBoard();
      removeBoard = registerBoard();
    }
  };
  const unsubscribeEnabled = subscribeTasksEnabled(applyEnabled);
  const unsubscribeLanguage = onTasksLanguageChange(relabel);
  // On iOS and Android the host's language arrives from AsyncStorage after
  // this first look, with or without a Tasks component mounted.
  const unsubscribeHostLanguage = subscribeHostLanguage(relabel);
  applyEnabled();

  // One read at startup; afterwards the settings page and the board's own
  // settings readers keep the store in step.
  // A board screen opened meanwhile (a link, a reload) waits for this one
  // instead of reading again.
  setTasksStartupRead("pending");
  void Promise.resolve()
    .then(() => client.rpc(settingsRpc(TASKS_SETTINGS.id).read, {}))
    .then((result) => {
      if (!live) return;
      if (result?.status !== "ready") return setTasksStartupRead("failed");
      const parsed = tasksSettingsSchema.safeParse(result.values);
      if (parsed.success && Platform.OS === "web") deviceTasksStore().load(deviceBoardPreferences(parsed.data.board));
      if (tasksEnabled() === null) {
        setTasksEnabled(parsed.success && parsed.data.enabled);
      }
      setTasksStartupRead("done");
    })
    .catch(() => {
      if (live) setTasksStartupRead("failed");
    });

  return () => {
    live = false;
    unsubscribeEnabled();
    unsubscribeLanguage();
    unsubscribeHostLanguage();
    removeBoard?.();
    setHostShortcuts(false);
    removeBoard = null;
    chunkNow()?.releaseBoardPrefetch();
    void removeScreen();
    setTasksSettingsOpener(null);
    setTasksBoardOpener(null);
    unsubscribeChunk();
    stopData?.();
    stopData = null;
    setChunkClient(null);
  };
}
