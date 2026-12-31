"use strict";
const $ = (s) => document.querySelector(s),
  $$ = (s) => [...document.querySelectorAll(s)];
const paths = {
  memos: "M14 3H5v18h14V8zM14 3v6h5M9 12h6M9 16h4",
  finance: "M3 20V4M3 20h18M7 15l4-6 4 3 6-8",
  accounts: "M3 5h16v15H3zM14 10h7v5h-7zM3 5l12-3",
  budgets: "M12 3a9 9 0 1 0 9 9h-9zM15 3v6h6z",
  subscriptions: "M3 11V7h16l-3-3m3 3-3 3M21 13v4H5l3 3m-3-3 3-3",
  loans: "M4 7h16m-4-4 4 4-4 4M20 17H4l4-4m-4 4 4 4",
  transactions: "M5 3h14v18l-4-2-3 2-3-2-4 2zM9 8h6M9 13h6",
  today: "M3 10 12 3l9 7v10H3z M9 20v-7h6v7",
  book: "M12 6Q8 3 2 5v15q6-2 10 1 4-3 10-1V5q-6-2-10 1v15",
  tasks: "M9 5H4v15h16V5h-4 M9 3h6v4H9z M8 13l3 3 5-6",
  matrix: "M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z",
  calendar: "M3 5h18v16H3z M7 3v4m10-4v4M3 10h18M8 15h2m4 0h2",
  history: "M3 5v5h5M3 10a9 9 0 1 1 2 8M12 7v6l4 2",
  containers: "M3 7l9-5 9 5v10l-9 5-9-5z M3 7l9 5 9-5 M12 12v10M7 5l9 5",
  devices: "M14 17H3V4h16v5M8 21h5M10 17v4M16 11h6v10h-6z",
  categories: "M3 3h9l10 10-9 9L3 12zM8 8h.1",
  settings: "M4 7h6m4 0h6M4 17h10m4 0h2M10 5h4v4h-4zM14 15h4v4h-4z",
  menu: "M3 6h18M3 12h18M3 18h18",
  plus: "M5 12h14M12 5v14",
  moon: "M20 15A9 9 0 0 1 9 3a9 9 0 1 0 11 12z",
  sun: "M12 7a5 5 0 1 1 0 10 5 5 0 1 1 0-10M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1 1m12 12 1 1M5 19l1-1M18 6l1-1",
  close: "M5 5l14 14M5 19 19 5",
  right: "M9 5l7 7-7 7",
  left: "M15 5l-7 7 7 7",
  repeat: "M3 11V7h16l-3-3m3 3-3 3M21 13v4H5l3 3m-3-3 3-3",
  clock: "M3 12a9 9 0 1 0 18 0 9 9 0 1 0-18 0 M12 7v5l4 2",
  check: "M4 12l5 5L20 6",
  power: "M12 2v10M6 5a9 9 0 1 0 12 0",
  edit: "M4 16l13-13 4 4-13 13-5 1zM14 6l4 4",
  more: "M4 12h1m6 0h1m6 0h1",
};
const icon = (k) =>
  '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="' +
  paths[k] +
  '"/></svg>';
const pages = {
  today: "今日",
  memos: "备忘录",
  tasks: "任务",
  matrix: "四象限",
  calendar: "日历",
  history: "历史记录",
  ...financePages,
  containers: "容器",
  devices: "设备",
  categories: "类别与标签",
};
const rules = {
  once: "不重复",
  daily: "每天",
  workdays: "工作日",
  weekly: "每周指定日期",
  monthly: "每月",
  interval: "每隔若干天",
};
const quads = ["立即处理", "制定计划", "尽快处理", "减少投入"];
const week = "一二三四五六日";
const esc = (x) =>
  String(x ?? "").replace(
    /[&<>"']/g,
    (x) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        x
      ],
  );
const pad = (n) => String(n).padStart(2, "0");
const iso = (d) =>
  d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
const dayName = (d) => "星期" + week[(new Date(d + "T12:00").getDay() + 6) % 7];
const btn = (act, label, id = "", cls = "") =>
  '<button type="button" class="' +
  cls +
  '" data-do="' +
  act +
  '" data-id="' +
  esc(id) +
  '">' +
  label +
  "</button>";
const ib = (act, k, label, id = "") =>
  '<button type="button" title="' +
  label +
  '" aria-label="' +
  label +
  '" data-do="' +
  act +
  '" data-id="' +
  esc(id) +
  '">' +
  icon(k) +
  "</button>";
const options = (pairs, v) =>
  Object.entries(pairs)
    .map(
      ([k, n]) =>
        '<option value="' +
        esc(k) +
        '" ' +
        (String(v) === k ? "selected" : "") +
        ">" +
        esc(n) +
        "</option>",
    )
    .join("");
const opt = (list, v) =>
  options(Object.fromEntries(list.map((x) => [x, x])), v);
const empty = (k, t, act, label) =>
  '<div class="empty">' +
  icon(k) +
  "<p>" +
  t +
  "</p>" +
  (act ? btn(act, icon("plus") + label, "", "link") : "") +
  "</div>";
const panel = $("#panel"),
  dialog = $("#dialog"),
  view = $("#view");
let data,
  now,
  today,
  month,
  selected,
  page,
  containers,
  devices,
  notice,
  loading = 0;
let filters = { category: "", tag: "", status: "active", sort: "importance" };
let pending = new Map(),
  checking = new Set();
const titleOf = (id) => data.tasks.find((t) => t.id === +id);
const eventOf = (id) => data.events.find((e) => e.id === +id);
const category = (id) => data.categories.find((c) => c.id === +id);
const device = (id) => devices?.find((d) => d.id === id);
const catOptions = (scope = "planner") =>
  Object.fromEntries(
    data.categories
      .filter((c) => c.scope === "all" || c.scope === scope)
      .map((c) => [c.id, categoryName(c.id)]),
  );
const categoryTag = (id) =>
  category(id)
    ? '<span class="tag"><b style="background:' +
      category(id).color +
      '"></b>' +
      esc(category(id).name) +
      "</span>"
    : "";
function toast(text) {
  clearTimeout(notice);
  $("#toast").textContent = text;
  $("#toast").hidden = false;
  notice = setTimeout(() => ($("#toast").hidden = true), 4200);
}
async function api(path, body, method = body === undefined ? "GET" : "POST") {
  const r = await fetch("/api/v1/" + path, {
    method,
    headers: {
      "Content-Type": "application/json",
      "X-CSRF-Token": $("meta[name=csrf]").content,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const result = await r.json().catch(() => ({}));
  if (!r.ok)
    throw Object.assign(Error(result.error || "请求失败 · " + r.status), {
      status: r.status,
    });
  return result;
}
function theme(dark) {
  document.documentElement.dataset.theme = dark ? "dark" : "light";
  $("#theme").innerHTML = icon(dark ? "sun" : "moon");
  localStorage.setItem("theme", dark ? "dark" : "light");
}
function modal(title, html) {
  dialog.classList.remove("drawer");
  panel.innerHTML =
    '<div class="row head"><h3>' +
    esc(title) +
    "</h3>" +
    ib("close", "close", "关闭") +
    "</div>" +
    html;
  if (!dialog.open) dialog.showModal();
  panel.scrollTop = 0;
  panel.querySelector("input:not([type=checkbox])")?.focus();
}
function heading(name, extra = "") {
  return '<div class="row heading"><h1>' + name + "</h1>" + extra + "</div>";
}
function badge(n) {
  return '<span class="count">' + n + "</span>";
}
function card(k, name, content, action = "") {
  return (
    '<article><div class="row head"><h3>' +
    icon(k) +
    name +
    "</h3>" +
    action +
    "</div>" +
    content +
    "</article>"
  );
}
function render() {
  if (!data) return;
  $("#stamp").textContent =
    today.replace("-", " 年 ").replace("-", " 月 ") +
    " 日    " +
    dayName(today);
  document.title = "Jarvis · " + pages[page];
  $$("#nav a").forEach((a) =>
    a.classList.toggle("active", a.hash === "#" + page),
  );
  destroyCharts();
  if (Object.hasOwn(financePages, page)) {
    financeView();
    return;
  }
  switch (page) {
    case "today": {
      const reading = $("#reading");
      const memos = $("#homeMemos");
      view.innerHTML = home();
      if (memos) $("#homeMemos").replaceWith(memos);
      memoUI.home();
      if (reading) $("#reading").replaceWith(reading);
      else refreshReading();
      break;
    }
    case "memos":
      memoUI.render();
      return;
    case "tasks":
      view.innerHTML =
        heading("任务清单") +
        filtersHtml(true) +
        "<article>" +
        (tasks(page)
          .map((t) => taskRow(t))
          .join("") ||
          empty("tasks", "没有符合条件的任务", "task", "添加任务")) +
        "</article>";
      break;
    case "matrix":
      view.innerHTML = matrix();
      break;
    case "calendar":
      view.innerHTML = calendar();
      break;
    case "history":
      view.innerHTML =
        heading("历史记录") +
        "<article>" +
        (data.history
          .map(
            (h) =>
              '<div class="row line"><small>' +
              h.day +
              '</small><span class="grow">' +
              esc(
                (h.snapshot && JSON.parse(h.snapshot).title) ||
                  titleOf(h.task)?.title,
              ) +
              (h.snapshot
                ? ib("snapshot", "history", "当时的子任务", h.id)
                : "") +
              "</span><span>" +
              { done: "已完成", missed: "漏做", skipped: "已跳过" }[h.status] +
              "</span>" +
              (h.status !== "missed"
                ? btn("undo", "撤销", h.task + "@" + h.day + "@" + h.id, "link")
                : "") +
              "</div>",
          )
          .join("") || empty("history", "还没有历史记录")) +
        "</article>";
      break;
    case "categories":
      view.innerHTML = taxonomy();
      break;
    default:
      view.innerHTML =
        heading(pages[page], btn("refresh", "刷新", "", "link")) +
        (page === "devices"
          ? '<input id="searchDevices" type="search" placeholder="搜索设备名、系统或 IP" value="' +
            esc(deviceQuery) +
            '">'
          : "") +
        '<div id="hardware"></div>';
  }
  hardware();
}
async function load() {
  const n = ++loading;
  const [result, finance] = await Promise.all([
    api("planner" + (month ? "?month=" + month : "")),
    api("finance/overview"),
  ]);
  if (n !== loading) return;
  data = result;
  fin = finance;
  $("#known-tags").innerHTML = data.tags
    .map((t) => '<option value="' + esc(t) + '"></option>')
    .join("");
  now = data.now;
  today = now.slice(0, 10);
  month ??= today.slice(0, 7);
  selected ??= today;
  render();
}

function field(k, label, v = "", type = "text", attrs = "") {
  return (
    "<label>" +
    label +
    '<input type="' +
    type +
    '" name="' +
    k +
    '" value="' +
    esc(v) +
    '" ' +
    attrs +
    "></label>"
  );
}
function select(k, label, pairs, v) {
  return (
    "<label>" +
    label +
    '<select name="' +
    k +
    '">' +
    options(pairs, v) +
    "</select></label>"
  );
}
function form(kind, id, body, removable = true) {
  return (
    '<form data-kind="' +
    kind +
    '" data-id="' +
    esc(id || "") +
    '">' +
    body +
    '<div class="row footbar">' +
    (id && removable ? btn("delete", "删除", id, "danger") : "") +
    '<span class="grow"></span>' +
    btn("close", "取消") +
    '<button class="primary" type="submit">保存</button></div></form>'
  );
}
async function submit(f) {
  const kind = f.dataset.kind,
    id = f.dataset.id;
  if (kind === "reading") return connectReading(f);
  const values = new FormData(f),
    v = Object.fromEntries(values);
  v.id = kind === "devices" ? id : +id;
  if (kind.startsWith("finance/")) return submitFinance(f, v);
  if (kind === "alias") {
    await api("containers/" + id + "/alias", { alias: v.alias });
    dialog.close();
    await refresh("containers");
    return;
  }
  if (kind === "tasks" || kind === "events") {
    v.tags = v.tags
      .split(/[,，]/)
      .map((s) => s.trim())
      .filter(Boolean);
    v.category = +v.category || null;
    if (kind === "tasks") {
      v.from_completion = !!v.from_completion;
      v.due ||= null;
      v.until = v.kind === "once" ? null : v.until || null;
      v.importance = +v.importance;
      v.urgency = +v.urgency;
      v.step = +v.step || 1;
      v.weekdays = values.getAll("weekday").reduce((a, b) => a | +b, 0);
      v.subtasks = $$(".sub").map((s) => ({
        title: s.querySelectorAll("input")[1].value,
        done: s.querySelector("input").checked,
      }));
    } else {
      v.yearly = !!v.yearly;
      v.all_day = !!v.all_day;
      if (v.all_day) {
        v.start += "T00:00";
        v.finish += "T23:59";
      }
    }
  }
  if (kind === "categories") {
    v.position = +v.position;
    v.parent = +v.parent || null;
  }
  await api(kind, v);
  dialog.close();
  if (kind === "devices") await refresh("devices");
  else await load();
  toast("已保存");
}
async function handle(act, id, b) {
  if (act.startsWith("memo")) return memoUI.action(act, id, b);
  if (act === "installApp") return installation.prompt();
  const [key, value] = id.split("@");
  if (act.startsWith("f")) return financialAction(act, id, b);
  switch (act) {
    case "readingRefresh":
      return refreshReading();
    case "readingConnect":
      return readingLogin();
    case "readingDisconnect":
      await api("fnine/logout", {});
      readingConnected = false;
      dialog.close();
      toast("已断开 FNine 连接");
      return refreshReading();
    case "snapshot": {
      const x = JSON.parse(data.history.find((h) => h.id === +id).snapshot);
      modal(
        x.title,
        "<p>" +
          esc(x.description) +
          "</p>" +
          x.subtasks
            .map(
              (t) =>
                "<p>" +
                (t.status === "done" ? "✓ " : "○ ") +
                esc(t.title) +
                "</p>",
            )
            .join(""),
      );
      break;
    }
    case "container":
      await containerDetail(id);
      break;
    case "related":
      related(id);
      break;
    case "relatedTag":
      related(null, data.tags[+id]);
      break;
    case "tagEdit":
    case "tagDelete": {
      const original = data.tags[+id],
        title =
          act === "tagEdit"
            ? prompt("新名称，已有同名标签时将合并", original)
            : "";
      if (act === "tagDelete" ? !confirm("删除标签及全部关联？") : !title)
        return;
      await api("finance/tags", {
        action: act === "tagDelete" ? "delete" : "rename",
        original,
        title,
      });
      await load();
      break;
    }
    case "close":
      dialog.close();
      break;
    case "menu":
      document.body.classList.toggle("expanded");
      break;
    case "theme":
      theme(document.documentElement.dataset.theme !== "dark");
      break;
    case "new":
      modal(
        "新建",
        '<div class="choices createMenu">' +
          btn("task", icon("tasks") + "任务") +
          btn("event", icon("calendar") + "日程") +
          btn("fbook", icon("transactions") + "记一笔") +
          btn("memoNew", icon("memos") + "写短句") +
          btn("memoArticle", icon("edit") + "写文章") +
          "</div>",
      );
      break;
    case "task":
    case "event":
      editor(act === "task", id);
      break;
    case "quick":
      editor(true, "", +id);
      break;
    case "addSub":
      $("#subs").insertAdjacentHTML("beforeend", subRow({}));
      $("#subs .sub:last-child input:last-of-type").focus();
      break;
    case "removeSub":
      b.closest(".sub").remove();
      break;
    case "actions":
      actions(id);
      break;
    case "done":
    case "skipped":
    case "pause":
    case "resume":
    case "archive":
      await change(id, act);
      break;
    case "undo":
      await change(key, "undo", { day: value, occurrence: +id.split("@")[2] });
      break;
    case "move":
      await change(key, "move", { quadrant: +value });
      break;
    case "delete": {
      const r = b.closest("form").dataset.kind;
      if (
        !confirm(
          r === "categories"
            ? "删除后原事项将归入未分类，继续吗？"
            : "确定永久删除这条记录及关联历史吗？",
        )
      )
        return;
      await api(r + "/" + id, undefined, "DELETE");
      dialog.close();
      filters.category = "";
      await load();
      break;
    }
    case "category": {
      const c = category(id) || {};
      modal(
        id ? "编辑类别" : "添加类别",
        form(
          "categories",
          id,
          field("name", "类别名称", c.name, "text", "required") +
            pair(
              select(
                "parent",
                "上级类别",
                {
                  "": "无",
                  ...optionsFor(
                    data.categories.filter((k) => !k.parent && k.id !== c.id),
                    (k) => k.name,
                  ),
                },
                c.parent ?? "",
              ),
              select(
                "scope",
                "适用范围",
                { all: "通用", planner: "任务和日程", finance: "财务" },
                c.scope,
              ),
            ) +
            field("icon", "图标", c.icon) +
            '<div class="pair">' +
            field("color", "颜色", c.color || "#5364af", "color") +
            field(
              "position",
              "排序",
              c.position ?? data.categories.length,
              "number",
            ) +
            "</div>",
        ),
      );
      break;
    }
    case "device": {
      const d = device(id);
      modal(
        d.name,
        form(
          "devices",
          id,
          field("alias", "设备别名", d.alias) +
            field(
              "mac",
              "唤醒 MAC 地址",
              d.mac,
              "text",
              'placeholder="留空关闭网络唤醒"',
            ),
          false,
        ),
      );
      break;
    }
    case "wake":
      if (
        confirm(
          "发送唤醒指令到 " + (device(id).alias || device(id).name) + "？",
        )
      ) {
        const result = await api("devices/" + id + "/wake", {});
        pending.set(id, Date.now());
        toast(result.message);
        hardware();
      }
      break;
    case "logs":
    case "start":
    case "stop":
    case "restart":
    case "check":
    case "update":
      await control(act, id);
      break;
    case "refresh":
      await refresh(page);
      break;
    case "settings": {
      const logs = await api("operations");
      modal(
        "设置",
        '<div class="row"><span>时区 · ' +
          esc(data.timezone) +
          "</span>" +
          btn("theme", "切换明暗主题", "", "link") +
          "</div>" +
          readingSettings() +
          installation.settings() +
          "<hr><h3>草稿保护</h3><small>未提交的文字会以明文暂存在当前浏览器，服务器确认保存后清除。请在受信任的设备上使用。</small>" +
          "<hr><h3>最近操作</h3>" +
          logs
            .map(
              (l) =>
                "<p><strong>" +
                esc(l.action + " · " + l.target) +
                "</strong><small>" +
                localTime(l.created.replace(" ", "T") + "Z") +
                " · " +
                esc(l.result) +
                "</small></p>",
            )
            .join("") +
          (logs.length ? "" : "<p>暂无设备操作</p>"),
      );
      break;
    }
    case "day":
      selected = id;
      render();
      break;
    case "prev":
    case "next": {
      const d = new Date(month + "-01T12:00");
      d.setMonth(d.getMonth() + (act === "next" ? 1 : -1));
      selected = iso(d);
      month = selected.slice(0, 7);
      await load();
      break;
    }
    case "reset":
      selected = today;
      month = today.slice(0, 7);
      await load();
      break;
  }
}
function report(e) {
  const message = e.message || "请求失败";
  if (!data)
    view.innerHTML = "<article>" + esc(message) + "，请刷新重试</article>";
  toast(message);
  console.error(e);
}
document.addEventListener("click", (e) => {
  if (e.target === dialog) {
    dialog.close();
    return;
  }
  if (e.target.closest("a")) document.body.classList.remove("expanded");
  const b = e.target.closest("[data-do]");
  if (!b) return;
  handle(b.dataset.do, b.dataset.id || "", b).catch(report);
});
document.addEventListener("submit", (e) => {
  e.preventDefault();
  const b = e.target.querySelector("[type=submit]");
  b.disabled = true;
  submit(e.target).catch((err) => {
    b.disabled = false;
    alert(err.message);
  });
});
document.addEventListener("change", (e) => {
  const el = e.target;
  if (el.dataset.filter) {
    filters[el.dataset.filter] = el.value;
    render();
  }
  if (el.dataset.sub) {
    const [id, position] = el.dataset.sub.split("@");
    change(id, "subtask", { position: +position, done: el.checked }).catch(
      report,
    );
  }
  if (["kind", "all_day"].includes(el.name)) conditional();
});
document.addEventListener("dragstart", (e) => {
  const t = e.target.closest("[draggable=true]");
  if (t) e.dataTransfer.setData("text/plain", t.dataset.task);
});
document.addEventListener("dragover", (e) => {
  const q = e.target.closest("[data-quad]");
  if (q) {
    e.preventDefault();
    q.classList.add("over");
  }
});
document.addEventListener("dragleave", (e) =>
  e.target.closest("[data-quad]")?.classList.remove("over"),
);
document.addEventListener("drop", (e) => {
  const q = e.target.closest("[data-quad]");
  if (!q) return;
  e.preventDefault();
  q.classList.remove("over");
  const id = e.dataTransfer.getData("text/plain");
  if (titleOf(id))
    change(id, "move", { quadrant: +q.dataset.quad }).catch(report);
});
function route() {
  const key = location.hash.startsWith("#memos/")
    ? "memos"
    : location.hash.slice(1);
  page = Object.hasOwn(pages, key) ? key : "today";
  memoUI.leave(page);
  dialog.close();
  window.scrollTo(0, 0);
  render();
  if (["containers", "devices"].includes(page)) refresh(page);
}
$$("[data-icon]").forEach((e) => (e.outerHTML = icon(e.dataset.icon)));
const groups = {
  个人事务: ["today", "memos", "tasks", "matrix", "calendar", "history"],
  个人财务: Object.keys(financePages),
  家庭服务: ["containers", "devices"],
  管理: ["categories"],
};
$("#nav").innerHTML = Object.entries(groups)
  .map(
    ([name, keys]) =>
      '<details data-group="' +
      name +
      '" ' +
      (localStorage.getItem("group:" + name) !== "closed" ||
      keys.includes(location.hash.slice(1).split("/")[0])
        ? "open"
        : "") +
      "><summary>" +
      name +
      "</summary>" +
      keys
        .map((k) => '<a href="#' + k + '">' + icon(k) + pages[k] + "</a>")
        .join("") +
      "</details>",
  )
  .join("");
for (const g of $$("#nav details"))
  g.addEventListener("toggle", () =>
    localStorage.setItem(
      "group:" + g.dataset.group,
      g.open ? "open" : "closed",
    ),
  );
theme(
  (localStorage.getItem("theme") ||
    (matchMedia("(prefers-color-scheme:dark)").matches ? "dark" : "light")) ===
    "dark",
);
addEventListener("hashchange", route);
route();
load().catch(report);
refresh("devices");
refresh("containers");
setInterval(() => {
  if (!document.hidden) {
    refresh("devices");
    if (["today", "containers"].includes(page)) refresh("containers");
    if (
      !dialog.open &&
      !document.activeElement.matches("input,select,textarea") &&
      !page.match(
        /^(memos|finance|accounts|subscriptions|budgets|loans|transactions|containers|devices)$/,
      )
    )
      load().catch(report);
  }
}, 30000);
setInterval(() => {
  if (pending.size) {
    for (const [id, t] of pending)
      if (Date.now() - t >= 120000) {
        pending.delete(id);
        toast("等待超时，请检查设备状态");
        hardware();
      }
    refresh("devices");
  }
}, 5000);
