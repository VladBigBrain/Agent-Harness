export type Agent = "claude" | "codex";


export interface SessionSummary {
  agent: Agent;
  id: string;
  title: string;
  /** First real user prompt, for search and a subtitle when it differs from title. */
  firstPrompt: string;
  cwd: string;
  createdAt: number;
  updatedAt: number;
  gitBranch: string | null;
  model: string | null;
  archived: boolean;
  file: string;
  sizeBytes: number;
}

export type EntryRole = "user" | "assistant";

export interface TranscriptEntry {
  role: EntryRole;
  text: string;
  timestamp: number | null;
}

export interface Transcript {
  entries: TranscriptEntry[];
}

export function clip(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, max)}…`;
}

export function oneLine(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

export function toMs(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) {
    return value < 1e12 ? value * 1000 : value;
  }
  if (typeof value === "string") {
    const ms = Date.parse(value);
    return Number.isNaN(ms) ? null : ms;
  }
  return null;
}

/** Keep all visible text. BB paginates the selected transcript at send time. */
export class TranscriptBuilder {
  readonly entries: TranscriptEntry[] = [];
  push(role: EntryRole, text: string, timestamp: number | null): void {
    const trimmed = text.trim();
    if (trimmed) this.entries.push({role, text:trimmed, timestamp});
  }
  result(): Transcript { return {entries:this.entries}; }
}
