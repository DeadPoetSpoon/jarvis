// Pipe this file to node --input-type=module inside Yuvomi. Only selected business fields leave the container.
import Database from "./server/utils/sqlite-driver.js";
import { computeLoanSchedule } from "./server/services/loan-amortization.js";
import { readFileSync } from "node:fs";
const db = new Database("/data/yuvomi.db", {
  readonly: true,
  fileMustExist: true,
});
try {
  if (process.env.DB_ENCRYPTION_KEY) {
    db.pragma("cipher = 'sqlcipher'");
    db.pragma(
      `key="x'${Buffer.from(process.env.DB_ENCRYPTION_KEY).toString("hex")}'"`,
    );
  }
  db.pragma("query_only = ON");
  const uid = Number(process.argv[2]);
  db.exec("BEGIN");
  if (!db.prepare("SELECT 1 FROM users WHERE id=? AND role='admin'").get(uid))
    throw Error();
  const rows = (table, fields, where = "created_by=?") =>
    db
      .prepare(
        "SELECT " +
          fields +
          " FROM " +
          table +
          (where ? " WHERE " + where : ""),
      )
      .all(...(where ? [uid] : []));
  const data = {
    tasks: rows(
      "tasks",
      "id,title,description,category,priority,status,due_date,due_time,start_date,is_recurring,recurrence_rule,parent_task_id,recurrence_origin_id,recurrence_from_completion,archived_at,sort_order",
    ),
    done: rows("task_completions", "id,task_id,completed_at", "user_id=?"),
    events: rows(
      "calendar_events",
      "id,title,description,start_datetime,end_datetime,all_day,location,recurrence_rule",
      "created_by=? AND external_source='local'",
    ),
    taskcats: rows("task_categories", "key,name,label_key,sort_order", ""),
    categories: rows("budget_categories", "key,name,sort_order", ""),
    subcats: rows(
      "budget_subcategories",
      "key,name,category_key,sort_order",
      "",
    ),
    accounts: rows(
      "budget_accounts",
      "id,name,type,starting_balance,currency,color,archived,credit_limit",
    ),
    entries: rows(
      "budget_entries",
      "id,title,amount,category,subcategory,date,account_id,transfer_entry_id,is_pending,is_recurring,recurrence_virtual",
    ),
    plans: rows(
      "budget_plans",
      "category,amount",
      "CAST(created_by AS INTEGER)=?",
    ),
    subs: rows(
      "budget_subscriptions",
      "id,name,description,amount,currency,billing_cycle,cycle_interval,next_payment_date,reminder_days,enabled,website_url,notes,budget_entry_id,end_date,occurrence_count,occurrences_done,account_id",
    ),
    loans: rows(
      "budget_loans",
      "id,title,borrower,total_amount,installment_count,start_month,notes,interest_mode,principal,fixed_rate,initial_repayment_rate,fixed_period_months,followup_rate,currency,direction,account_id,due_day",
    ),
    payments: rows(
      "budget_loan_payments",
      "id,loan_id,installment_number,amount,paid_date,budget_entry_id",
    ),
  };
  const labels = JSON.parse(readFileSync("public/locales/zh.json", "utf8"));
  const helpers = readFileSync("server/routes/budget/helpers.js", "utf8");
  for (const [kind, items] of [
    ["CATEGORY", data.categories],
    ["SUBCATEGORY", data.subcats],
  ]) {
    const block =
      helpers.split("const " + kind + "_LABEL_KEYS = {")[1]?.split("};")[0] ||
      "";
    const map = new Map(
      [...block.matchAll(/^\s*'?([^':]+)'?:\s*'([^']+)'/gm)].map((m) => [
        m[1],
        m[2],
      ]),
    );
    for (const c of items) c.label = labels.budget?.[map.get(c.key)] || c.name;
  }
  for (const c of data.taskcats)
    c.label = labels.tasks?.[c.label_key] || c.name;
  for (const l of data.loans) {
    l.plan = computeLoanSchedule({
      principal: l.principal,
      fixedRate: l.fixed_rate,
      initialRepaymentRate: l.initial_repayment_rate,
      interestMode: l.interest_mode,
      fixedPeriodMonths: l.fixed_period_months,
      followupRate: l.followup_rate,
    });
    if (!l.plan.ok) throw Error();
  }
  db.exec("COMMIT");
  process.stdout.write(JSON.stringify(data));
} catch {
  console.error(
    "Yuvomi source check failed. Verify account, schema and driver.",
  );
  process.exitCode = 1;
} finally {
  db.close();
}
