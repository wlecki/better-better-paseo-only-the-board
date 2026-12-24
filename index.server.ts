import { homedir } from "node:os";
import type { PluginServerContext } from "@getpaseo/plugin/server";
import { MARK_BITMAPS } from "./server/mark-bitmaps";
import { registerTasksServer } from "./server/tasks/register";
import { registerTurnUsageServer } from "./server/turn-usage";
import { homeDirectoryRpc } from "./shared/file-rpc";
import { markBitmapsRpc } from "./shared/mark-rpc";

export default function contribute(server: PluginServerContext) {
  const stop = registerTasksServer(server);
  registerTurnUsageServer(server);
  server.handle(homeDirectoryRpc, () => ({ home: homedir() }));
  server.handle(markBitmapsRpc, async ({ ids }) => {
    const bitmaps: Record<string, string> = {};
    for (const id of ids) {
      const uri = Object.hasOwn(MARK_BITMAPS, id) ? MARK_BITMAPS[id] : undefined;
      if (uri) bitmaps[id] = uri;
    }
    return { bitmaps };
  });
  return stop;
}
