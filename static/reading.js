"use strict";
const fnineOrigin = document.querySelector('meta[name="fnine-origin"]').content;
const fnineTarget = 'target="_blank" rel="noopener noreferrer"';
let readingConnected = false;
function readingSettings() {
  if (!fnineOrigin || !readingConnected) return "";
  return `<hr><div class="row wrap"><span class="grow">FNine<small>${esc(fnineOrigin)}</small></span>
    ${btn("readingDisconnect", "断开连接", "", "link")}</div>`;
}

function readingLogin() {
  modal(
    "连接 FNine",
    `<form data-kind="reading" method="post" autocomplete="off">
      <small>${esc(fnineOrigin)} · 请先在 FNine 完成初始设置</small>
      ${field("member_id", "成员 ID", "owner", "text", 'required maxlength="64" autocomplete="off"')}
      ${field("pin", "PIN", "", "password", 'inputmode="numeric" pattern="[0-9]{4,32}" maxlength="32" autocomplete="off" placeholder="无 PIN 的成员可留空"')}
      <small>Jarvis 不保存 PIN。连接对你的所有 Jarvis 设备生效，可在设置中断开。</small>
      <div class="row footbar"><span class="grow"></span>${btn("close", "取消")}
        <button type="submit" class="primary">连接</button></div>
    </form>`,
  );
  panel.querySelector("[name=pin]").focus();
  dialog.addEventListener(
    "close",
    () => panel.querySelector('[data-kind="reading"]')?.reset(),
    { once: true },
  );
}

async function connectReading(f) {
  const login = Object.fromEntries(new FormData(f));
  f.elements.pin.value = "";
  await api("fnine/login", login);
  if (panel.contains(f)) dialog.close();
  await refreshReading();
}

function readingBook(book) {
  const title = esc(book.title),
    link = esc(fnineOrigin + "/book/" + book.id),
    p = book.progress;
  const progress = p
    ? `<div class="row chapter"><small title="${esc(p.chapter)}">${esc(p.chapter || "当前章节")}</small>
         <small>章内 ${Math.round(p.position * 100)}%</small></div>
       <progress aria-label="章内进度" max="1" value="${p.position}"></progress>`
    : "<small>暂时无法获取进度</small>";
  return `<div class="reading-book">
    <a class="jacket" href="${link}" ${fnineTarget} aria-label="查看《${title}》详情">
      <span>${title}</span><img alt="" src="/api/v1/fnine/covers/${book.id}">
    </a>
    <div class="grow">
      <a class="book-title" title="${title}" href="${link}" ${fnineTarget}>${title}</a>
      <small title="${esc(book.author)}">${esc(book.author || "佚名")}</small>
      ${progress}
      <div class="row resume-row"><a class="resume" href="${link}/read" ${fnineTarget} aria-label="继续阅读《${title}》">继续阅读 ${icon("right")}</a>
        ${p ? "<small>上次保存 " + esc(localTime(p.updated_at)) + "</small>" : ""}</div>
    </div>
  </div>`;
}

function readingContent(result) {
  if (result.status === "ready") {
    if (!result.books.length)
      return "<small>还没有在读的书。在 FNine 阅读时手动保存进度，书就会出现在这里。</small>";
    return (
      '<div class="reading-list">' +
      result.books.map(readingBook).join("") +
      "</div>"
    );
  }
  if (result.error)
    return `<div class="row"><small>${esc(result.error)}</small>${btn("readingRefresh", "重试", "", "link")}</div>`;
  const message =
    result.status === "expired"
      ? "FNine 登录已过期，请重新连接。"
      : "连接后可从上次保存的位置继续阅读。";
  return `<div class="row wrap"><small>${message}</small>${btn("readingConnect", "连接 FNine", "", "soft")}</div>`;
}

let readingRequest = 0;
async function refreshReading() {
  const el = $("#reading");
  if (!el) return;
  if (!fnineOrigin) {
    el.innerHTML =
      "<h3>" +
      icon("book") +
      "正在阅读</h3><small>请在 Jarvis 部署时设置 JARVIS_FNINE_ORIGIN 连接 FNine。</small>";
    return;
  }
  const request = ++readingRequest;
  if (!el.childElementCount) el.innerHTML = "<small>正在读取书架</small>";
  el.setAttribute("aria-busy", "true");
  const result = await api("fnine/reading").catch((e) => ({
    error: e.message,
  }));
  if (request !== readingRequest || !el.isConnected) return;
  el.removeAttribute("aria-busy");
  const active = result.status === "ready";
  readingConnected = active || !!result.error;
  el.innerHTML = `<div class="row head wrap">
    <h3>${icon("book")}正在阅读${active ? badge(result.total) : ""}</h3>
    <div class="row">${active ? ib("readingRefresh", "repeat", "刷新阅读进度") : ""}
    <a href="${esc(fnineOrigin)}/${result.total ? "?status=reading&amp;sort=last_read" : ""}" ${fnineTarget}>FNine 书架 ${icon("right")}</a></div>
    </div>${readingContent(result)}`;
}

document.addEventListener(
  "error",
  (event) => {
    if (event.target.matches?.(".jacket img")) event.target.remove();
  },
  true,
);
document.addEventListener("visibilitychange", () => {
  if (!document.hidden && !dialog.open) refreshReading();
});
