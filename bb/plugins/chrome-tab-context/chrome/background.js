const hostName = "app.bb.chrome_tab_context";
const session = crypto.randomUUID();
const limit = 16000;
let connection;

function originPattern(url) {
  return new URL(url).origin.replace(/:\d+$/, "") + "/*";
}

function supported(tab) {
  return Number.isInteger(tab.id) && !tab.incognito && /^https?:\/\//.test(tab.url || "");
}

async function search(query) {
  const needle = query.trim().toLocaleLowerCase();
  const tabs = (await chrome.tabs.query({})).filter(supported);
  const matches = tabs.filter(tab => !needle || needle === "chrome" ||
    [tab.title, tab.url].some(value => value?.toLocaleLowerCase().includes(needle)));
  matches.sort((a, b) => (b.lastAccessed || 0) - (a.lastAccessed || 0));
  const permissions = new Map();
  return Promise.all(matches.slice(0, 12).map(async tab => {
    const origin = originPattern(tab.url);
    if (!permissions.has(origin)) {
      permissions.set(origin, chrome.permissions.contains({origins: [origin]}));
    }
    return {session, tabId: tab.id, title: tab.title || tab.url, url: tab.url,
      readable: await permissions.get(origin)};
  }));
}

async function read({tabId, urlHash, readText, session: selectedSession}) {
  if (selectedSession !== session) throw Error("Chrome переподключился. Выберите вкладку ещё раз.");
  let tab;
  try { tab = await chrome.tabs.get(tabId); } catch { /* Closed. */ }
  if (!tab || !supported(tab)) throw Error("Вкладка закрыта. Выберите другую вкладку.");
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(tab.url));
  const hash = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, "0")).join("");
  if (hash !== urlHash) throw Error("Адрес вкладки изменился. Выберите вкладку ещё раз.");
  const page = {title: tab.title || tab.url, url: tab.url};
  if (!readText) return page;
  if (!(await chrome.permissions.contains({origins: [originPattern(tab.url)]}))) {
    throw Error("Доступ к тексту отозван. Выберите вкладку ещё раз.");
  }
  const [frame] = await chrome.scripting.executeScript({
    target: {tabId}, args: [tab.url, limit],
    func: (expected, max) => {
      if (location.href !== expected) return null;
      const text = document.body?.innerText || "";
      return {title: document.title, url: location.href, text: text.slice(0, max), truncated: text.length > max};
    }
  });
  if (!frame?.result) throw Error("Страница изменилась. Выберите вкладку ещё раз.");
  return frame.result;
}

function connect() {
  if (connection) return;
  const port = chrome.runtime.connectNative(hostName);
  connection = port;
  port.onMessage.addListener(async request => {
    try {
      let result;
      if (request.method === "search") result = await search(request.query);
      else if (request.method === "read") result = await read(request);
      else throw Error("Неизвестный запрос");
      port.postMessage({id: request.id, result});
    } catch (error) {
      if (connection === port) port.postMessage({id: request.id, error: error.message});
    }
  });
  port.onDisconnect.addListener(() => {
    void chrome.runtime.lastError;
    connection = undefined;
    chrome.alarms.create("reconnect", {delayInMinutes: 1});
  });
}
chrome.alarms.onAlarm.addListener(alarm => { if (alarm.name === "reconnect") connect(); });
chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (message === "status") { connect(); reply(Boolean(connection)); }
});
connect();
