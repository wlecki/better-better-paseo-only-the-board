import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";

export const turnTokensSchema = z.object({
  inputTokens: z.number().optional(),
  cachedInputTokens: z.number().optional(),
  outputTokens: z.number().optional(),
});

export const lastTurnSchema = z.object({
  agentId: z.string(),
  startedAt: z.number().optional(),
  endedAt: z.number(),
  /** Token counts from this turn. Earlier turns are never used here. */
  tokens: turnTokensSchema.optional(),
  /** Daemon failure or a provider error returned as a reply. */
  error: z.string().optional(),
  /**
   * The cost the latest turn that reported one ended on. Claude's context
   * updates while it works replace the agent's usage on the daemon and drop
   * the cost, so a running agent has none of its own.
   */
  totalCostUsd: z.number().optional(),
});
export type LastTurn = z.output<typeof lastTurnSchema>;

/**
 * Each agent's latest recorded turn, for the Tasks board's "last turn" time
 * and token counts, plus the latest reported cost.
 * The agent's `updatedAt` moves whenever the daemon touches it (a resume, a
 * mode change), so it cannot say when a turn ended. Agents without a record
 * are left out.
 */
export const lastTurnsRpc = defineRpc({
  name: "turns.last",
  input: z.object({ agentIds: z.array(z.string().min(1)).max(200) }),
  output: z.object({ turns: z.array(lastTurnSchema) }),
});
