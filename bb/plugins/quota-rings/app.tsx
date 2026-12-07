import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import {
  definePluginApp,
  experimental_ProviderIcon as ProviderIcon,
  experimental_useProviders as useProviders,
  useRpc,
} from "@get-bb/plugin-sdk/app";
import type { contract, Quota, Snapshot } from "./server";
import "./style.css";

const providers = [
  { id: "codex", label: "Codex" },
  { id: "claude-code", label: "Claude Code" },
] as const;
type Id = (typeof providers)[number]["id"];
const states: Record<string, string> = {
  not_installed: "Провайдер не установлен",
  unauthenticated: "Требуется вход",
  expired: "Сессия истекла",
  error: "Не удалось получить лимиты",
  unavailable: "Нет данных",
};
const pct = (n: number) =>
  n.toLocaleString("ru-RU", { maximumFractionDigits: 1 }) + "%";
function periodName(w: Quota["windows"][number]) {
  if (w.kind === "weekly" && /^(weekly( limit)?|7.day)$/i.test(w.label))
    return "Неделя";
  if (
    w.kind === "five-hour" &&
    /^(current session|5.hour( limit)?)$/i.test(w.label)
  )
    return "Сессия · 5 ч";
  return w.label;
}
function resetTime(value: string | null) {
  if (!value || !Number.isFinite(Date.parse(value)))
    return "Срок сброса не указан";
  const date = new Date(value);
  const minutes = Math.ceil((date.getTime() - Date.now()) / 60000);
  const time = date.toLocaleString("ru-RU", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
  if (minutes <= 0) return "Время сброса прошло · " + time;
  const relative =
    minutes >= 1440
      ? Math.floor(minutes / 1440) +
        " д " +
        Math.floor((minutes % 1440) / 60) +
        " ч"
      : minutes >= 60
        ? Math.floor(minutes / 60) + " ч " + (minutes % 60) + " мин"
        : minutes + " мин";
  return "Сброс через " + relative + " · " + time;
}

// The navigation element is BB's rail extension boundary. Settings occupies the next grid row.
function useRail() {
  const [rail, setRail] = useState<HTMLElement | null>(null);
  useEffect(() => {
    const selector = 'nav[data-sidebar-navigation-placement="rail"]';
    const find = () => document.querySelector<HTMLElement>(selector);
    let current = find();
    setRail(current);
    const watch = new MutationObserver((records) => {
      if (current?.isConnected) return;
      if (
        !current &&
        !records.some((record) =>
          [...record.addedNodes].some(
            (n) =>
              n instanceof Element &&
              (n.matches(selector) || n.querySelector(selector)),
          ),
        )
      )
        return;
      const next = find();
      if (next !== current) {
        current = next;
        setRail(next);
      }
    });
    watch.observe(document.body, { childList: true, subtree: true });
    return () => watch.disconnect();
  }, []);
  return rail;
}

function Rings() {
  const rpc = useRpc<typeof contract>();
  const rail = useRail();
  const directory = useProviders();
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [failed, setFailed] = useState(false);
  const [active, setActive] = useState<Id | null>(null);
  const [pinned, setPinned] = useState<Id | null>(null);
  const shown = pinned ?? active;
  const triggers = useRef<Partial<Record<Id, HTMLButtonElement | null>>>({});
  const panel = useRef<HTMLDivElement>(null);
  const tipId = useId();
  const [pos, setPos] = useState({ top: 0, left: 0 });
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const loading = useRef(false);
  const alive = useRef(false);
  const lastTry = useRef(0);
  const refresh = useCallback(async () => {
    if (
      !rail ||
      document.hidden ||
      loading.current ||
      Date.now() - lastTry.current < 60_000
    )
      return;
    loading.current = true;
    lastTry.current = Date.now();
    try {
      const value = await rpc.call("limits");
      if (alive.current) {
        setSnapshot(value);
        setFailed(false);
      }
    } catch {
      if (alive.current) setFailed(true);
    } finally {
      loading.current = false;
    }
  }, [rpc, rail]);
  useEffect(() => {
    alive.current = true;
    void refresh();
    const id = setInterval(refresh, 120_000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      alive.current = false;
      clearInterval(id);
      clearTimeout(timer.current);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [refresh]);
  const hide = () => {
    clearTimeout(timer.current);
    setActive(null);
    setPinned(null);
  };
  const leave = () => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setActive(null), 120);
  };
  useEffect(() => {
    if (!shown) return;
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") hide();
    };
    const outside = (e: PointerEvent) => {
      const t = e.target;
      if (
        t instanceof Node &&
        !panel.current?.contains(t) &&
        !Object.values(triggers.current).some((b) => b?.contains(t))
      )
        hide();
    };
    document.addEventListener("keydown", key);
    document.addEventListener("pointerdown", outside, true);
    return () => {
      document.removeEventListener("keydown", key);
      document.removeEventListener("pointerdown", outside, true);
    };
  }, [shown]);
  useLayoutEffect(() => {
    if (!shown || !rail || !panel.current) return;
    const place = () => {
      const rect = triggers.current[shown]?.getBoundingClientRect();
      const box = panel.current?.getBoundingClientRect();
      if (rect && box)
        setPos({
          left: Math.max(
            4,
            Math.min(rect.right + 8, window.innerWidth - box.width - 4),
          ),
          top: Math.max(
            4,
            Math.min(
              rect.top + (rect.height - box.height) / 2,
              window.innerHeight - box.height - 4,
            ),
          ),
        });
    };
    place();
    const observer = new ResizeObserver(place);
    observer.observe(panel.current);
    observer.observe(rail);
    window.addEventListener("resize", place);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", place);
    };
  }, [rail, shown]);
  if (!rail) return null;
  const quota = shown && snapshot?.providers[shown];
  return (
    <>
      {createPortal(
        <div
          className="qr-stack"
          data-bb-plugin="quota-rings"
          aria-label="Лимиты провайдеров"
        >
          {providers.map(({ id, label }) => {
            const data = snapshot?.providers[id];
            const info = directory.providers.find((p) => p.id === id);
            const main =
              data?.windows.find(
                (w) =>
                  w.kind === "weekly" ||
                  /^(weekly limit|weekly)$/i.test(w.label),
              ) ?? data?.windows[0];
            const left = main ? 100 - main.used : null;
            const enter = () => {
              clearTimeout(timer.current);
              setActive(id);
              void refresh();
            };
            return (
              <button
                key={id}
                type="button"
                ref={(el) => {
                  triggers.current[id] = el;
                }}
                className="qr-button"
                data-qr-provider={id}
                data-known={left !== null}
                aria-label={
                  label +
                  (left !== null && main
                    ? " · " + periodName(main) + " · осталось " + pct(left)
                    : " · лимиты")
                }
                aria-describedby={shown === id ? tipId : undefined}
                aria-pressed={pinned === id}
                onPointerEnter={enter}
                onPointerLeave={leave}
                onFocus={enter}
                onBlur={leave}
                onClick={() => {
                  if (pinned === id) hide();
                  else {
                    enter();
                    setPinned(id);
                  }
                }}
              >
                <svg className="qr-ring" viewBox="0 0 32 32" aria-hidden="true">
                  <circle cx="16" cy="16" r="13" className="qr-track" />
                  {left !== null && left > 0 && (
                    <circle
                      cx="16"
                      cy="16"
                      r="13"
                      pathLength="100"
                      strokeDasharray={left + " 100"}
                      transform="rotate(-90 16 16)"
                      className="qr-amount"
                    />
                  )}
                </svg>
                {info ? (
                  <ProviderIcon
                    providerKind="agent"
                    provider={info}
                    className="qr-logo"
                    aria-hidden="true"
                  />
                ) : (
                  <span className="qr-initials" aria-hidden="true">
                    {id === "codex" ? "Cx" : "Cl"}
                  </span>
                )}
              </button>
            );
          })}
        </div>,
        rail,
      )}
      {shown &&
        createPortal(
          <div
            ref={panel}
            id={tipId}
            role="tooltip"
            className="qr-tip"
            data-bb-plugin="quota-rings"
            style={{ top: pos.top, left: pos.left }}
            onPointerEnter={() => clearTimeout(timer.current)}
            onPointerLeave={leave}
          >
            <div className="qr-heading">
              <strong>{providers.find((p) => p.id === shown)?.label}</strong>
              {quota && quota.plan && <span>{quota.plan}</span>}
            </div>
            {quota && quota.windows.length > 0 ? (
              quota.windows.map((w, i) => (
                <div className="qr-window" key={i}>
                  <div>
                    <strong>{periodName(w)}</strong>
                    <b>{pct(100 - w.used)} осталось</b>
                  </div>
                  <div className="qr-bar">
                    <i style={{ width: w.used + "%" }} />
                  </div>
                  <small>
                    Использовано {pct(w.used)} · {resetTime(w.resetsAt)}
                  </small>
                </div>
              ))
            ) : (
              <p>
                {quota
                  ? (states[quota.status] ??
                    "Провайдер не передал окна лимитов")
                  : failed
                    ? "Не удалось загрузить лимиты"
                    : "Загружаю лимиты…"}
              </p>
            )}
            {snapshot && (
              <footer>
                {failed ? "Последние доступные данные" : "Обновлено"} ·{" "}
                {new Date(snapshot.readAt).toLocaleTimeString("ru-RU", {
                  hour: "2-digit",
                  minute: "2-digit",
                })}
              </footer>
            )}
          </div>,
          document.body,
        )}
    </>
  );
}
export default definePluginApp((app) =>
  app.slots.experimental_appOverlay({ id: "rings", component: Rings }),
);
