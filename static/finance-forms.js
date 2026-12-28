"use strict";
const cash = (k, label, n, required = false) =>
  field(
    k,
    label,
    decimal(n),
    "number",
    'step="0.01" ' + (required ? "required" : ""),
  );
const pair = (...cells) => '<div class="pair">' + cells.join("") + "</div>";
const checkField = (k, label, on) =>
  '<label><input type="checkbox" name="' +
  k +
  '" ' +
  (on ? "checked" : "") +
  ">" +
  label +
  "</label>";
const accountField = (id, k = "account", label = "账户") =>
  select(k, label, acctOptions(id), id);
const hidden = (k, v) =>
  '<input type="hidden" name="' + k + '" value="' + esc(v) + '">';
const detailsFields = (r, x) =>
  pair(
    select(
      "category",
      "类别",
      { "": "未分类", ...catOptions("finance") },
      x.category ?? "",
    ),
    field(
      "tags",
      "标签（逗号分隔）",
      (x.tags || finTags(r, x.id)).join(", "),
      "text",
      'list="known-tags"',
    ),
  ) + field("notes", "备注", x.notes);
const fform = (r, x, title, html) =>
  modal(title, form("finance/" + r, x.id, html, false));
function editAccount(x = {}) {
  fform(
    "accounts",
    x,
    x.id ? "编辑账户" : "添加账户",
    field("title", "账户名称", x.name, "text", "required") +
      pair(
        select("kind", "账户类型", accountKinds, x.kind),
        cash("opening", "初始余额", x.opening ?? 0, true),
      ) +
      pair(
        field("icon", "图标", x.icon),
        field("color", "颜色", x.color || "#5364af", "color"),
      ) +
      '<div id="credit" ' +
      (x.kind === "credit" ? "" : "hidden") +
      ">" +
      cash("credit_limit", "信用额度", x.credit_limit) +
      pair(
        field("bill_day", "账单日", x.bill_day, "number", 'min="1" max="31"'),
        field("pay_day", "还款日", x.pay_day, "number", 'min="1" max="31"'),
      ) +
      "</div>" +
      field("notes", "备注", x.notes) +
      (x.id ? checkField("archived", "归档账户", x.archived) : ""),
  );
}
function editSubscription(x = {}) {
  fform(
    "subscriptions",
    x,
    x.id ? "编辑订阅" : "新订阅",
    pair(
      field("title", "名称", x.title, "text", "required"),
      field("icon", "图标", x.icon),
    ) +
      pair(
        cash("amount", "每次扣款", x.amount, true),
        accountField(x.account),
      ) +
      pair(
        field(
          "cycle",
          "间隔月数 · 季付填 3，年付填 12",
          x.cycle || 1,
          "number",
          'min="1" max="120" required',
        ),
        field("next_day", "下次续费", x.next_day || today, "date", "required"),
      ) +
      pair(
        field(
          "remind",
          "提前提醒天数",
          x.remind ?? 3,
          "number",
          'min="0" max="365"',
        ),
        select(
          "state",
          "状态",
          { active: "启用", paused: "暂停", cancelled: "取消" },
          x.state,
        ),
      ) +
      pair(
        field(
          "remaining",
          "剩余次数（可选）",
          x.remaining,
          "number",
          'min="0"',
        ),
        field("until_day", "结束日期", x.until_day, "date"),
      ) +
      field("website", "网站", x.website) +
      detailsFields("subscriptions", x) +
      (x.id ? btn("fdeleteSub", "删除订阅", x.id, "danger") : ""),
  );
}
function editLoan(x = {}) {
  fform(
    "loans",
    x,
    x.id ? "调整后续还款" : "新建借款",
    pair(
      field("title", "名称", x.title, "text", "required"),
      field("party", "对方", x.party),
    ) +
      (!x.id
        ? pair(
            select("direction", "方向", { borrowed: "借入", lent: "借出" }),
            cash("principal", "本金", null, true),
          ) +
          pair(
            field("start", "借款日", today, "date", "required"),
            field(
              "first_day",
              "首次还款日",
              plusMonths(today, 1),
              "date",
              "required",
            ),
          ) +
          field("periods", "期数", 12, "number", 'min="1" max="600" required')
        : "<p>已支付期次不会改变。修改利率后按照月供重新计算剩余期数。</p>") +
      pair(
        select(
          "mode",
          "利率模式",
          { none: "无息", fixed: "固定利率", variable: "浮动利率" },
          x.mode,
        ),
        cash("rate", "年利率（%）", x.rate || 0),
      ) +
      pair(
        cash(
          "payment",
          "月供" + (x.id ? "" : "（留空自动计算）"),
          x.payment,
          !!x.id,
        ),
        accountField(x.account),
      ) +
      detailsFields("loans", x) +
      (x.id ? btn("fdeleteLoan", "删除借款", x.id, "danger") : ""),
  );
}
function limitField(l = {}) {
  return (
    '<div class="row limit">' +
    select("limitCategory", "分类限额", catOptions("finance"), l.category) +
    cash("limitAmount", "金额", l.amount, true) +
    ib("flimitRemove", "close", "删除限额") +
    "</div>"
  );
}
function editBudget() {
  const b = budgetFor(budgetMonth());
  fform(
    "budgets",
    {},
    budgetMonth() + " · 设置预算",
    hidden("month", budgetMonth()) +
      pair(
        cash("total", "月度总预算", b.total, true),
        cash("savings", "储蓄目标", b.savings),
      ) +
      '<div id="limits">' +
      b.limits.map(limitField).join("") +
      "</div>" +
      btn("flimit", icon("plus") + "添加分类限额", "", "link"),
  );
}
function editEntry(x = {}) {
  if (!fin.accounts.some((a) => !a.archived) && !x.id) {
    editAccount();
    return;
  }
  const recurring = x.subscription || x.loan;
  const initial = x.kind === "borrowed" || x.kind === "lent";
  const type = x.kind || "expense";
  const linked = x.loan && x.seq > 0;
  const title = initial ? "借款本金" : x.id ? "编辑流水" : "记一笔";
  const contents = initial
    ? "<p>" +
      esc(x.title) +
      " · " +
      yuan(x.amount) +
      "</p><small>此笔本金与借款关联。如需撤销，请先撤销各期付款。</small>"
    : (recurring
        ? hidden("kind", type) +
          "<p>" +
          kinds[type] +
          " · " +
          esc(x.scheduled || "") +
          "</p>"
        : select(
            "kind",
            "交易类型",
            {
              expense: "支出",
              income: "收入",
              transfer: "转账",
              loan: "借款",
              adjust: "余额校准（差额）",
            },
            type,
          )) +
      (x.subscription
        ? hidden("subscription", x.subscription) +
          hidden("scheduled", x.scheduled)
        : "") +
      (linked ? hidden("loan", x.loan) + hidden("seq", x.seq) : "") +
      pair(
        cash("amount", linked ? "实付 / 实收合计" : "金额", x.amount, true),
        field("day", "日期", x.day || today, "date", "required"),
      ) +
      (linked
        ? pair(
            cash("interest", "其中利息", x.interest, true),
            btn("fsettle", "提前结清", x.loan, "link"),
          )
        : "") +
      pair(
        accountField(x.account),
        '<div id="transfer" ' +
          (type === "transfer" ? "" : "hidden") +
          ">" +
          accountField(x.destination, "destination", "转入账户") +
          "</div>",
      ) +
      field("title", "名称", x.title, "text", "required") +
      detailsFields("transactions", x) +
      pair(
        select(
          "task",
          "关联任务",
          { "": "无", ...optionsFor(data.tasks, (t) => t.title) },
          x.task ?? "",
        ),
        select(
          "event",
          "关联日程",
          { "": "无", ...optionsFor(data.events, (t) => t.title) },
          x.event ?? "",
        ),
      ) +
      (!recurring
        ? checkField("pending", "待确认（暂不计入余额）", x.pending)
        : "");
  const cancel = x.id
    ? btn("fundo", "撤销流水", x.id, "danger")
    : x.subscription
      ? btn("fskip", "放弃本期", x.subscription + "@" + x.scheduled, "danger")
      : "";
  if (initial) modal(title, contents + cancel);
  else fform("transactions", x, title, contents + cancel);
}
function confirmDue(id) {
  const [kind, key, date] = id.split("@");
  if (kind === "transaction") {
    editEntry({
      ...findFin("transactions", key),
      pending: false,
      day: date > today ? today : date,
    });
    return;
  }
  const r = kind === "loan" ? "loans" : "subscriptions",
    item = findFin(r, key);
  const x = {
    title: item.title,
    day: date > today ? today : date,
    account: item.account,
    category: item.category,
    tags: finTags(r, item.id),
  };
  if (kind === "loan") {
    const i = fin.installments.find((i) => i.loan === item.id && !i.entry);
    if (!i || i.day !== date) throw Error("请先确认前一期还款");
    editEntry({
      ...x,
      kind: item.direction === "lent" ? "collect" : "repay",
      loan: item.id,
      seq: i.seq,
      amount: i.principal + i.interest,
      interest: i.interest,
    });
  } else {
    if (item.next_day !== date) throw Error("该期已处理，请刷新页面");
    editEntry({
      ...x,
      kind: "expense",
      amount: item.amount,
      subscription: item.id,
      scheduled: item.next_day,
    });
  }
}
async function submitFinance(f, v) {
  const resource = f.dataset.kind;
  for (const key of [
    "rate",
    "payment",
    "principal",
    "opening",
    "credit_limit",
    "amount",
    "interest",
    "total",
    "savings",
  ])
    if (key in v) v[key] = cents(v[key]);
  for (const key of [
    "account",
    "destination",
    "category",
    "task",
    "event",
    "subscription",
    "loan",
    "seq",
    "remaining",
    "bill_day",
    "pay_day",
  ])
    if (key in v) v[key] = v[key] ? +v[key] : null;
  for (const key of ["cycle", "remind", "periods"])
    if (key in v) v[key] = +v[key];
  if (v.mode === "none") v.rate = 0;
  if (resource === "finance/transactions" && v.kind !== "transfer")
    v.destination = null;
  if ("until_day" in v && !v.until_day) v.until_day = null;
  if (resource === "finance/budgets")
    v.limits = $$(".limit").map((e) => [
      +e.querySelector("select").value,
      cents(e.querySelector("input").value),
    ]);
  if ("tags" in v)
    v.tags = v.tags
      .split(/[,，]/)
      .map((s) => s.trim())
      .filter(Boolean);
  for (const k of ["pending", "archived"]) if (k in v) v[k] = true;
  await api(resource, v);
  dialog.close();
  await load();
  toast("已保存");
}
async function financialAction(act, id, b) {
  switch (act) {
    case "frank":
      rankTags = !rankTags;
      render();
      break;
    case "fbook":
      editEntry();
      break;
    case "fentry":
      editEntry(findFin("transactions", id));
      break;
    case "fdue":
      confirmDue(id);
      break;
    case "faccount":
      editAccount(findFin("accounts", id));
      break;
    case "faccountRows":
      criteria = {};
      showRows(
        { account: id },
        fin.transactions.at(-1)?.day || today,
        fin.transactions[0]?.day || today,
      );
      break;
    case "fadjust": {
      const a = findFin("accounts", id),
        value = prompt(
          "请输入当前实际余额。将创建一笔不计入收支的差额流水。",
          decimal(a.balance),
        );
      if (value !== null && cents(value) !== a.balance)
        editEntry({
          title: "余额校准",
          kind: "adjust",
          amount: cents(value) - a.balance,
          account: a.id,
        });
      break;
    }
    case "fskip": {
      const [key, scheduled] = id.split("@");
      if (
        !confirm(
          "放弃 " +
            scheduled +
            " 这期续费？本期不记账，剩余次数扣减一次，订阅按原周期顺延。",
        )
      )
        return;
      await api("finance/subscriptions", {
        action: "skip",
        id: +key,
        scheduled,
      });
      dialog.close();
      await load();
      toast("已放弃本期，未生成支出");
      break;
    }
    case "fdeleteSub":
    case "fdeleteLoan": {
      const loan = act === "fdeleteLoan";
      const resource = loan ? "loans" : "subscriptions";
      const x = findFin(resource, id);
      const count = fin.transactions.filter((t) => t.loan === x.id).length;
      const message = loan
        ? "删除借款「" +
          x.title +
          "」及分期计划？将一并撤销 " +
          count +
          " 笔关联流水，并重新计算账户余额和收支。此操作不可撤销。"
        : "删除订阅「" + x.title + "」及后续提醒？已入账的支出会保留。";
      if (!confirm(message)) return;
      await api("finance/" + resource, {
        action: "delete",
        id: x.id,
        confirm_entries: loan ? count : null,
      });
      dialog.close();
      await load();
      toast(loan ? "已删除借款及关联流水" : "已删除订阅");
      break;
    }
    case "fsub":
      editSubscription(findFin("subscriptions", id));
      break;
    case "floan":
      editLoan(findFin("loans", id));
      break;
    case "fbudget":
      editBudget();
      break;
    case "flimit":
      $("#limits").insertAdjacentHTML("beforeend", limitField());
      break;
    case "flimitRemove":
      b.closest(".limit").remove();
      break;
    case "fundo":
      if (confirm("撤销该笔流水及关联的还款或续费记录？")) {
        await api("finance/transactions", { action: "undo", id: +id });
        dialog.close();
        await load();
      }
      break;
    case "fsettle": {
      const x = fin.installments.find(
        (i) =>
          i.loan === +id &&
          (!i.entry || i.entry === +panel.querySelector("form").dataset.id),
      );
      if (x)
        $("[name=amount]").value = decimal(
          x.balance + x.principal + cents($("[name=interest]").value),
        );
      break;
    }
    case "fcsv":
      downloadCsv();
      break;
    case "fpage":
      ledgerPage += +id;
      render();
      break;
    case "freset":
      criteria = {};
      setRange("month");
      render();
      break;
    case "fbtoday":
      setRange("month");
      render();
      break;
    case "frange":
      setRange(id);
      render();
      break;
    case "fprev":
    case "fnext":
    case "fbprev":
    case "fbnext": {
      const n = act.endsWith("prev") ? -1 : 1;
      if (act.startsWith("fb")) {
        const date = plusMonths(budgetMonth() + "-01", n);
        if (date < "1900-01-01" || date > "2199-12-01") return;
        setRange("month", date);
      } else
        setRange(
          range,
          range === "week"
            ? plusDays(anchor, 7 * n)
            : plusMonths(anchor, n * (range === "year" ? 12 : 1)),
        );
      render();
      break;
    }
  }
}
document.addEventListener("change", (e) => {
  const el = e.target;
  if (el.matches(".budgetNav input")) {
    if (el.value && el.validity.valid) setRange("month", el.value + "-01");
    render();
    return;
  }
  if (el.dataset.ff) {
    criteria[el.dataset.ff] = el.value;
    ledgerPage = 0;
    render();
  }
  if (el.dataset.date && el.value) {
    const a = el.dataset.date === "from" ? el.value : from,
      b = el.dataset.date === "to" ? el.value : to;
    if (a > b || plusMonths(a, 120) < b) {
      toast("请选择不超过十年的有效日期范围");
      el.value = el.dataset.date === "from" ? from : to;
      return;
    }
    from = a;
    to = b;
    anchor = to;
    ledgerPage = 0;
    render();
  }
  if (
    el.name === "kind" &&
    el.closest("form")?.dataset.kind === "finance/transactions"
  ) {
    if (el.value === "loan") editLoan();
    else {
      $("#transfer").hidden = el.value !== "transfer";
      const dest = $("[name=destination]");
      if (dest.value === $("[name=account]").value && dest.options.length > 1)
        dest.selectedIndex = dest.selectedIndex === 0 ? 1 : 0;
    }
  }
  if (el.name === "kind" && $("#credit"))
    $("#credit").hidden = el.value !== "credit";
});
function taxonomy() {
  return (
    heading(
      "类别与标签",
      btn("category", icon("plus") + "添加类别", "", "link"),
    ) +
    panels(
      "类别",
      data.categories
        .filter((c) => !c.parent)
        .flatMap((c) => [
          c,
          ...data.categories.filter((x) => x.parent === c.id),
        ])
        .map(
          (c) =>
            '<div class="row line ' +
            (c.parent ? "indent" : "") +
            '">' +
            btn("related", esc(c.icon) + " " + categoryTag(c.id), c.id) +
            '<small class="grow">' +
            { finance: "财务", planner: "事务", all: "通用" }[c.scope] +
            "</small>" +
            ib("category", "edit", "编辑类别", c.id) +
            "</div>",
        )
        .join("") || "<small>暂无类别</small>",
    ) +
    panels(
      "标签",
      data.tags
        .map(
          (tag, i) =>
            '<div class="row line">' +
            btn("relatedTag", "# " + esc(tag), i) +
            btn("tagEdit", "改名 / 合并", i, "link") +
            btn("tagDelete", "删除", i, "danger") +
            "</div>",
        )
        .join("") || "<small>编辑任务、日程或流水时输入标签即可创建。</small>",
    )
  );
}
function related(id, tag) {
  const ok = (t) => (tag ? t.tags.includes(tag) : matchCategory(t, id));
  const list = fin.transactions.filter((t) =>
    ok({ ...t, tags: finTags("transactions", t.id) }),
  );
  modal(
    tag || categoryName(id),
    "<h3>任务与日程</h3>" +
      [
        ...data.tasks
          .filter(ok)
          .map((t) => btn("task", esc(t.title), t.id, "link")),
        ...data.events
          .filter(ok)
          .map((t) => btn("event", esc(t.title), t.id, "link")),
      ].join("") +
      "<hr><h3>关联流水</h3>" +
      ledgerRows(list),
  );
}
