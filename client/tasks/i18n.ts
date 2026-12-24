import { type SettingsLanguage } from "../i18n/settings-strings";
import { deviceLocales, hostLanguageSetting, pickHostLanguage, resetHostLanguageForTests, useHostLanguageVersion } from "../i18n/host-language";

export type TasksLanguage = SettingsLanguage;

/** The host's language as the board draws it. Pure over its inputs, for tests. */
export function hostLanguage(
  setting: unknown = hostLanguageSetting(),
  locale: readonly string[] | string | null = deviceLocales(),
): TasksLanguage {
  return pickHostLanguage(setting, locale);
}

let current: TasksLanguage | null = null;
const changeListeners = new Set<() => void>();

/**
 * The language now, outside React (registration titles). A change noticed
 * here is announced to `onTasksLanguageChange` on the next microtask, never
 * during a render.
 */
export function resolveTasksLanguage(): TasksLanguage {
  const next = hostLanguage();
  if (current !== null && next !== current) {
    void Promise.resolve().then(() => {
      for (const listener of [...changeListeners]) listener();
    });
  }
  current = next;
  return next;
}

/** Called after the language changed; registers no DOM listener of its own. */
export function onTasksLanguageChange(listener: () => void): () => void {
  changeListeners.add(listener);
  return () => {
    changeListeners.delete(listener);
  };
}

export function useTasksLanguage(): TasksLanguage {
  useHostLanguageVersion();
  return resolveTasksLanguage();
}

/** Tests only. */
export function resetTasksLanguage(): void {
  current = null;
  changeListeners.clear();
  resetHostLanguageForTests();
}
