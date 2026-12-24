import type { PluginClientContext } from "@getpaseo/plugin/client";
import { setMarkLoader } from "./client/components/marks";
import { contributeSettingsScreen } from "./client/settings-screen";
import { contributeTasks } from "./client/tasks/contribute";
import { markBitmapsRpc } from "./shared/mark-rpc";

export default function contribute(client: PluginClientContext) {
  setMarkLoader((ids) => client.rpc(markBitmapsRpc, { ids }).then((result) => result.bitmaps));
  const removeSettings = contributeSettingsScreen(client);
  const removeTasks = contributeTasks(client);

  return () => {
    removeTasks();
    removeSettings();
    setMarkLoader(null);
  };
}
