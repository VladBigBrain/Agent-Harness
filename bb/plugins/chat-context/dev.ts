import { basename } from "node:path";
import { listClaudeSessions, readClaudeTranscript } from "./native/claude.ts";
import { listCodexSessions, readCodexTranscript } from "./native/codex.ts";
import { normalize, renderBody } from "./conversations.ts";
import type { SessionSummary } from "./native/types.ts";

export const DEV = {codex: "Codex", "claude-code": "Claude Code"} as const;
export type Dev = keyof typeof DEV;

export function nativeIndex(provider: Dev, warn: (text: string) => void) {
  const list = provider === "codex" ? listCodexSessions : listClaudeSessions;
  const read = provider === "codex" ? readCodexTranscript : readClaudeTranscript;
  let entries: SessionSummary[] = [];
  let updated = 0;
  let pending: Promise<void> | undefined;

  function refresh() {
    if (!pending && Date.now() - updated > 15_000) {
      pending = list().then(rows => {
        entries = rows.sort((a, b) => b.updatedAt - a.updatedAt);
        updated = Date.now();
      }).catch(() => {
        warn("Не удалось обновить каталог " + DEV[provider]);
        updated = Date.now();
      }).finally(() => { pending = undefined; });
    }
    return pending;
  }

  return {
    refresh,
    async search(words: string[], signal?: AbortSignal) {
      const work = refresh();
      if (!updated && work && !signal?.aborted) {
        // The scan continues for the next keystroke if the menu cancels this search.
        if (signal) {
          let abort!: () => void;
          try {
            await Promise.race([work, new Promise<void>(resolve => {
              abort = resolve;
              signal.addEventListener("abort", abort, {once: true});
            })]);
          } finally { signal.removeEventListener("abort", abort); }
        } else await work;
      }
      if (signal?.aborted) return [];
      const matches = [];
      for (const row of entries) {
        const name = normalize([row.title, row.cwd, row.id].join(" "));
        if (!words.every(word => name.includes(word))) continue;
        matches.push({id: row.id, title: row.title, subtitle: [basename(row.cwd), formatDate(row.updatedAt)].filter(Boolean).join(" · ")});
        if (matches.length === 12) break;
      }
      return matches;
    },
    async resolve(id: string) {
      await refresh();
      const row = entries.find(s => s.id === id);
      if (!row) throw Error("Файл сессии недоступен. Выберите сессию заново.");
      const {entries: turns} = await read(row.file);
      if (!turns.length) throw Error("В сессии пока нет текстовых реплик.");
      return {title: row.title, body: renderBody(turns), note: "Текстовые реплики из локальной сессии разработки."};
    }
  };
}
export function formatDate(ms: number) {
  return ms > 0 ? new Date(ms).toLocaleDateString("ru-RU") : "";
}
