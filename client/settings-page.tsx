import React, { useMemo, useRef, useState } from "react";
import { Platform, View } from "react-native";
import type { PluginSurfaceProps } from "@getpaseo/plugin/client";
import { buildThemeTokens, space } from "./components/theme-tokens";
import { SETTINGS_STRINGS } from "./i18n/settings-page-strings";
import { useTasksLanguage } from "./tasks/i18n";
import { TasksSettingsPanel } from "./tasks/settings/tasks-panel";
import { useHostAppearance } from "./ui/tokens/host-appearance-shim";
import { needsHostAppearance } from "./ui/tokens/typography";
import { useWideHostColumn } from "./ui/wide-host-column";

export function BoardSettingsPage({ theme, layout, host }: PluginSurfaceProps) {
  const t = SETTINGS_STRINGS[useTasksLanguage()];
  const platform = layout?.platform ?? (Platform.OS === "ios" || Platform.OS === "android" ? Platform.OS : "web");
  const compact = layout?.compact ?? platform !== "web";
  const appearance = useHostAppearance(needsHostAppearance(theme, platform), theme);
  const tokens = useMemo(
    () => buildThemeTokens(theme.colors, { platform, theme, appearance }),
    [theme, platform, appearance],
  );
  const look = useMemo(() => ({ tokens, compact, t }), [tokens, compact, t]);
  const root = useRef<View>(null);
  useWideHostColumn(root, !compact && platform === "web");
  const [width, setWidth] = useState(0);

  return (
    <View
      ref={root}
      onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
      style={{ alignSelf: "stretch", paddingVertical: space.lg, marginHorizontal: compact ? -space.xs : 0 }}
    >
      <TasksSettingsPanel look={look} theme={theme} side={!compact && width >= 960} hostId={host?.id} layout={{ compact, platform }} />
    </View>
  );
}
