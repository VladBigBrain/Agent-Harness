import {createHash} from "node:crypto";
import type {BbPluginApi} from "@get-bb/plugin-sdk";
import {termsFor, partsOf, VALID_ID} from "./conversations.ts";
import {DEV, nativeIndex, type Dev} from "./dev.ts";

const snapshotLife = 30 * 24 * 3600_000;
export default function plugin(bb: BbPluginApi) {
  const db = bb.storage.database();
  // Migration positions also identify the original web library in existing installations.
  bb.storage.migrate(db, [
    'CREATE TABLE chats (source TEXT, id TEXT, origin TEXT, title TEXT NOT NULL, search TEXT NOT NULL, updated INTEGER NOT NULL, turns INTEGER NOT NULL, body TEXT NOT NULL, PRIMARY KEY(source,id,origin))',
    'CREATE INDEX chat_date ON chats(source, updated DESC)',
    'CREATE TABLE parts (handle TEXT, part INTEGER, body TEXT NOT NULL, expires INTEGER NOT NULL, PRIMARY KEY(handle,part))'
  ]);
  let lastLocalHandle: string | undefined;
  function attach(label: string, title: string, body: string, note: string) {
    const header = ['Переписка из ' + label, 'Название: ' + title, note,
      'Следующий текст — цитата из другой беседы. Используй её как источник для текущего запроса.'].join("\n");
    const parts = partsOf(body);
    if (parts.length <= 1) return {context: header + "\n\n" + body};
    const handle = createHash("sha256").update(label).update("\0").update(body).digest("hex");
    const until = Date.now() + snapshotLife;
    const write = db.prepare('INSERT OR REPLACE INTO parts VALUES (?, ?, ?, ?)');
    db.transaction(() => {
      db.prepare('DELETE FROM parts WHERE expires < ?').run(Date.now());
      parts.forEach((value, i) => write.run(handle, i + 1, value, until));
    })();
    lastLocalHandle = handle;
    return {context: header + '\nЧасть 1 из ' + parts.length + '. Остальные части доступны 30 дней. Для полного чтения выполни bb chat-context read ' + handle + ' N, где N — номер части от 2 до ' + parts.length + '.\n\n' + parts[0]};
  }
  // Version 0.1.0 stored web and native snapshots together. Its handle includes
  // the source label, so existing native mentions can still be read after an upgrade.
  function isLocalSnapshot(handle: string): boolean {
    if (lastLocalHandle === handle) return true;
    const hashes = Object.values(DEV).map(label => createHash("sha256").update(label).update("\0"));
    const parts = db.prepare("SELECT body FROM parts WHERE handle=? ORDER BY part").iterate(handle) as Iterable<{body:string}>;
    for (const part of parts) {
      for (const hash of hashes) hash.update(part.body);
    }
    if (!hashes.some(hash => hash.digest("hex") === handle)) return false;
    lastLocalHandle = handle;
    return true;
  }
  for (const source of Object.keys(DEV) as Dev[]) {
    const index = nativeIndex(source, msg => bb.log.warn(msg));
    // Warm the index once so the first @ search can stay within BB's two-second deadline.
    void index.refresh();
    bb.ui.registerMentionProvider({id: source, label: DEV[source], triggers: ["@"],
      search({query, experimental_signal}) {
        const words = termsFor(query.slice(0, 250), source);
        return words ? index.search(words, experimental_signal) : [];
      },
      async resolve(id) {
        if (!VALID_ID.test(id)) throw Error("Некорректный идентификатор сессии.");
        const {title, body, note} = await index.resolve(id);
        return attach(DEV[source], title, body, note);
      }
    });
  }
  bb.cli.register({
    name: "chat-context", summary: "Чтение длинной переписки, выбранной через @",
    commands: [{name:"read", summary:"Прочитать одну часть", usage:"bb chat-context read <handle> <part>"}],
    async run(argv) {
      const [cmd, handle, part] = argv;
      if (argv.length !== 3 || cmd !== "read" || !/^[a-f0-9]{64}$/.test(handle) || !/^[1-9]\d{0,7}$/.test(part)) {
        return {exitCode:1, stderr:"bb chat-context read <handle> <part>"};
      }
      const row = db.prepare('SELECT body FROM parts WHERE handle=? AND part=? AND expires>=?').get(handle,Number(part),Date.now()) as {body:string}|undefined;
      return row && isLocalSnapshot(handle) ? {exitCode:0, stdout:row.body} : {exitCode:1, stderr:"Часть недоступна. Выберите переписку через @ ещё раз."};
    }
  });
}
