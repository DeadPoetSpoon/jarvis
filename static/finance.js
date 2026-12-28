"use strict";
const money = new Intl.NumberFormat("zh-CN", {
  style: "currency",
  currency: "CNY",
});
const yuan = (n) => money.format((n || 0) / 100),
  decimal = (n) => (n == null ? "" : (n / 100).toFixed(2));
function cents(s) {
  if (!s) return 0;
  if (!/^-?\d+(\.\d{1,2})?$/.test(s)) throw Error("金额最多两位小数");
  const [i, f = ""] = s.replace("-", "").split(".");
  return (
    (s.startsWith("-") ? -1 : 1) * (Number(i) * 100 + Number(f.padEnd(2, "0")))
  );
}
const financePages = {
  finance: "财务概览",
  accounts: "账户",
  budgets: "预算",
  subscriptions: "订阅",
  loans: "借款",
  transactions: "流水",
};
const kinds = {
  income: "收入",
  expense: "支出",
  transfer: "转账",
  borrowed: "借入",
  lent: "借出",
  repay: "还款",
  collect: "收款",
  adjust: "余额校准",
};
const accountKinds = {
  cash: "现金",
  checking: "银行卡",
  savings: "储蓄",
  credit: "信用卡",
  alipay: "支付宝",
  wechat: "微信",
  other: "其他",
  unassigned: "待归类",
};
const periods = { week: "本周", month: "本月", year: "本年", custom: "自定义" };
let rankTags = false;
let fin,
  range = "month",
  anchor,
  from,
  to,
  criteria = {},
  ledgerPage = 0,
  charts = [],
  echartsReady;
const localDate = (s) => new Date(s + "T12:00");
const plusDays = (s, n) => {
  const d = localDate(s);
  d.setDate(d.getDate() + n);
  return iso(d);
};
const plusMonths = (s, n, desired = +s.slice(8)) => {
  const d = localDate(s);
  d.setDate(1);
  d.setMonth(d.getMonth() + n);
  d.setDate(
    Math.min(desired, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()),
  );
  return iso(d);
};
function windowFor(r, s) {
  if (r === "week") {
    const a = plusDays(s, -((localDate(s).getDay() + 6) % 7));
    return [a, plusDays(a, 6)];
  }
  if (r === "year") return [s.slice(0, 4) + "-01-01", s.slice(0, 4) + "-12-31"];
  const a = s.slice(0, 7) + "-01";
  return [a, plusDays(plusMonths(a, 1), -1)];
}
function setRange(r, s = today) {
  range = r;
  anchor = s;
  if (r !== "custom") [from, to] = windowFor(r, s);
  ledgerPage = 0;
}
const findFin = (resource, id) => fin[resource].find((x) => x.id === +id);
const accountName = (id) => findFin("accounts", id)?.name || "未指定";
const categoryName = (id) => {
  const c = category(id);
  return c
    ? (c.parent ? category(c.parent)?.name + " / " : "") + c.name
    : "未分类";
};
const finTags = (resource, id) =>
  fin.tags
    .filter((t) => t.resource === resource && t.target === id)
    .map((t) => t.name);
const matchCategory = (t, id) =>
  id === "0"
    ? t.category == null
    : !id || t.category === +id || category(t.category)?.parent === +id;
const matches = (t) =>
  (!criteria.account ||
    [t.account, t.destination].includes(+criteria.account)) &&
  matchCategory(t, criteria.category) &&
  (!criteria.tag || finTags("transactions", t.id).includes(criteria.tag)) &&
  (!criteria.kind || t.kind === criteria.kind) &&
  (!criteria.q ||
    [
      t.title,
      t.notes,
      categoryName(t.category),
      ...finTags("transactions", t.id),
    ]
      .join(" ")
      .toLowerCase()
      .includes(criteria.q.toLowerCase()));
const rowsFor = (a, b) =>
  fin.transactions.filter((t) => t.day >= a && t.day <= b && matches(t));
const sum = (list, fn) => list.reduce((n, x) => n + fn(x), 0);
const inc = (t) => Math.max(t.flow, 0),
  out = (t) => Math.max(-t.flow, 0);
const metric = (k, v, h = "") =>
  '<div class="metric"><small>' +
  esc(k) +
  "</small><strong>" +
  esc(v) +
  "</strong><small>" +
  esc(h) +
  "</small></div>";
const metrics = (...cells) =>
  '<div class="metrics">' + cells.join("") + "</div>";
const panels = (label, content, action = "") =>
  '<article><div class="row head"><h3>' +
  esc(label) +
  "</h3>" +
  action +
  "</div>" +
  content +
  "</article>";
const optionsFor = (list, label) =>
  Object.fromEntries(list.map((t) => [t.id, label(t)]));
const acctOptions = (id) =>
  optionsFor(
    fin.accounts.filter((a) => !a.archived || a.id === id),
    (a) => a.name,
  );
const budgetMonth = () => anchor.slice(0, 7);
function filterBar(detail = false) {
  const selectFilter = (name, label, dict) =>
    '<select aria-label="' +
    label +
    '" data-ff="' +
    name +
    '"><option value="">' +
    label +
    "</option>" +
    options(dict, criteria[name]) +
    "</select>";
  return (
    '<div class="filters financeFilters"><div class="seg">' +
    Object.entries(periods)
      .map(([k, v]) => btn("frange", v, k, k === range ? "soft" : ""))
      .join("") +
    "</div>" +
    (range === "custom"
      ? '<input type="date" aria-label="起始日期" data-date="from" value="' +
        from +
        '"><input type="date" aria-label="结束日期" data-date="to" value="' +
        to +
        '">'
      : '<div class="row">' +
        ib("fprev", "left", "上一期") +
        esc(
          range === "week"
            ? from + " ~ " + to
            : range === "year"
              ? anchor.slice(0, 4)
              : budgetMonth(),
        ) +
        ib("fnext", "right", "下一期") +
        "</div>") +
    selectFilter(
      "account",
      "全部账户",
      optionsFor(fin.accounts, (a) => a.name),
    ) +
    selectFilter("category", "全部类别", catOptions("finance")) +
    selectFilter(
      "tag",
      "全部标签",
      Object.fromEntries(data.tags.map((t) => [t, t])),
    ) +
    (detail
      ? selectFilter("kind", "收支类型", kinds) +
        '<input type="search" placeholder="搜索后按回车" data-ff="q" value="' +
        esc(criteria.q) +
        '">'
      : "") +
    btn("freset", "重置", "", "link") +
    "</div>"
  );
}
function worth(end) {
  const totals = new Map(fin.accounts.map((a) => [a.id, a.opening]));
  const debts = new Map(
    fin.loans.map((l) => [l.id, l.start <= end ? l.principal : 0]),
  );
  for (const t of fin.transactions)
    if (!t.pending && t.day <= end) {
      totals.set(t.account, totals.get(t.account) + t.delta);
      if (t.destination)
        totals.set(t.destination, totals.get(t.destination) + t.amount);
      if (t.loan && t.seq > 0)
        debts.set(t.loan, debts.get(t.loan) - t.amount + t.interest);
    }
  let asset = 0,
    debt = 0;
  for (const n of totals.values())
    if (n > 0) asset += n;
    else debt -= n;
  for (const l of fin.loans)
    if (l.direction === "lent") asset += debts.get(l.id);
    else debt += debts.get(l.id);
  return { asset, debt, net: asset - debt };
}
function ledgerRows(rows) {
  if (!rows.length) return empty("history", "这个范围内没有流水");
  return (
    '<div class="journal">' +
    rows
      .map(
        (t) =>
          '<button data-do="fentry" data-id="' +
          t.id +
          '"><span class="kind ' +
          (t.flow > 0 ? "positive" : t.flow < 0 ? "negative" : "") +
          '">' +
          kinds[t.kind] +
          '</span><span class="grow"><strong>' +
          esc(t.title) +
          "</strong><small>" +
          t.day +
          " · " +
          esc(accountName(t.account)) +
          (t.destination ? " → " + esc(accountName(t.destination)) : "") +
          " · " +
          esc(categoryName(t.category)) +
          " " +
          esc(
            finTags("transactions", t.id)
              .map((x) => "#" + x)
              .join(" "),
          ) +
          '</small></span><span class="amount ' +
          (t.delta > 0 ? "positive" : "") +
          '">' +
          (t.pending ? "待确认 · " : "") +
          yuan(t.delta) +
          "</span></button>",
      )
      .join("") +
    "</div>"
  );
}
function ledger() {
  const rows = rowsFor(from, to);
  const n = Math.max(1, Math.ceil(rows.length / 30));
  ledgerPage = Math.max(0, Math.min(n - 1, ledgerPage));
  return (
    filterBar(true) +
    panels(
      rows.length + " 笔流水",
      ledgerRows(rows.slice(30 * ledgerPage, 30 * ledgerPage + 30)) +
        '<div class="row pager">' +
        ib("fpage", "left", "上一页", -1) +
        (ledgerPage + 1) +
        " / " +
        n +
        ib("fpage", "right", "下一页", 1) +
        "</div>",
      btn("fcsv", "导出 CSV", "", "link"),
    )
  );
}
function downloadCsv() {
  const cell = (v) => {
    const s = String(v ?? "");
    return (
      '"' +
      (/^[=+@\-\t\r]/.test(s) && typeof v !== "number" ? "'" : "") +
      s.replaceAll('"', '""') +
      '"'
    );
  };
  const body = [
    [
      "日期",
      "类型",
      "名称",
      "金额",
      "利息",
      "账户",
      "转入账户",
      "类别",
      "标签",
      "状态",
      "备注",
    ],
    ...rowsFor(from, to).map((t) => [
      t.day,
      kinds[t.kind],
      t.title,
      t.delta / 100,
      t.interest / 100,
      accountName(t.account),
      t.destination ? accountName(t.destination) : "",
      categoryName(t.category),
      finTags("transactions", t.id).join(" "),
      t.pending ? "待确认" : "已入账",
      t.notes,
    ]),
  ]
    .map((r) => r.map(cell).join(","))
    .join("\r\n");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(
    new Blob(["\uFEFF", body], { type: "text/csv;charset=utf-8" }),
  );
  a.download = from + "_" + to + ".csv";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
function reminders(day) {
  return (fin?.pending || [])
    .filter((x) => (day ? x.day === day : x.day <= plusDays(today, x.remind)))
    .map(
      (x) =>
        '<button class="reminder" data-do="fdue" data-id="' +
        x.kind +
        "@" +
        x.id +
        "@" +
        x.day +
        '">' +
        icon("clock") +
        esc(x.title) +
        " · " +
        x.day +
        " <span>待确认</span></button>",
    )
    .join("");
}
function upcoming(days = 30) {
  const end = plusDays(today, days);
  return (
    fin.pending
      .filter((x) => x.day <= end)
      .map((p) =>
        btn(
          "fdue",
          "<span>" +
            esc(p.title) +
            "</span><small>" +
            p.day +
            (p.day <= today ? " · 待确认" : "") +
            "</small>",
          p.kind + "@" + p.id + "@" + p.day,
          "scheduleLine",
        ),
      )
      .join("") || "<small>近期没有待确认事项</small>"
  );
}
function progress(title, actual, limit, goal = false) {
  const ratio = limit ? actual / limit : 0;
  return (
    '<div class="progressRow"><div class="row"><strong>' +
    esc(title) +
    "</strong><span>" +
    yuan(actual) +
    " / " +
    yuan(limit) +
    '</span></div><progress class="' +
    (goal ? "saving" : ratio > 1 ? "over" : ratio >= 0.8 ? "warning" : "") +
    '" max="100" value="' +
    Math.max(0, Math.min(100, ratio * 100)) +
    '"></progress><small>' +
    (limit ? (ratio * 100).toFixed(1) + "% · " : "") +
    (goal
      ? "距目标 " + yuan(Math.max(0, limit - actual))
      : actual > limit
        ? "已超出 " + yuan(actual - limit)
        : "剩余 " + yuan(limit - actual)) +
    "</small></div>"
  );
}
function budgetFor(m) {
  const b = fin.budgets.find((x) => x.month <= m);
  return { ...b, limits: fin.limits.filter((l) => l.month === b?.month) };
}
function budgetView(compact = false) {
  const m = budgetMonth(),
    b = budgetFor(m);
  const [a, z] = windowFor("month", anchor);
  const rows = fin.transactions.filter(
    (t) => !t.pending && t.day >= a && t.day <= z,
  );
  const used = sum(rows, out),
    net = sum(rows, (t) => t.flow);
  const days = +z.slice(8),
    elapsed = today < a ? 0 : today > z ? days : +today.slice(8);
  const total = b.total || 0;
  const costs = b.limits
    .map((l) => ({
      ...l,
      used: sum(
        rows.filter((t) => matchCategory(t, l.category)),
        out,
      ),
    }))
    .sort(
      (x, y) => y.used / Math.max(1, y.amount) - x.used / Math.max(1, x.amount),
    );
  const projected = fin.pending.filter((p) => p.day >= a && p.day <= z);
  const future = sum(projected, (p) =>
    p.kind === "subscription"
      ? findFin("subscriptions", p.id).amount
      : p.kind === "loan"
        ? sum(
            fin.installments.filter(
              (i) =>
                i.loan === p.id &&
                i.day === p.day &&
                findFin("loans", p.id).direction === "borrowed",
            ),
            (i) => i.principal + i.interest,
          )
        : Math.max(0, -findFin("transactions", p.id).delta),
  );
  return (
    (compact
      ? ""
      : '<div class="row budgetNav">' +
        ib("fbprev", "left", "上月") +
        '<input type="month" aria-label="预算月份" value="' +
        m +
        '" min="1900-01" max="2199-12">' +
        ib("fbnext", "right", "下月") +
        btn("fbtoday", "本月", "", "link") +
        "</div>" +
        metrics(
          metric("实际支出", yuan(used)),
          metric(
            "每日可用",
            yuan(
              Math.max(
                0,
                Math.floor((total - used) / Math.max(1, days - elapsed + 1)),
              ),
            ),
          ),
          metric(
            "预计月底支出",
            yuan(elapsed ? Math.round((used * days) / elapsed) : 0),
          ),
          metric("另待支付（含本金）", yuan(future)),
        )) +
    panels(
      m + " 月度预算",
      b.month
        ? (m !== b.month ? "<small>沿用 " + b.month + " 的预算</small>" : "") +
            progress("总预算", used, total) +
            progress("储蓄目标", net, b.savings || 0, true) +
            costs
              .slice(0, compact ? 3 : undefined)
              .map((l) => progress(categoryName(l.category), l.used, l.amount))
              .join("")
        : empty("categories", "还没有预算", "fbudget", "设置预算"),
      btn("fbudget", "调整预算", "", "link"),
    )
  );
}
function accountsView() {
  return (
    '<div class="deviceGrid">' +
    fin.accounts
      .map((a) =>
        panels(
          (a.icon || "") + " " + a.name,
          "<small>" +
            esc(accountKinds[a.kind] || a.kind) +
            (a.archived ? " · 已归档" : "") +
            '</small><h2 style="color:' +
            a.color +
            '">' +
            yuan(a.balance) +
            "</h2>" +
            (a.kind === "credit"
              ? "<p>额度 " +
                yuan(a.credit_limit) +
                " · 账单日 " +
                (a.bill_day || "—") +
                " · 还款日 " +
                (a.pay_day || "—") +
                "</p>"
              : "") +
            '<div class="row">' +
            btn("faccountRows", "查看流水", a.id, "link") +
            btn("fadjust", "校准余额", a.id) +
            "</div>",
          ib("faccount", "edit", "编辑账户", a.id),
        ),
      )
      .join("") +
    "</div>" +
    btn("faccount", icon("plus") + "新增账户", "", "soft")
  );
}
const subActive = (s) =>
  s.state === "active" &&
  s.remaining !== 0 &&
  (!s.until_day || s.next_day <= s.until_day);
function subscriptionsView() {
  const live = fin.subscriptions.filter(subActive);
  const annual = sum(live, (s) => (s.amount * 12) / s.cycle);
  return (
    metrics(
      metric("使用中", live.length),
      metric("月均费用", yuan(Math.round(annual / 12))),
      metric("年化费用", yuan(Math.round(annual))),
    ) +
    panels(
      "订阅管理",
      fin.subscriptions
        .map(
          (s) =>
            '<div class="row line wrap"><span class="grow"><strong>' +
            esc(s.icon) +
            " " +
            esc(s.title) +
            "</strong><small>" +
            esc(accountName(s.account)) +
            " · " +
            (subActive(s)
              ? s.next_day + " 续费"
              : s.state === "paused"
                ? "已暂停"
                : s.state === "cancelled"
                  ? "已取消"
                  : "已结束") +
            "</small></span><span>" +
            yuan(s.amount) +
            " / " +
            s.cycle +
            " 个月</span>" +
            (subActive(s)
              ? btn(
                  "fdue",
                  "续费",
                  "subscription@" + s.id + "@" + s.next_day,
                  "soft",
                )
              : "") +
            ib("fsub", "edit", "编辑订阅", s.id) +
            "</div>",
        )
        .join("") || "<small>还没有订阅</small>",
      btn("fsub", "新增订阅", "", "link"),
    ) +
    panels(
      "未来一年续费日历",
      live
        .flatMap((s) => {
          let d = s.next_day,
            items = [];
          for (
            let i = 0;
            i < 120 &&
            d <= plusMonths(today, 12) &&
            (!s.until_day || d <= s.until_day) &&
            (s.remaining === null || s.remaining > i);
            i++
          ) {
            items.push({ day: d, title: s.title, amount: s.amount });
            d = plusMonths(d, s.cycle, s.anchor);
          }
          return items;
        })
        .sort((a, b) => a.day.localeCompare(b.day))
        .map(
          (p) =>
            '<div class="row line">' +
            p.day +
            '<span class="grow">' +
            esc(p.title) +
            "</span>" +
            yuan(p.amount) +
            "</div>",
        )
        .join("") || "<small>暂无计划</small>",
    )
  );
}
function loansView() {
  return panels(
    "借款管理",
    fin.loans
      .map((l) => {
        const items = fin.installments.filter((i) => i.loan === l.id),
          paid = items.filter((i) => i.entry),
          next = items.find((i) => !i.entry),
          rest = l.principal - sum(paid, (i) => i.principal);
        return (
          '<section class="loan"><div class="row"><h3>' +
          esc(l.title) +
          "</h3>" +
          ib("floan", "edit", "编辑借款", l.id) +
          "</div><small>" +
          esc(l.party) +
          " · " +
          (l.direction === "borrowed" ? "借入" : "借出") +
          " · " +
          ({ variable: "浮动", fixed: "固定", none: "无息" }[l.mode] || "") +
          " " +
          decimal(l.rate) +
          "% · " +
          (next ? "预计 " + items.at(-1).day + " 结清" : "已结清") +
          "</small>" +
          metrics(
            metric("剩余本金", yuan(rest)),
            metric(
              "已付 / 已收",
              yuan(sum(paid, (i) => i.principal + i.interest)),
            ),
            metric("累计利息", yuan(sum(paid, (i) => i.interest))),
          ) +
          (next
            ? btn(
                "fdue",
                "确认分期 / 提前结清",
                "loan@" + l.id + "@" + next.day,
                "soft",
              )
            : "") +
          "<details><summary>还款计划 · " +
          paid.length +
          " / " +
          items.length +
          ' 期</summary><div class="scroll"><table><thead><tr><th>期次</th><th>应还日</th><th>本金</th><th>利息</th><th>剩余</th></tr></thead><tbody>' +
          items
            .map(
              (i) =>
                "<tr><td>" +
                i.seq +
                (i.entry ? " ✓" : "") +
                "</td><td>" +
                i.day +
                "</td><td>" +
                yuan(i.principal) +
                "</td><td>" +
                yuan(i.interest) +
                "</td><td>" +
                yuan(i.balance) +
                "</td></tr>",
            )
            .join("") +
          "</tbody></table></div></details></section>"
        );
      })
      .join("") || "<small>还没有借款</small>",
    btn("floan", "新增借款", "", "link"),
  );
}
function overview() {
  const rows = rowsFor(from, to).filter((t) => !t.pending);
  const diff = Math.round((localDate(to) - localDate(from)) / 86400000) + 1;
  const [a, z] =
    range === "custom"
      ? [plusDays(from, -diff), plusDays(from, -1)]
      : windowFor(
          range,
          range === "week"
            ? plusDays(from, -7)
            : plusMonths(from, range === "year" ? -12 : -1),
        );
  const past = rowsFor(a, z).filter((t) => !t.pending);
  const change = (fn) => "较上期 " + yuan(sum(rows, fn) - sum(past, fn));
  const w = worth(to < today ? to : today);
  const chart = (label, id) =>
    panels(
      label,
      '<div class="chart" id="' + id + '" aria-label="' + label + '"></div>',
    );
  return (
    filterBar() +
    metrics(
      metric("总资产", yuan(w.asset)),
      metric("总负债", yuan(w.debt)),
      metric("净资产", yuan(w.net), "全部账户"),
      metric(
        "期间结余",
        yuan(sum(rows, (t) => t.flow)),
        change((t) => t.flow),
      ),
    ) +
    '<div class="split">' +
    chart(
      "收入 " + yuan(sum(rows, inc)) + " · 支出 " + yuan(sum(rows, out)),
      "trend",
    ) +
    chart("支出构成", "donut") +
    "</div><small>收入" +
    change(inc) +
    "　支出" +
    change(out) +
    "　·　点击图表查看流水</small>" +
    '<div class="split">' +
    chart("净资产与累计结余", "net") +
    panels(
      "消费排行",
      '<div class="chart" id="rank"></div>',
      btn("frank", rankTags ? "切换为类别" : "切换为标签", "", "link"),
    ) +
    "</div>" +
    chart("消费日历 · 金额与笔数", "heat") +
    '<div class="split">' +
    budgetView(true) +
    panels("待确认与未来 30 天", upcoming()) +
    "</div>" +
    panels(
      "最近流水",
      ledgerRows(rows.slice(0, 6)),
      '<a href="#transactions">全部流水 ›</a>',
    )
  );
}
function showRows(f, a = from, b = to) {
  criteria = { ...criteria, ...f };
  range = "custom";
  from = a;
  to = b;
  ledgerPage = 0;
  if (page === "transactions") render();
  else location.hash = "transactions";
}
function destroyCharts() {
  for (const chart of charts) chart.dispose();
  charts = [];
}
async function draw() {
  if (!window.echarts) {
    echartsReady ??= new Promise((ok, fail) => {
      const js = document.createElement("script");
      js.src = "/static/echarts.min.js";
      js.onload = ok;
      js.onerror = fail;
      document.head.append(js);
    });
    await echartsReady;
  }
  if (!$("#trend") || charts.length) return;
  const ink = getComputedStyle(document.body).getPropertyValue("--muted");
  const rows = rowsFor(from, to).filter((t) => !t.pending);
  const palette = [
    "#6374bf",
    "#48a694",
    "#e19f60",
    "#c97784",
    "#9071b6",
    "#739bbf",
  ];
  function plot(id, series, extra, click) {
    const el = $("#" + id),
      chart = echarts.init(el, null, { renderer: "svg" });
    charts.push(chart);
    chart.setOption({
      animation: false,
      color: palette,
      textStyle: { color: ink },
      tooltip: { trigger: "item", renderMode: "richText" },
      grid: { left: 10, right: 14, top: 35, bottom: 8, containLabel: true },
      series,
      ...extra,
    });
    chart.on("click", click);
  }
  const dates = [];
  for (let d = from; d <= to; d = plusDays(d, 1)) dates.push(d);
  const key = (d) =>
    dates.length > 730 ? d.slice(0, 4) : dates.length > 50 ? d.slice(0, 7) : d;
  const axis = [...new Set(dates.map(key))];
  const bins = axis.map((k) => rows.filter((t) => key(t.day) === k)),
    ends = axis.map((k) => dates.filter((d) => key(d) === k).at(-1));
  const base = {
    legend: { top: 0, textStyle: { color: ink } },
    xAxis: {
      type: "category",
      data: axis.map((d) => d.slice(5) || d),
      axisLabel: { color: ink },
    },
    yAxis: { type: "value", axisLabel: { color: ink } },
  };
  const drill = (e) =>
    showRows(
      {},
      dates.find((d) => key(d) === axis[e.dataIndex]),
      ends[e.dataIndex],
    );
  plot(
    "trend",
    [
      { name: "收入", type: "bar", data: bins.map((b) => sum(b, inc) / 100) },
      { name: "支出", type: "bar", data: bins.map((b) => sum(b, out) / 100) },
    ],
    base,
    drill,
  );
  let cum = 0;
  plot(
    "net",
    [
      {
        name: "净资产",
        type: "line",
        data: ends.map((d) => worth(d).net / 100),
      },
      {
        name: "累计结余",
        type: "line",
        data: bins.map((b) => (cum += sum(b, (t) => t.flow)) / 100),
      },
    ],
    base,
    drill,
  );
  const group = new Map();
  for (const t of rows.filter((t) => out(t) > 0)) {
    const id = category(t.category)?.parent || t.category || 0;
    group.set(id, (group.get(id) || 0) + out(t));
  }
  const parts = [...group]
    .map(([id, n]) => ({ name: categoryName(id), value: n / 100, id }))
    .sort((a, b) => b.value - a.value);
  if (parts.length) {
    plot(
      "donut",
      [
        {
          type: "pie",
          radius: ["40%", "64%"],
          label: {
            color: ink,
            formatter: "{b} {d}%",
            overflow: "truncate",
            width: 88,
          },
          data: parts,
        },
      ],
      {},
      (e) => showRows({ category: String(e.data.id) }),
    );
    const tagCost = new Map();
    for (const t of rows.filter((t) => out(t) > 0))
      for (const name of finTags("transactions", t.id))
        tagCost.set(name, (tagCost.get(name) || 0) + out(t));
    const ranking = rankTags
      ? [...tagCost]
          .map(([name, n]) => ({ name, value: n / 100 }))
          .sort((a, b) => b.value - a.value)
      : parts;
    const top = ranking.slice(0, 8).reverse();
    if (!top.length)
      $("#rank").innerHTML = empty("categories", "本期支出还没有标签");
    else
      plot(
        "rank",
        [{ type: "bar", data: top }],
        {
          xAxis: { type: "value", axisLabel: { color: ink } },
          yAxis: {
            type: "category",
            data: top.map((p) => p.name),
            axisLabel: { color: ink, width: 88, overflow: "truncate" },
          },
        },
        (e) =>
          showRows(
            rankTags ? { tag: e.data.name } : { category: String(e.data.id) },
          ),
      );
  } else
    for (const id of ["donut", "rank"])
      $("#" + id).innerHTML = empty("history", "本期暂无支出");
  const daily = new Map();
  for (const t of rows)
    if (out(t) > 0) {
      const item = daily.get(t.day) || [t.day, 0, 0];
      item[1] += out(t);
      item[2]++;
      daily.set(t.day, item);
    }
  const heat = dates.map((d) => {
    const r = daily.get(d);
    return r ? [d, r[1] / 100, r[2]] : [d, 0, 0];
  });
  plot(
    "heat",
    [{ type: "heatmap", coordinateSystem: "calendar", data: heat }],
    {
      calendar: {
        range: [from, to],
        left: 38,
        right: 15,
        top: 42,
        bottom: 32,
        cellSize: ["auto", "auto"],
        dayLabel: { firstDay: 1, nameMap: "ZH", color: ink },
        yearLabel: { show: false },
        monthLabel: { nameMap: "ZH", color: ink },
      },
      visualMap: {
        show: false,
        min: 0,
        max: Math.max(1, ...heat.map((v) => v[1])),
        dimension: 1,
        inRange: { color: ["#e9edfa", "#5165af"] },
      },
      tooltip: {
        renderMode: "richText",
        formatter: (e) =>
          e.value[0] +
          " · " +
          yuan(e.value[1] * 100) +
          " · " +
          e.value[2] +
          " 笔",
      },
    },
    (e) => showRows({}, e.value[0], e.value[0]),
  );
}
addEventListener("resize", () => charts.forEach((c) => c.resize()));
function financeView() {
  if (!from) setRange("month");
  const content = {
    finance: overview,
    transactions: ledger,
    accounts: accountsView,
    budgets: budgetView,
    loans: loansView,
    subscriptions: subscriptionsView,
  };
  view.innerHTML = heading(pages[page]) + content[page]();
  if (page === "finance") draw().catch(report);
}
