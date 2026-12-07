import { defineRpcContract, type BbPluginApi } from "@get-bb/plugin-sdk";
import { z } from "zod";

const period = z.object({
  label: z.string(),
  kind: z.string().nullable(),
  used: z.number(),
  resetsAt: z.string().nullable(),
});
const provider = z.object({
  status: z.string(),
  plan: z.string().nullable(),
  windows: z.array(period),
});
const snapshot = z.object({
  providers: z.object({ codex: provider, "claude-code": provider }),
  readAt: z.number(),
});
export type Snapshot = z.infer<typeof snapshot>;
export type Quota = z.infer<typeof provider>;
export const contract = defineRpcContract({
  limits: { input: z.null(), output: snapshot },
});

export default function quotaRings(bb: BbPluginApi) {
  let cached: Snapshot | undefined;
  let pending: Promise<Snapshot> | undefined;
  async function read(): Promise<Snapshot> {
    const all = await bb.sdk.system.usageLimits({ refresh: true });
    function select(id: string): Quota {
      const usage = all[id];
      if (usage?.status !== "ok")
        return {
          status: usage?.status ?? "unavailable",
          plan: null,
          windows: [],
        };
      return {
        status: "ok",
        plan: usage.planLabel,
        windows: usage.windows
          .filter((w) => Number.isFinite(w.usedPercent))
          .map((w) => ({
            label: w.label,
            kind: typeof w.kind === "string" ? w.kind : null,
            used: Math.min(100, Math.max(0, w.usedPercent)),
            resetsAt: w.resetsAt,
          })),
      };
    }
    cached = {
      providers: {
        codex: select("codex"),
        "claude-code": select("claude-code"),
      },
      readAt: Date.now(),
    };
    return cached;
  }
  bb.rpc.register(contract, {
    limits: async () => {
      if (cached && Date.now() - cached.readAt < 60_000) return cached;
      pending ??= read().finally(() => {
        pending = undefined;
      });
      return pending;
    },
  });
}
