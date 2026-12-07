import { defineRpcContract, type BbPluginApi } from "@get-bb/plugin-sdk";
import { z } from "zod";

const entry = z.object({
  id: z.string(),
  name: z.string(),
  version: z.string().nullable(),
  description: z.string(),
  status: z.string(),
  enabled: z.boolean(),
  origin: z.enum(["local", "community", "bundled"]),
  providers: z.array(z.string()),
});
const profile = z.object({
  version: z.string(),
  theme: z.string(),
  favicon: z.string(),
  plugins: z.array(entry),
});
export type Profile = z.infer<typeof profile>;
export const contract = defineRpcContract({
  profile: { input: z.null(), output: profile },
});

export default function harnessViewer(bb: BbPluginApi) {
  bb.rpc.register(contract, {
    profile: async () => {
      const [list, config, version] = await Promise.all([
        bb.sdk.plugins.list(),
        bb.sdk.system.config(),
        bb.sdk.system.version(),
      ]);
      const plugins = list.plugins.map((p): z.infer<typeof entry> => ({
        id: p.id,
        name: p.name ?? p.id,
        version: p.version,
        description: p.description ?? "",
        status: p.status,
        enabled: p.enabled,
        providers: p.providerIds ?? [],
        origin: p.source.startsWith("builtin:")
          ? "bundled"
          : p.source.startsWith("path:")
            ? "local"
            : "community",
      }));
      return {
        version: version.currentVersion,
        theme: config.appearance.themeId,
        favicon: config.appearance.faviconColor,
        plugins: plugins.sort((a, b) => a.name.localeCompare(b.name)),
      };
    },
  });
}
