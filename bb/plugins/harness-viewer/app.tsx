import { useCallback, useEffect, useRef, useState } from "react";
import { definePluginApp, UrlLink, useRpc } from "@get-bb/plugin-sdk/app";
import type { contract, Profile } from "./server";
import "./style.css";

const groups = {
  local: "Свои",
  community: "Из каталога",
  bundled: "Встроенные",
} as const;
const labels: Record<string, string> = {
  running: "Работает",
  disabled: "Выключен",
  failed: "Ошибка",
  loading: "Загружается",
};
function Viewer() {
  const rpc = useRpc<typeof contract>();
  const [profile, setProfile] = useState<Profile | null>(null);
  const [group, setGroup] = useState<keyof typeof groups>("local");
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState(false);
  const request = useRef(0);
  const load = useCallback(async () => {
    const seq = ++request.current;
    setBusy(true);
    try {
      const next = await rpc.call("profile");
      if (seq === request.current) {
        setProfile(next);
        setError(false);
      }
    } catch {
      if (seq === request.current) setError(true);
    } finally {
      if (seq === request.current) setBusy(false);
    }
  }, [rpc]);
  useEffect(() => {
    void load();
    return () => {
      ++request.current;
    };
  }, [load]);
  const term = query.trim().toLowerCase();
  const visible =
    profile?.plugins.filter(
      (p) =>
        p.origin === group &&
        (p.name + " " + p.id + " " + p.description)
          .toLowerCase()
          .includes(term),
    ) ?? [];
  return (
    <section className="hv-page">
      <header className="hv-top">
        <div>
          <h1>Мой харнес</h1>
          {profile && (
            <p>
              BB {profile.version} ·{" "}
              {profile.plugins.filter((p) => p.enabled).length} плагинов
              включено
            </p>
          )}
        </div>
        <UrlLink href="https://github.com/VladBigBrain/Agent-Harness/tree/main/bb">
          Файлы на GitHub ↗
        </UrlLink>
      </header>
      {profile && (
        <p className="hv-theme">
          Тема <strong>{profile.theme.split(":").pop()}</strong> · Иконка{" "}
          <strong>{profile.favicon}</strong>
        </p>
      )}
      <div className="hv-tools">
        <div className="hv-tabs" aria-label="Источник плагина">
          {(Object.keys(groups) as Array<keyof typeof groups>).map((key) => (
            <button
              key={key}
              aria-pressed={group === key}
              onClick={() => setGroup(key)}
            >
              {groups[key]}{" "}
              <small>
                {profile?.plugins.filter((p) => p.origin === key).length}
              </small>
            </button>
          ))}
        </div>
        <button type="button" disabled={busy} onClick={load}>
          {busy ? "Загрузка…" : "Обновить"}
        </button>
      </div>
      <input
        type="search"
        aria-label="Поиск плагина"
        placeholder="Найти плагин"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      {error && <p role="alert">Не удалось обновить профиль BB.</p>}
      {profile && (
        <div className="hv-list">
          {visible.map((p) => (
            <details key={p.id}>
              <summary>
                <strong>{p.name}</strong>
                <span>{p.version}</span>
                <span
                  className="hv-status"
                  data-running={p.status === "running"}
                >
                  {labels[p.status] ?? p.status}
                </span>
              </summary>
              <div className="hv-detail">
                <p>{p.description}</p>
                <code>{p.id}</code>
                {p.providers.length > 0 && (
                  <p>Провайдеры · {p.providers.join(", ")}</p>
                )}
              </div>
            </details>
          ))}
          {!visible.length && <p>Плагинов по этому запросу нет.</p>}
        </div>
      )}
    </section>
  );
}
export default definePluginApp((app) =>
  app.slots.navPanel({
    id: "overview",
    title: "Мой харнес",
    icon: "Layers",
    path: "overview",
    component: Viewer,
  }),
);
