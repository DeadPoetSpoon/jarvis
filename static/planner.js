"use strict";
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
            ? active(t) &&
              (!!t.current ||
                t.start > today ||
                !data.history.some(
                  (h) => h.task === t.id && h.status === "done",
                ))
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
function occursOn(e, d) {
  return e.yearly
    ? d >= e.start.slice(0, 10) && d.slice(5) === e.start.slice(5, 10)
    : e.start.slice(0, 10) <= d && e.finish > d + "T00:00";
}
function timeline(day) {
  const events = data.events.filter((e) => occursOn(e, day));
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
    reminders() +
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
    '<article id="homeMemos"></article>' +
    '<article id="reading"></article>' +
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
  const appointments = (d) => data.events.filter((e) => occursOn(e, d));
  const done = new Set(
    data.history
      .filter((h) => h.status === "done")
      .map((h) => h.task + "@" + h.day),
  );
  const onDay = (d) =>
    data.tasks.filter(
      (t) =>
        t.calendar.includes(d) &&
        (t.current === d || !done.has(t.id + "@" + d)),
    );
  const completedRows = data.history
    .filter((h) => h.day === selected && h.status === "done")
    .map((h) => {
      const task = titleOf(h.task);
      const title = (h.snapshot && JSON.parse(h.snapshot).title) || task.title;
      return (
        '<div class="task" data-completed="' +
        h.id +
        '">' +
        icon("check") +
        '<button class="item" data-do="' +
        (h.snapshot ? "snapshot" : "task") +
        '" data-id="' +
        (h.snapshot ? h.id : task.id) +
        '"><strong>' +
        esc(title) +
        '</strong><span class="meta">已完成</span></button>' +
        (task.mode === "active"
          ? btn("undo", "撤销", h.task + "@" + h.day + "@" + h.id, "link")
          : "") +
        "</div>"
      );
    })
    .join("");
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
      items = [
        ...appointments(d),
        ...onDay(d),
        ...fin.pending.filter((p) => p.day === d),
      ];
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
    reminders(selected) +
    '<div class="split">' +
    card(
      "tasks",
      "任务",
      onDay(selected)
        .map((t) => taskRow(t))
        .join("") + completedRows || empty("tasks", "没有安排任务"),
      ib("task", "plus", "添加任务"),
    ) +
    card("clock", "日程", timeline(selected), ib("event", "plus", "添加日程")) +
    "</div>"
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
        field(
          "step",
          "间隔天数 / 周数",
          t.step || 1,
          "number",
          'min="1" max="3650"',
        ) +
        "</div>" +
        '<div id="relative">' +
        checkField("from_completion", "按完成日期顺延", t.from_completion) +
        "</div>"
      : checkField("yearly", "每年重复", t.yearly) +
        '<label><input type="checkbox" name="all_day" ' +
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
    field(
      "tags",
      "标签（逗号分隔）",
      t.tags?.join(", "),
      "text",
      'list="known-tags"',
    ) +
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
  const links = fin.transactions.filter(
    (r) => id && (isTask ? r.task : r.event) === +id,
  );
  if (links.length)
    panel.insertAdjacentHTML(
      "beforeend",
      "<hr><h3>关联流水</h3>" + ledgerRows(links),
    );
  conditional();
}
function conditional() {
  const repeat = $("[name=kind]");
  if (repeat && $("#weekly")) {
    $("#weekly").hidden = repeat.value !== "weekly";
    $("#interval").hidden = !["interval", "weekly"].includes(repeat.value);
    $("#relative").hidden = repeat.value === "once";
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
