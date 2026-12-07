(async () => {
  await chrome.runtime.sendMessage("status").catch(() => {});
  const [tab] = await chrome.tabs.query({active:true, currentWindow:true});
  const status = document.querySelector("#status");
  if (!/^https?:\/\//.test(tab?.url || "")) {
    status.textContent = "Откройте обычную веб-страницу.";
    return;
  }
  const url = new URL(tab.url);
  const access = {origins: [url.protocol + "//" + url.hostname + "/*"]};
  document.querySelector("#site").textContent = url.hostname;
  const toggle = document.querySelector("#toggle");
  let allowed;
  async function refresh() {
    allowed = await chrome.permissions.contains(access);
    status.textContent = allowed ? "При отправке BB получит ссылку и видимый текст страницы." :
      "Сейчас BB получит заголовок и ссылку. Чтобы приложить текст, разрешите чтение этого сайта.";
    toggle.textContent = allowed ? "Оставить только ссылку" : "Разрешить текст этого сайта";
    toggle.hidden = false;
  }
  toggle.onclick = async () => {
    try {
      if (allowed) await chrome.permissions.remove(access);
      else await chrome.permissions.request(access);
      await refresh();
    } catch { status.textContent = "Chrome не разрешил изменить доступ к сайту."; }
  };
  await refresh();
})();
