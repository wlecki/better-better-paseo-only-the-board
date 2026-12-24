import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";

export const homeDirectoryRpc = defineRpc({
  name: "file.home",
  input: z.object({}),
  output: z.object({ home: z.string() }),
});
