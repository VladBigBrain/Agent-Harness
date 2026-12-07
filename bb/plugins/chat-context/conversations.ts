export type Turn = { role: "user" | "assistant"; text: string };
export const VALID_ID = /^[a-zA-Z0-9_-]{1,128}$/;
export const PART_SIZE = 12_000;

export const normalize = (v: string) => v.normalize("NFKC").toLocaleLowerCase().replace(/ё/g, "е").trim();
export type MenuSource = "claude-code" | "codex";
export function termsFor(query: string, source: MenuSource): string[] | null {
  const words = normalize(query).split(/\s+/).filter(Boolean);
  const first = (words[0] ?? "").replace(/:$/, "");
  const second = (words[1] ?? "").replace(/:$/, "");
  if (["claude", "клод"].includes(first) && ["code", "код"].includes(second))
    return source === "claude-code" ? words.slice(2) : null;
  const aliases: Record<string, MenuSource[]> = {
    codex: ["codex"],
    кодекс: ["codex"], claude: ["claude-code"], клод: ["claude-code"],
    "claude-code": ["claude-code"], claudecode: ["claude-code"]
  };
  if (Object.hasOwn(aliases, first)) return aliases[first].includes(source) ? words.slice(1) : null;
  if (words.length === 1 && first.length >= 2 && Object.entries(aliases).some(([k, v]) => k.startsWith(first) && v.includes(source))) return [];
  return words;
}
export function renderBody(turns: Turn[]) {
  return turns.map(t => (t.role === "user" ? "Пользователь" : "Ассистент") + "\n" + t.text).join("\n\n");
}
export function partsOf(text: string, size = PART_SIZE): string[] {
  const parts = [];
  for (let offset = 0; offset < text.length;) {
    let end = Math.min(offset + size, text.length);
    if (end < text.length && /[\uD800-\uDBFF]/.test(text[end - 1])) end--;
    parts.push(text.slice(offset, end));
    offset = end;
  }
  return parts;
}
