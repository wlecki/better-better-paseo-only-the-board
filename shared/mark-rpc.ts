import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";

// Keep provider icons off the reconnect path. Cards request them by ID as needed.
export const markBitmapsRpc = defineRpc({
  // The host accepts lower-case, dotted RPC names only.
  name: "marks.bitmaps",
  input: z.object({ ids: z.array(z.string()) }),
  output: z.object({ bitmaps: z.record(z.string(), z.string()) }),
});
