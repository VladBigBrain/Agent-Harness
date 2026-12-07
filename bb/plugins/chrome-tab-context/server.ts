import type { BbPluginApi } from "@get-bb/plugin-sdk";
import { createHash } from "node:crypto";
import { readdir } from "node:fs/promises";
import { createConnection } from "node:net";
import { homedir } from "node:os";
import { join } from "node:path";

const directory = join(homedir(), ".bb-chrome-tabs");
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
type Tab = {session: string; tabId: number; url: string; title: string; readable: boolean};
type Page = {title: string; url: string; text?: string; truncated?: boolean};

function request<T>(bridge: string, payload: object, timeout: number, signal?: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new Error("Поиск отменён."));
    const socket = createConnection(join(directory, bridge + ".sock"));
    const abort = () => socket.destroy(new Error("Поиск отменён."));
    signal?.addEventListener("abort", abort, {once: true});
    const timer = setTimeout(() => socket.destroy(new Error("Chrome не ответил.")), timeout);
    socket.setEncoding("utf8");
    let body = "";
    socket.on("connect", () => socket.write(JSON.stringify(payload) + "\n"));
    socket.on("data", chunk => {
      body += chunk;
      if (body.length > 1024 * 1024) socket.destroy(new Error("Ответ Chrome слишком велик."));
    });
    socket.on("error", reject);
    socket.on("end", () => {
      try {
        const reply = JSON.parse(body);
        if (reply.error) throw new Error(String(reply.error));
        resolve(reply.result);
      } catch (error) { reject(error); }
    });
    socket.on("close", () => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", abort);
      reject(new Error("Связь с Chrome прервана."));
    });
  });
}

function hash(url: string) {
  return createHash("sha256").update(url).digest("hex");
}


async function searchTabs(query: string, signal?: AbortSignal) {
  const entries = await readdir(directory, {withFileTypes:true}).catch(() => []);
  const bridges = entries.filter(entry => entry.isSocket() && entry.name.endsWith(".sock"))
    .map(entry => entry.name.slice(0, -5)).filter(name => uuid.test(name));
  const results = await Promise.all(bridges.map(async bridge => {
    const tabs = await request<Tab[]>(bridge, {method:"search", query:query.slice(0, 250)}, 1400, signal).catch(() => []);
    return tabs.map(tab => ({
      id: [bridge, tab.session, tab.tabId, hash(tab.url), Number(tab.readable)].join("."),
      title: tab.title.slice(0, 180),
      subtitle: new URL(tab.url).host + " · Chrome",
      icon: "Globe",
    }));
  }));
  return results.flat().slice(0, 24);
}

async function resolveTab(itemId: string) {
  const parts = itemId.split(".");
  const [bridge, session, id, urlHash, mode] = parts;
  if (parts.length !== 5 || !uuid.test(bridge) || !uuid.test(session) || !/^\d{1,12}$/.test(id) ||
      !/^[0-9a-f]{64}$/.test(urlHash) || !/^[01]$/.test(mode)) throw Error("Выберите вкладку Chrome ещё раз.");
  let page: Page;
  try {
    page = await request<Page>(bridge, {method:"read", session, tabId:Number(id), urlHash, readText:mode === "1"}, 4000);
  } catch (error) {
    if (error && typeof error === "object" && "code" in error) throw Error("Chrome отключён. Откройте Chrome и выберите вкладку ещё раз.");
    throw error;
  }
  if (hash(page.url) !== urlHash) throw Error("Адрес изменился. Выберите вкладку ещё раз.");
  const context = ["Вкладка Google Chrome", page.title, page.url];
  if (mode === "1") context.push("", "Текст страницы:", page.text || "(нет видимого текста)");
  if (page.truncated) context.push("[Показаны первые 16 000 символов.]");
  return {context:context.join("\n")};
}

export default function plugin(bb: BbPluginApi) {
  bb.ui.registerMentionProvider({
    id: "tab", label: "Chrome", triggers: ["@"],
    search: ({query, experimental_signal}) => searchTabs(query, experimental_signal),
    resolve: resolveTab
  });
  // Keep already-saved tab mentions from the previous combined menu readable.
  bb.ui.registerMentionProvider({
    id: "target", label: "Chrome", triggers: ["@"], search: async () => [],
    async resolve(id) {
      if (id.startsWith("tab:")) return resolveTab(id.slice(4));
      throw Error("Для управления приложением выберите его заново в меню @.");
    }
  });
}
