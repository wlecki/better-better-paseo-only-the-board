import { beforeEach } from "vitest";

// The board carries its cards, settings and session on the JS global
// (`client/tasks/board/carry.ts`), which outlives a test: every test starts
// without them. The key is spelled out so no test file loads the client graph
// before its own mocks.
beforeEach(() => {
  const holder = globalThis as Record<string, unknown>;
  delete holder.__onlyTheBoardTasksCarry;
  delete holder.__onlyTheBoardDeviceTasksV1;
  delete holder.__onlyTheBoardDeviceTasksV2;
  delete holder.__onlyTheBoardDeviceTasksV3;
  for (const key of Object.keys(holder)) {
    if (key.startsWith("__onlyTheBoardDeviceTasks_r") || key.startsWith("__onlyTheBoardDeviceSettings_r")) delete holder[key];
  }
  let stored: string | null = null;
  holder.__onlyTheBoardDeviceTasksStorageForTests = { read: () => stored, write: (value: string) => { stored = value; } };
});
