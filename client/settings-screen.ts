import type { PluginClientContext } from "@getpaseo/plugin/client";
import { SETTINGS_SCREEN_TITLES } from "./i18n/settings-strings";
import { subscribeHostLanguage } from "./i18n/host-language";
import { BoardSettingsPage } from "./tasks/chunk/load";
import { SETTINGS_SCREEN_ID } from "./settings-tab";
import { onTasksLanguageChange, resolveTasksLanguage } from "./tasks/i18n";

// Paseo reads the title on registration. Register again when the host language changes.
export function contributeSettingsScreen(client: PluginClientContext): () => void {
  let live = true;
  let language = resolveTasksLanguage();
  const register = () => {
    const remove = client.addSettingsScreen({
      id: SETTINGS_SCREEN_ID,
      title: SETTINGS_SCREEN_TITLES[language],
      icon: "Blocks",
      Component: BoardSettingsPage,
    });
    return () => void remove();
  };
  let remove = register();
  const relabel = () => {
    const next = resolveTasksLanguage();
    if (!live || next === language) return;
    language = next;
    remove();
    remove = register();
  };
  const unsubscribeLanguage = onTasksLanguageChange(relabel);
  // iOS and Android learn the host's language from AsyncStorage after this first look.
  const unsubscribeHostLanguage = subscribeHostLanguage(relabel);
  return () => {
    live = false;
    unsubscribeLanguage();
    unsubscribeHostLanguage();
    remove();
  };
}
