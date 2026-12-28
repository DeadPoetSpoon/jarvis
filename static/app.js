"use strict";
const $ = (s) => document.querySelector(s),
  $$ = (s) => [...document.querySelectorAll(s)];
const paths = {
  today: "M3 10 12 3l9 7v10H3z M9 20v-7h6v7",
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
  tasks: "任务",
  matrix: "四象限",
  calendar: "日历",
  history: "历史记录",
  containers: "容器",
  devices: "设备",
  categories: "类别管理",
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
const catOptions = () =>
  Object.fromEntries(data.categories.map((c) => [c.id, c.name]));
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
  if (!r.ok) throw Error(result.error || "请求失败 · " + r.status);
  return result;
}
function theme(dark) {
  document.documentElement.dataset.theme = dark ? "dark" : "light";
  $("#theme").innerHTML = icon(dark ? "sun" : "moon");
  localStorage.setItem("theme", dark ? "dark" : "light");
}
function modal(title, html) {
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
function filtersHtml(full = false) {
  const tags = [...new Set(data.tasks.flatMap((t) => t.tags))];
  return (
    '<div class="filters">' +
    '<select aria-label="类别筛选" data-filter="category"><option value="">全部类别</option>' +
    options({ ...catOptions(), none: "未分类" }, filters.category) +
    "</select>" +
    (full
      ? '<select aria-label="标签筛选" data-filter="tag"><option value="">全部标签</option>' +
        opt(tags, filters.tag) +
        "</select>" +
        '<select aria-label="状态筛选" data-filter="status">' +
        options(
          {
            active: "进行中",
            all: "全部状态",
            done: "已完成",
            paused: "已暂停",
            archived: "已归档",
          },
          filters.status,
        ) +
        "</select>" +
        '<select aria-label="排序" data-filter="sort">' +
        options(
          {
            importance: "重要性优先",
            urgency: "紧急性优先",
            deadline: "截止时间优先",
          },
          filters.sort,
        ) +
        "</select>"
      : "") +
    "</div>"
  );
}
const quadrant = (t) => (t.importance >= 3 ? 1 : 3) + (t.urgency >= 3 ? 0 : 1);
const completed = (t) =>
  !t.current &&
  data.history.some((h) => h.task === t.id && h.status === "done") &&
  (t.kind === "once" || (t.until && t.until <= today));
const active = (t) =>
  t.mode === "active" &&
  (t.current ||
    t.start > today ||
    (t.kind !== "once" && (!t.until || t.until > today)));
function tasks(mode) {
  const order = mode === "tasks" ? filters.sort : "importance";
  return data.tasks
    .filter((t) =>
      mode === "today"
        ? active(t) && t.current
        : (!filters.category ||
            String(t.category ?? "none") === filters.category) &&
          (mode === "matrix"
            ? active(t)
            : (!filters.tag || t.tags.includes(filters.tag)) &&
              (filters.status === "all" ||
                (filters.status === "done"
                  ? completed(t)
                  : filters.status === "active"
                    ? active(t)
                    : t.mode === filters.status))),
    )
    .sort((a, b) => {
      const due = (a.deadline || "z").localeCompare(b.deadline || "z"),
        i = b.importance - a.importance,
        u = b.urgency - a.urgency;
      return (
        (order === "urgency"
          ? u || i || due
          : order === "deadline"
            ? due || i || u
            : i || u || due) || a.id - b.id
      );
    });
}
function taskRow(t, drag = false) {
  const progress = t.subtasks.length
    ? t.subtasks.filter((s) => s.done).length + "/" + t.subtasks.length
    : "";
  const q = quadrant(t),
    late = t.deadline && t.deadline < now && t.current;
  let status =
    t.mode === "paused"
      ? "已暂停"
      : t.mode === "archived"
        ? "已归档"
        : completed(t)
          ? "已完成"
          : t.start > today
            ? t.start + " 开始"
            : !t.current
              ? "本期已结束"
              : "";
  if (page === "calendar" && selected !== t.current) {
    const h = data.history.find((x) => x.task === t.id && x.day === selected);
    status = h
      ? { missed: "漏做", done: "已完成", skipped: "已跳过" }[h.status]
      : "计划执行";
    t = { ...t, deadline: null };
  }
  return (
    '<div class="task q' +
    q +
    '" data-task="' +
    t.id +
    '" draggable="' +
    drag +
    '">' +
    (t.current &&
    t.mode === "active" &&
    (page !== "calendar" || selected === t.current)
      ? ib("done", "check", "完成任务", t.id)
      : '<span class="placeholder">' + icon("clock") + "</span>") +
    '<button class="item" data-do="task" data-id="' +
    t.id +
    '"><strong>' +
    esc(t.title) +
    '</strong><span class="meta">' +
    categoryTag(t.category) +
    (t.kind !== "once"
      ? "<span>" + icon("repeat") + rules[t.kind] + "</span>"
      : "") +
    (t.deadline
      ? '<span class="' +
        (late ? "late" : "") +
        '">' +
        (late ? "逾期 " : "") +
        esc(t.deadline.replace("T", " ")) +
        "</span>"
      : "") +
    (progress ? "<span>" + progress + " 子任务</span>" : "") +
    t.tags.map((x) => "<span>#" + esc(x) + "</span>").join("") +
    esc(status) +
    "</span></button>" +
    '<span class="priority" title="重要性 ' +
    t.importance +
    " · 紧急性 " +
    t.urgency +
    '">P' +
    q +
    "</span>" +
    ib("actions", "more", "任务操作", t.id) +
    "</div>"
  );
}
function timeline(day) {
  const events = data.events.filter(
    (e) => e.start.slice(0, 10) <= day && e.finish > day + "T00:00",
  );
  return (
    events
      .map(
        (e) =>
          '<button class="event" data-do="event" data-id="' +
          e.id +
          '"><time>' +
          (e.all_day
            ? "全天"
            : e.start.slice(0, 10) < day
              ? "持续中"
              : e.start.slice(11)) +
          '</time><b style="background:' +
          (category(e.category)?.color || "var(--accent)") +
          '"></b><span><strong>' +
          esc(e.title) +
          "</strong><small>" +
          (!e.all_day
            ? e.start.replace("T", " ").slice(5) +
              " — " +
              (e.finish.slice(0, 10) === day
                ? e.finish.slice(11)
                : e.finish.replace("T", " ").slice(5))
            : "") +
          " " +
          esc(category(e.category)?.name) +
          "</small></span></button>",
      )
      .join("") || empty("calendar", "当天没有日程", "event", "添加日程")
  );
}
function home() {
  const list = tasks("today"),
    done = data.history.filter(
      (h) => h.day === today && h.status === "done",
    ).length;
  const hr = +now.slice(11, 13);
  const greet =
    hr < 6 ? "夜深了" : hr < 12 ? "早上好" : hr < 18 ? "下午好" : "晚上好";
  return (
    '<section class="hero"><h1>' +
    greet +
    "，Spoon</h1><p>今天还有 <strong>" +
    list.length +
    "</strong> 项待办 <span>·</span> 已完成 " +
    done +
    " 项</p></section>" +
    '<div class="split">' +
    card(
      "tasks",
      "今日待办" + badge(list.length),
      list.map((t) => taskRow(t)).join("") ||
        empty("check", "今日待办已清空", "task", "添加任务"),
      ib("task", "plus", "添加任务"),
    ) +
    card(
      "clock",
      "日程时间轴",
      timeline(today),
      ib("event", "plus", "添加日程"),
    ) +
    "</div>" +
    card(
      "devices",
      "设备概览",
      '<div id="overview"></div>',
      '<a href="#devices">全部设备 ' + icon("right") + "</a>",
    )
  );
}
function matrix() {
  const list = tasks("matrix");
  return (
    heading("艾森豪威尔矩阵", filtersHtml()) +
    '<div class="matrix">' +
    quads
      .map((name, i) => {
        const rows = list.filter((t) => quadrant(t) === i + 1);
        return (
          '<article class="q' +
          (i + 1) +
          '" data-quad="' +
          (i + 1) +
          '"><div class="row head"><h3><em>' +
          ["Ⅰ", "Ⅱ", "Ⅲ", "Ⅳ"][i] +
          "</em>" +
          name +
          badge(rows.length) +
          "</h3>" +
          ib("quick", "plus", "快速新增", i + 1) +
          "</div><small>" +
          ["重要且紧急", "重要不紧急", "紧急不重要", "不重要不紧急"][i] +
          "</small>" +
          rows.map((t) => taskRow(t, true)).join("") +
          "</article>"
        );
      })
      .join("") +
    "</div>"
  );
}
function calendar() {
  const first = new Date(month + "-01T12:00"),
    offset = (first.getDay() + 6) % 7,
    count = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
  const appointments = (d) =>
    data.events.filter(
      (e) => e.start.slice(0, 10) <= d && e.finish > d + "T00:00",
    );
  const onDay = (d) => data.tasks.filter((t) => t.calendar.includes(d));
  let html =
    '<div class="calendar">' +
    [...week].map((d) => "<small>" + d + "</small>").join("") +
    '<div style="grid-column:span ' +
    (offset || 1) +
    '" ' +
    (!offset ? "hidden" : "") +
    "></div>";
  for (let i = 1; i <= count; i++) {
    const d = month + "-" + pad(i),
      items = [...appointments(d), ...onDay(d)];
    html += btn(
      "day",
      "<strong>" +
        i +
        "</strong>" +
        items
          .slice(0, 3)
          .map(
            (t) =>
              '<span style="--cat:' +
              (category(t.category)?.color || "var(--accent)") +
              '">' +
              esc(t.title) +
              "</span>",
          )
          .join("") +
        (items.length > 3 ? "<small>+" + (items.length - 3) + "</small>" : ""),
      d,
      (d === today ? "today " : "") + (d === selected ? "selected" : ""),
    );
  }
  return (
    heading(
      "日历",
      '<div class="row">' +
        ib("prev", "left", "上个月") +
        month +
        ib("next", "right", "下个月") +
        btn("reset", "今天") +
        "</div>",
    ) +
    "<article>" +
    html +
    "</div></article>" +
    heading(selected + " " + dayName(selected)) +
    '<div class="split">' +
    card(
      "tasks",
      "任务",
      onDay(selected)
        .map((t) => taskRow(t))
        .join("") || empty("tasks", "没有安排任务"),
      ib("task", "plus", "添加任务"),
    ) +
    card("clock", "日程", timeline(selected), ib("event", "plus", "添加日程")) +
    "</div>"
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
  switch (page) {
    case "today":
      view.innerHTML = home();
      break;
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
              esc(titleOf(h.task)?.title) +
              "</span><span>" +
              { done: "已完成", missed: "漏做", skipped: "已跳过" }[h.status] +
              "</span>" +
              (h.status !== "missed"
                ? btn("undo", "撤销", h.task + "@" + h.day, "link")
                : "") +
              "</div>",
          )
          .join("") || empty("history", "还没有历史记录")) +
        "</article>";
      break;
    case "categories":
      view.innerHTML =
        heading(
          "类别管理",
          btn("category", icon("plus") + "添加类别", "", "link"),
        ) +
        "<article>" +
        (data.categories
          .map(
            (c) =>
              '<div class="row line"><span class="grow">' +
              categoryTag(c.id) +
              "</span><small>排序 " +
              c.position +
              "</small>" +
              ib("category", "edit", "编辑类别", c.id) +
              "</div>",
          )
          .join("") ||
          empty("categories", "为生活和工作添加分类", "category", "添加类别")) +
        "</article>";
      break;
    default:
      view.innerHTML =
        heading(pages[page], btn("refresh", "刷新", "", "link")) +
        '<div id="hardware"></div>';
  }
  hardware();
}
async function load() {
  const n = ++loading;
  const result = await api("planner" + (month ? "?month=" + month : ""));
  if (n !== loading) return;
  data = result;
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
function subRow(s) {
  return (
    '<div class="row sub"><input aria-label="子任务完成" type="checkbox" ' +
    (s.done ? "checked" : "") +
    '><input aria-label="子任务名称" placeholder="子任务名称" value="' +
    esc(s.title) +
    '" required>' +
    ib("removeSub", "close", "移除子任务") +
    "</div>"
  );
}
function editor(isTask, id, q) {
  const t = (isTask ? titleOf(id) : eventOf(id)) || {},
    date = page === "calendar" ? selected : today;
  const levels = { 1: "1 · 低", 2: "2 · 较低", 3: "3 · 较高", 4: "4 · 高" };
  const body =
    field(
      "title",
      "名称",
      t.title,
      "text",
      'required maxlength="200" placeholder="输入名称"',
    ) +
    (isTask
      ? '<div class="pair">' +
        field("start", "开始日期", t.start || date, "date", "required") +
        field("due", "截止时间", t.due, "datetime-local") +
        "</div>" +
        '<div class="pair">' +
        select(
          "importance",
          "重要性",
          levels,
          t.importance || (q <= 2 ? 3 : 2),
        ) +
        select(
          "urgency",
          "紧急性",
          levels,
          t.urgency || (q % 2 === 1 ? 3 : 2),
        ) +
        "</div>" +
        '<div class="pair">' +
        select("kind", "重复", rules, t.kind || "once") +
        '<div id="until">' +
        field("until", "重复至（含当天）", t.until, "date") +
        "</div></div>" +
        '<div id="weekly">' +
        [...week]
          .map(
            (w, i) =>
              '<label><input type="checkbox" name="weekday" value="' +
              (1 << i) +
              '" ' +
              (t.weekdays & (1 << i) ? "checked" : "") +
              ">" +
              w +
              "</label>",
          )
          .join("") +
        "</div>" +
        '<div id="interval">' +
        field("step", "间隔天数", t.step || 2, "number", 'min="1" max="3650"') +
        "</div>"
      : '<label><input type="checkbox" name="all_day" ' +
        (t.all_day ? "checked" : "") +
        '> 全天</label><div class="pair">' +
        field(
          "start",
          "开始",
          t.start || date + "T09:00",
          "datetime-local",
          "required",
        ) +
        field(
          "finish",
          "结束",
          t.finish || date + "T10:00",
          "datetime-local",
          "required",
        ) +
        "</div>") +
    '<div class="pair">' +
    select(
      "category",
      "类别",
      { "": "未分类", ...catOptions() },
      id ? (t.category ?? "") : filters.category,
    ) +
    field("tags", "标签（逗号分隔）", t.tags?.join(", ")) +
    "</div>" +
    '<label>备注<textarea rows="2" name="notes">' +
    esc(t.notes) +
    "</textarea></label>" +
    (isTask
      ? '<div id="subs">' +
        (t.subtasks || []).map(subRow).join("") +
        "</div>" +
        btn("addSub", icon("plus") + "添加子任务", "", "link")
      : "");
  modal(
    (id ? "编辑" : "新建") + (isTask ? "任务" : "日程"),
    form(isTask ? "tasks" : "events", id, body),
  );
  conditional();
}
function conditional() {
  const repeat = $("[name=kind]");
  if (repeat) {
    $("#weekly").hidden = repeat.value !== "weekly";
    $("#interval").hidden = repeat.value !== "interval";
    $("#until").hidden = repeat.value === "once";
  }
  const all = $("[name=all_day]");
  if (all)
    for (const k of ["start", "finish"]) {
      const el = $("[name=" + k + "]"),
        val = el.value;
      el.type = all.checked ? "date" : "datetime-local";
      el.value = all.checked
        ? val.slice(0, 10)
        : val.length === 10
          ? val + (k === "start" ? "T09:00" : "T10:00")
          : val;
    }
}
function actions(id) {
  const t = titleOf(id);
  modal(
    t.title,
    "<p>重要性 " +
      t.importance +
      "　紧急性 " +
      t.urgency +
      '</p><div class="choices">' +
      quads
        .map((n, i) =>
          btn(
            "move",
            (quadrant(t) === i + 1 ? icon("check") : "") + n,
            id + "@" + (i + 1),
            "q" + (i + 1),
          ),
        )
        .join("") +
      "</div>" +
      t.subtasks
        .map(
          (s, i) =>
            '<label><input type="checkbox" data-sub="' +
            id +
            "@" +
            i +
            '" ' +
            (s.done ? "checked" : "") +
            "> " +
            esc(s.title) +
            "</label>",
        )
        .join("") +
      '<div class="row wrap">' +
      btn("task", "编辑", id, "link") +
      (t.mode === "active"
        ? (t.current && (page !== "calendar" || selected === t.current)
            ? btn("skipped", "跳过本次", id)
            : "") + (t.kind !== "once" ? btn("pause", "暂停重复", id) : "")
        : btn("resume", "恢复", id, "link")) +
      (t.mode !== "archived" ? btn("archive", "归档", id) : "") +
      "</div>",
  );
}
async function change(id, action, extra = {}) {
  await api("tasks/" + id + "/change", {
    action,
    day: titleOf(id).current,
    ...extra,
  });
  dialog.close();
  await load();
}
async function submit(f) {
  const kind = f.dataset.kind,
    id = f.dataset.id;
  const values = new FormData(f),
    v = Object.fromEntries(values);
  v.id = kind === "devices" ? id : +id;
  if (kind === "tasks" || kind === "events") {
    v.tags = v.tags
      .split(/[,，]/)
      .map((s) => s.trim())
      .filter(Boolean);
    v.category = +v.category || null;
    if (kind === "tasks") {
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
      v.all_day = !!v.all_day;
      if (v.all_day) {
        v.start += "T00:00";
        v.finish += "T23:59";
      }
    }
  }
  if (kind === "categories") v.position = +v.position;
  await api(kind, v);
  dialog.close();
  if (kind === "devices") await refresh("devices");
  else await load();
  toast("已保存");
}
function status(online, label) {
  return (
    '<span class="status ' +
    (online ? "online" : "") +
    '"><b></b>' +
    esc(label || (online ? "在线" : "离线")) +
    "</span>"
  );
}
function wakeButton(d) {
  return pending.has(d.id)
    ? "<small>等待上线…</small>"
    : d.mac && !d.online
      ? btn("wake", icon("power") + "唤醒", d.id, "soft")
      : "";
}
function hardware() {
  const overview = $("#overview"),
    grid = $("#hardware");
  const running = containers?.filter((c) => c.state === "running").length;
  if (overview) {
    const pc = devices?.find((d) => d.mac);
    const counts = devices
      ? devices.filter((d) => d.online).length +
        " / " +
        devices.length +
        " 台在线"
      : errors.devices || "正在连接…";
    overview.innerHTML =
      '<a href="#devices">' +
      icon("devices") +
      "<div><small>Tailscale</small><strong>" +
      esc(counts) +
      "</strong></div></a>" +
      '<a href="#containers">' +
      icon("containers") +
      "<div><small>Docker</small><strong>" +
      esc(
        containers
          ? running + " / " + containers.length + " 个运行中"
          : errors.containers || "正在连接…",
      ) +
      "</strong></div></a>" +
      (pc
        ? "<div>" +
          icon("power") +
          "<div><small>" +
          esc(pc.alias || pc.name) +
          "</small>" +
          status(pc.online) +
          "</div>" +
          wakeButton(pc) +
          "</div>"
        : "");
  }
  if (!grid) return;
  if (errors[page]) {
    grid.innerHTML = "<article>" + esc(errors[page]) + "</article>";
    return;
  }
  if (page === "devices") {
    grid.innerHTML = devices
      ? '<div class="deviceGrid">' +
        devices
          .map(
            (d) =>
              '<article><div class="row head"><h3>' +
              icon("devices") +
              esc(d.alias || d.name) +
              "</h3>" +
              ib("device", "edit", "设备设置", d.id) +
              "</div>" +
              "<p>" +
              esc(d.name) +
              " · " +
              esc(d.os) +
              "</p><code>" +
              esc(d.ip) +
              '</code><p class="minor">' +
              (d.online
                ? esc(d.link || "连接方式未知")
                : "最近可见 " + localTime(d.last)) +
              '</p><div class="row">' +
              status(d.online) +
              wakeButton(d) +
              "</div></article>",
          )
          .join("") +
        "</div>"
      : '<article aria-busy="true"></article>';
  } else {
    grid.innerHTML = containers
      ? containers
          .map(
            (c) =>
              '<article class="containerItem"><div class="row head"><h3>' +
              icon("containers") +
              esc(c.name) +
              "</h3>" +
              status(c.state === "running", c.state) +
              "</div><code>" +
              esc(c.image) +
              '</code><div class="facts">' +
              [
                ["健康", c.health],
                ["端口", c.ports],
                ["启动时间", localTime(c.started)],
                ["CPU", c.cpu],
                ["内存", c.memory],
                ["Compose", c.project],
              ]
                .map(
                  ([k, v]) =>
                    "<div><small>" + k + "</small>" + esc(v || "—") + "</div>",
                )
                .join("") +
              '</div><div class="row wrap">' +
              btn("logs", "最近日志", c.name) +
              (c.self
                ? "<small>由宿主机维护</small>"
                : (c.state === "running"
                    ? btn("restart", "重启", c.name) +
                      btn("stop", "停止", c.name, "danger")
                    : btn("start", "启动", c.name, "link")) +
                  (c.managed
                    ? btn(
                        "check",
                        checking.has(c.name) ? "正在检查…" : "检查更新",
                        c.name,
                        "soft",
                      )
                    : "<small>未登记更新配置</small>")) +
              "</div></article>",
          )
          .join("") || empty("containers", "没有容器")
      : '<article aria-busy="true"></article>';
  }
}
const localTime = (s) =>
  s && !s.startsWith("0001")
    ? new Date(s).toLocaleString("zh-CN", { hour12: false })
    : "—";
const errors = {},
  inflight = {};
async function refresh(which) {
  if (inflight[which]) return inflight[which];
  inflight[which] = (async () => {
    try {
      const result = await api(which);
      errors[which] = "";
      if (which === "devices") {
        devices = result;
        for (const [id, start] of pending)
          if (device(id)?.online || Date.now() - start >= 120000) {
            pending.delete(id);
            toast(
              device(id)?.online ? "设备已上线" : "等待超时，请检查设备状态",
            );
          }
      } else containers = result;
    } catch (e) {
      errors[which] = e.message;
      if (which === "devices") devices = null;
      else containers = null;
    } finally {
      delete inflight[which];
      hardware();
    }
  })();
  return inflight[which];
}
async function control(act, id) {
  if (checking.has(id)) return;
  if (act === "check" || act === "update") checking.add(id);
  try {
    if (
      !["logs", "check"].includes(act) &&
      !confirm(
        "确定" +
          {
            stop: "停止",
            start: "启动",
            restart: "重启",
            update: "更新并重建",
          }[act] +
          " " +
          id +
          "？" +
          (act === "update"
            ? " 请先备份应用数据，镜像回退不会恢复数据库。"
            : ""),
      )
    )
      return;
    hardware();
    if (act === "update")
      modal("正在更新 " + id, '<p aria-busy="true">等待健康检查</p>');
    const r = await api("containers/" + id + "/" + act, {});
    if (act === "logs")
      modal(id + " · 最近日志", "<pre>" + esc(r.text) + "</pre>");
    else if (act === "check" && r.available)
      modal(
        "发现新镜像 · " + id,
        "<p>" +
          esc(r.message) +
          "</p>" +
          btn("update", "确认更新", id, "primary"),
      );
    else {
      dialog.close();
      toast(r.message);
      await refresh("containers");
    }
  } catch (e) {
    modal("操作失败", '<p class="late">' + esc(e.message) + "</p>");
  } finally {
    checking.delete(id);
    hardware();
  }
}
async function handle(act, id, b) {
  const [key, value] = id.split("@");
  switch (act) {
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
        '<div class="choices">' +
          btn("task", icon("tasks") + "任务") +
          btn("event", icon("calendar") + "日程") +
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
      await change(key, "undo", { day: value });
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
          "</div><hr><h3>最近操作</h3>" +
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
  page = Object.hasOwn(pages, location.hash.slice(1))
    ? location.hash.slice(1)
    : "today";
  dialog.close();
  window.scrollTo(0, 0);
  render();
  if (["containers", "devices"].includes(page)) refresh(page);
}
$$("[data-icon]").forEach((e) => (e.outerHTML = icon(e.dataset.icon)));
$("#nav").innerHTML = Object.entries(pages)
  .map(
    ([k, v]) =>
      (({
        today: "<small>个人事务</small>",
        containers: "<small>家庭服务</small>",
        categories: "<hr>",
      })[k] || "") +
      '<a href="#' +
      k +
      '">' +
      icon(k) +
      v +
      "</a>",
  )
  .join("");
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
    if (!dialog.open) load().catch(report);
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
