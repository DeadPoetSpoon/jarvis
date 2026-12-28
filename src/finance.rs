use crate::{
    App,
    planner::date,
    web::{Api, Error, check},
};
use axum::{
    Json,
    extract::{Path, State},
};
use chrono::{Datelike, Months, NaiveDate};
use serde::Deserialize;
use serde_json::{Value, json};
use sqlx::{Column, Row, SqliteConnection, TypeInfo, ValueRef};

type Db = SqliteConnection;
type Response = Api<Json<Value>>;
const MAX: i64 = 100_000_000_000_000;

async fn rows(c: &mut Db, sql: &str) -> Api<Vec<Value>> {
    let mut values = Vec::new();
    for r in sqlx::query(sql).fetch_all(c).await? {
        let mut v = json!({});
        for col in r.columns() {
            let i = col.ordinal();
            let raw = r.try_get_raw(i)?;
            v[col.name()] = if raw.is_null() {
                Value::Null
            } else if raw.type_info().name() == "INTEGER" {
                json!(r.try_get::<i64, _>(i)?)
            } else {
                json!(r.try_get::<String, _>(i)?)
            };
        }
        values.push(v);
    }
    Ok(values)
}

pub async fn read(State(app): State<App>, Path(resource): Path<String>) -> Response {
    let mut c = app.pool.begin().await?;
    let queries=[
 ("accounts","SELECT * FROM account_totals ORDER BY archived,id"),
 ("transactions","SELECT * FROM ledger ORDER BY day DESC,id DESC"),
 ("budgets","SELECT b.*,g.amount AS savings FROM budgets b LEFT JOIN savings_goals g USING(month) ORDER BY month DESC"),
 ("limits","SELECT * FROM budget_limits"),
 ("subscriptions","SELECT * FROM subscriptions ORDER BY next_day"),
 ("loans","SELECT * FROM loans"),
 ("installments","SELECT i.*,p.entry FROM loan_installments i LEFT JOIN loan_payments p USING(loan,seq) ORDER BY loan,seq"),
 ("tags","SELECT resource,target,name FROM finance_tags f JOIN tags t ON f.tag=t.id"),
 ("stats","SELECT day,sum(max(flow,0)) AS income,sum(max(-flow,0)) AS expense,sum(flow) AS net FROM ledger WHERE pending=0 GROUP BY day ORDER BY day"),
 ("pending","SELECT 'subscription' AS kind,id,title,next_day AS day,remind FROM subscriptions WHERE state='active' AND (remaining IS NULL OR remaining>0) AND (until_day IS NULL OR next_day<=until_day)
 UNION ALL SELECT 'loan',i.loan,l.title,i.day,3 FROM loan_installments i JOIN loans l ON l.id=i.loan WHERE NOT EXISTS(SELECT 1 FROM loan_payments p WHERE p.loan=i.loan AND p.seq=i.seq)
 UNION ALL SELECT 'transaction',id,title,day,0 FROM transactions WHERE pending=1 ORDER BY day")
 ];
    let mut result = json!({});
    for (key, sql) in queries {
        if resource == key {
            return Ok(Json(json!(rows(&mut c, sql).await?)));
        }
        if resource == "overview" {
            result[key] = json!(rows(&mut c, sql).await?)
        }
    }
    check(resource == "overview", "未知财务资源")?;
    c.commit().await?;
    Ok(Json(result))
}

#[derive(Deserialize, Default)]
#[serde(default)]
pub struct Input {
    id: i64,
    action: String,
    title: String,
    kind: String,
    notes: String,
    icon: String,
    color: String,
    opening: i64,
    credit_limit: Option<i64>,
    bill_day: Option<i64>,
    pay_day: Option<i64>,
    archived: bool,
    amount: i64,
    account: Option<i64>,
    category: Option<i64>,
    destination: Option<i64>,
    day: String,
    tags: Vec<String>,
    task: Option<i64>,
    event: Option<i64>,
    pending: bool,
    month: String,
    total: i64,
    savings: i64,
    limits: Vec<(i64, i64)>,
    cycle: i64,
    next_day: String,
    until_day: Option<String>,
    remaining: Option<i64>,
    remind: i64,
    state: String,
    website: String,
    subscription: Option<i64>,
    scheduled: String,
    loan: Option<i64>,
    seq: Option<i64>,
    interest: i64,
    party: String,
    direction: String,
    principal: i64,
    start: String,
    first_day: String,
    rate: i64,
    mode: String,
    periods: i64,
    payment: i64,
    original: String,
    confirm_entries: Option<i64>,
}
fn day(s: &str) -> Api<NaiveDate> {
    let d = date(s)?;
    check(d.to_string() == s, "日期格式错误")?;
    Ok(d)
}
fn shift(d: NaiveDate, n: u32, anchor: u32) -> Api<String> {
    let start = d
        .with_day(1)
        .unwrap()
        .checked_add_months(Months::new(n))
        .ok_or_else(|| Error::bad("日期超出范围"))?;
    let last = (start + Months::new(1)).pred_opt().unwrap();
    Ok(start.with_day(anchor.min(last.day())).unwrap().to_string())
}
async fn save_tags(c: &mut Db, resource: &str, id: i64, tags: &[String]) -> Api<()> {
    sqlx::query("DELETE FROM finance_tags WHERE resource=? AND target=?")
        .bind(resource)
        .bind(id)
        .execute(&mut *c)
        .await?;
    for s in tags.iter().map(|s| s.trim()).filter(|s| !s.is_empty()) {
        sqlx::query("INSERT OR IGNORE INTO tags(name) VALUES(?)")
            .bind(s)
            .execute(&mut *c)
            .await?;
        sqlx::query("INSERT OR IGNORE INTO finance_tags SELECT ?,?,id FROM tags WHERE name=?")
            .bind(resource)
            .bind(id)
            .bind(s)
            .execute(&mut *c)
            .await?;
    }
    Ok(())
}
async fn tag(c: &mut Db, v: &Input) -> Api<i64> {
    let id: i64 = sqlx::query_scalar("SELECT id FROM tags WHERE name=?")
        .bind(&v.original)
        .fetch_one(&mut *c)
        .await?;
    if v.action != "delete" {
        let name = v.title.trim();
        check(!name.is_empty() && name != v.original, "请输入新名称")?;
        sqlx::query("INSERT OR IGNORE INTO tags(name) VALUES(?)")
            .bind(name)
            .execute(&mut *c)
            .await?;
        for table in ["task_tags", "event_tags", "finance_tags"] {
            sqlx::query(&format!(
                "UPDATE OR IGNORE {table} SET tag=(SELECT id FROM tags WHERE name=?) WHERE tag=?"
            ))
            .bind(name)
            .bind(id)
            .execute(&mut *c)
            .await?;
        }
    }
    for table in ["task_tags", "event_tags", "finance_tags"] {
        sqlx::query(&format!("DELETE FROM {table} WHERE tag=?"))
            .bind(id)
            .execute(&mut *c)
            .await?;
    }
    sqlx::query("DELETE FROM tags WHERE id=?")
        .bind(id)
        .execute(c)
        .await?;
    Ok(id)
}

async fn account(c: &mut Db, v: &Input) -> Api<i64> {
    check(
        v.color.len() == 7
            && v.color.starts_with('#')
            && v.color[1..].bytes().all(|b| b.is_ascii_hexdigit()),
        "颜色无效",
    )?;
    check(
        v.bill_day
            .into_iter()
            .chain(v.pay_day)
            .all(|d| (1..=31).contains(&d))
            && (-MAX..=MAX).contains(&v.opening),
        "账户参数错误",
    )?;
    Ok(sqlx::query_scalar("INSERT INTO accounts(id,name,kind,icon,color,opening,notes,archived,credit_limit,bill_day,pay_day) VALUES(NULLIF(?,0),?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name,kind=excluded.kind,icon=excluded.icon,color=excluded.color,opening=excluded.opening,notes=excluded.notes,archived=excluded.archived,credit_limit=excluded.credit_limit,bill_day=excluded.bill_day,pay_day=excluded.pay_day RETURNING id")
 .bind(v.id).bind(v.title.trim()).bind(&v.kind).bind(&v.icon).bind(&v.color).bind(v.opening).bind(&v.notes).bind(v.archived).bind(v.credit_limit).bind(v.bill_day).bind(v.pay_day).fetch_one(c).await?)
}
async fn budget(c: &mut Db, v: &Input) -> Api<i64> {
    day(&format!("{}-01", v.month))?;
    check(
        (0..=MAX).contains(&v.total) && (0..=MAX).contains(&v.savings),
        "预算不能为负",
    )?;
    sqlx::query("INSERT OR REPLACE INTO budgets VALUES(?,?)")
        .bind(&v.month)
        .bind(v.total)
        .execute(&mut *c)
        .await?;
    sqlx::query("INSERT INTO savings_goals VALUES(?,?)")
        .bind(&v.month)
        .bind(v.savings)
        .execute(&mut *c)
        .await?;
    for &(category, amount) in &v.limits {
        check((0..=MAX).contains(&amount), "分类限额无效")?;
        sqlx::query("INSERT INTO budget_limits VALUES(?,?,?)")
            .bind(&v.month)
            .bind(category)
            .bind(amount)
            .execute(&mut *c)
            .await?;
    }
    Ok(0)
}
async fn subscription(c: &mut Db, v: &Input) -> Api<i64> {
    let next = day(&v.next_day)?;
    let last: Option<String> =
        sqlx::query_scalar("SELECT max(day) FROM subscription_occurrences WHERE subscription=?")
            .bind(v.id)
            .fetch_one(&mut *c)
            .await?;
    check(
        last.is_none_or(|day| day < v.next_day),
        "下次续费日期必须晚于已处理的期次",
    )?;
    if let Some(until) = &v.until_day {
        day(until)?;
    }
    check(
        (1..=MAX).contains(&v.amount)
            && (1..=120).contains(&v.cycle)
            && (0..=365).contains(&v.remind)
            && v.remaining.is_none_or(|n| n >= 0)
            && matches!(v.state.as_str(), "active" | "paused" | "cancelled"),
        "请检查订阅金额和周期",
    )?;
    Ok(sqlx::query_scalar("INSERT INTO subscriptions(id,title,icon,amount,account,category,cycle,anchor,next_day,remind,until_day,remaining,state,website,notes) VALUES(NULLIF(?,0),?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET title=excluded.title,icon=excluded.icon,amount=excluded.amount,account=excluded.account,category=excluded.category,cycle=excluded.cycle,anchor=CASE WHEN next_day=excluded.next_day THEN anchor ELSE excluded.anchor END,next_day=excluded.next_day,remind=excluded.remind,until_day=excluded.until_day,remaining=excluded.remaining,state=excluded.state,website=excluded.website,notes=excluded.notes RETURNING id")
 .bind(v.id).bind(&v.title).bind(&v.icon).bind(v.amount).bind(v.account).bind(v.category).bind(v.cycle).bind(next.day()).bind(&v.next_day).bind(v.remind).bind(&v.until_day).bind(v.remaining).bind(&v.state).bind(&v.website).bind(&v.notes).fetch_one(c).await?)
}

// Rates are basis points. Regenerate only unpaid installments, preserving every booked split.
async fn schedule(c: &mut Db, id: i64) -> Api<()> {
    let (first, mut balance, rate, payment): (String, i64, i64, i64) =
        sqlx::query_as("SELECT first_day,principal,rate,payment FROM loans WHERE id=?")
            .bind(id)
            .fetch_one(&mut *c)
            .await?;
    let (last,paid):(i64,i64)=sqlx::query_as("SELECT COALESCE(max(seq),0),COALESCE(sum(amount-interest),0) FROM transactions WHERE loan=? AND seq>0").bind(id).fetch_one(&mut *c).await?;
    balance -= paid;
    check(balance >= 0, "还款本金超过剩余借款")?;
    sqlx::query("DELETE FROM loan_installments WHERE loan=? AND seq>?")
        .bind(id)
        .bind(last)
        .execute(&mut *c)
        .await?;
    // Preserve the exact imported schedule until a change affects future principal.
    let original = sqlx::query("INSERT INTO loan_installments SELECT loan,seq,day,principal,interest,balance FROM original_installments WHERE loan=? AND seq>? AND rate=? AND payment=? AND EXISTS (SELECT 1 FROM original_installments WHERE loan=? AND seq=? AND balance+principal=?)")
        .bind(id).bind(last).bind(rate).bind(payment).bind(id).bind(last+1).bind(balance)
        .execute(&mut *c).await?;
    if original.rows_affected() > 0 {
        return Ok(());
    }
    let first = day(&first)?;
    for n in last + 1..=600 {
        if balance == 0 {
            break;
        }
        let interest = ((balance as i128 * rate as i128 + 60000) / 120000) as i64;
        let principal = (payment - interest).min(balance);
        check(principal > 0, "月供不足以偿还本金")?;
        balance -= principal;
        sqlx::query("INSERT INTO loan_installments VALUES(?,?,?,?,?,?)")
            .bind(id)
            .bind(n)
            .bind(shift(first, n as u32 - 1, first.day())?)
            .bind(principal)
            .bind(interest)
            .bind(balance)
            .execute(&mut *c)
            .await?;
    }
    check(balance == 0, "还款计划超过 600 期，请提高月供")
}
async fn loan(c: &mut Db, v: &Input, today: NaiveDate) -> Api<i64> {
    check(
        (0..=100000).contains(&v.rate)
            && (v.mode != "none" || v.rate == 0)
            && matches!(v.mode.as_str(), "none" | "fixed" | "variable"),
        "利率无效",
    )?;
    if v.id > 0 {
        check((1..=MAX).contains(&v.payment), "请填写月供")?;
        sqlx::query("UPDATE loans SET title=?,party=?,notes=?,category=?,account=?,rate=?,payment=?,mode=? WHERE id=?").bind(&v.title).bind(&v.party).bind(&v.notes).bind(v.category).bind(v.account).bind(v.rate).bind(v.payment).bind(&v.mode).bind(v.id).execute(&mut *c).await?;
        schedule(c, v.id).await?;
        return Ok(v.id);
    }
    let start = day(&v.start)?;
    check(
        start <= today
            && day(&v.first_day)? >= start
            && (1..=600).contains(&v.periods)
            && (0..=MAX).contains(&v.payment)
            && (1..=MAX).contains(&v.principal)
            && matches!(v.direction.as_str(), "borrowed" | "lent"),
        "请检查借款日期、本金和期数",
    )?;
    let account = v.account.ok_or_else(|| Error::bad("请选择账户"))?;
    let payment = if v.payment > 0 {
        v.payment
    } else if v.rate == 0 {
        (v.principal + v.periods - 1) / v.periods
    } else {
        // Solve for the smallest fixed payment that clears the balance in the chosen term.
        let (mut low, mut high) = (1, v.principal * 2);
        while low < high {
            let mid = (low + high) / 2;
            let mut left = v.principal as i128;
            for _ in 0..v.periods {
                left += (left * v.rate as i128 + 60000) / 120000 - mid as i128;
                if left <= 0 || left >= v.principal as i128 {
                    break;
                }
            }
            if left > 0 { low = mid + 1 } else { high = mid }
        }
        low
    };
    let id=sqlx::query("INSERT INTO loans(title,party,direction,account,category,principal,start,first_day,mode,rate,periods,payment,notes) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)")
 .bind(&v.title).bind(&v.party).bind(&v.direction).bind(account).bind(v.category).bind(v.principal).bind(&v.start).bind(&v.first_day).bind(&v.mode).bind(v.rate).bind(v.periods).bind(payment).bind(&v.notes).execute(&mut *c).await?.last_insert_rowid();
    let entry=sqlx::query("INSERT INTO transactions(kind,title,day,account,amount,loan,seq,category,notes) VALUES(?,?,?,?,?,?,0,?,?)").bind(&v.direction).bind(&v.title).bind(&v.start).bind(account).bind(v.principal).bind(id).bind(v.category).bind(&v.notes).execute(&mut *c).await?.last_insert_rowid();
    save_tags(c, "transactions", entry, &v.tags).await?;
    schedule(c, id).await?;
    Ok(id)
}

async fn undo(c: &mut Db, id: i64) -> Api<i64> {
    let (sub, scheduled, loan, seq): (Option<i64>, Option<String>, Option<i64>, Option<i64>) =
        sqlx::query_as("SELECT subscription,scheduled,loan,seq FROM ledger WHERE id=?")
            .bind(id)
            .fetch_one(&mut *c)
            .await?;
    if let Some(s) = sub {
        let last: Option<i64> = sqlx::query_scalar(
            "SELECT entry FROM subscription_occurrences WHERE subscription=? ORDER BY day DESC LIMIT 1",
        )
        .bind(s)
        .fetch_one(&mut *c)
        .await?;
        check(last == Some(id), "请从最近一期开始撤销")?;
        sqlx::query("UPDATE subscriptions SET next_day=?,remaining=remaining+1 WHERE id=?")
            .bind(scheduled)
            .bind(s)
            .execute(&mut *c)
            .await?;
    }
    if let Some(l) = loan {
        let last: i64 =
            sqlx::query_scalar("SELECT coalesce(max(seq),0) FROM loan_payments WHERE loan=?")
                .bind(l)
                .fetch_one(&mut *c)
                .await?;
        check(seq == Some(last), "请先撤销后续还款")?;
    }
    sqlx::query("DELETE FROM transactions WHERE id=?")
        .bind(id)
        .execute(&mut *c)
        .await?;
    save_tags(c, "transactions", id, &[]).await?;
    if let Some(l) = loan {
        if seq == Some(0) {
            sqlx::query("DELETE FROM loans WHERE id=?")
                .bind(l)
                .execute(&mut *c)
                .await?;
            save_tags(c, "loans", l, &[]).await?;
        } else {
            schedule(c, l).await?;
        }
    }
    Ok(id)
}

// A NULL entry records a deliberately skipped period without posting any money.
async fn advance_subscription(c: &mut Db, s: i64, scheduled: &str, entry: Option<i64>) -> Api<i64> {
    let (cycle,anchor):(u32,u32)=sqlx::query_as("SELECT cycle,anchor FROM subscriptions WHERE id=? AND state='active' AND next_day=? AND (until_day IS NULL OR next_day<=until_day) AND (remaining IS NULL OR remaining>0)").bind(s).bind(scheduled).fetch_one(&mut *c).await?;
    let next = shift(day(scheduled)?, cycle, anchor)?;
    sqlx::query("INSERT INTO subscription_occurrences VALUES(?,?,?)")
        .bind(s)
        .bind(scheduled)
        .bind(entry)
        .execute(&mut *c)
        .await?;
    sqlx::query("UPDATE subscriptions SET next_day=?,remaining=remaining-1 WHERE id=?")
        .bind(next)
        .bind(s)
        .execute(&mut *c)
        .await?;

    Ok(s)
}

async fn delete_plan(c: &mut Db, resource: &str, v: &Input) -> Api<i64> {
    let id = v.id;
    match resource {
        "subscriptions" => {
            // Keep historical expenses as ordinary ledger entries.
            sqlx::query("DELETE FROM subscription_occurrences WHERE subscription=?")
                .bind(id)
                .execute(&mut *c)
                .await?;
            sqlx::query("DELETE FROM subscriptions WHERE id=? RETURNING id")
                .bind(id)
                .fetch_one(&mut *c)
                .await?;
        }
        "loans" => {
            let entries: i64 = sqlx::query_scalar("SELECT count(*) FROM transactions WHERE loan=?")
                .bind(id)
                .fetch_one(&mut *c)
                .await?;
            check(
                v.confirm_entries == Some(entries),
                "关联流水已变化，请刷新后再确认删除",
            )?;
            sqlx::query("DELETE FROM finance_tags WHERE resource='transactions' AND target IN (SELECT id FROM transactions WHERE loan=?)").bind(id).execute(&mut *c).await?;
            sqlx::query("DELETE FROM transactions WHERE loan=?")
                .bind(id)
                .execute(&mut *c)
                .await?;
            sqlx::query("DELETE FROM loans WHERE id=? RETURNING id")
                .bind(id)
                .fetch_one(&mut *c)
                .await?;
        }
        _ => return Err(Error::bad("不支持删除此类数据")),
    }
    save_tags(c, resource, id, &[]).await?;
    Ok(id)
}

async fn book(c: &mut Db, v: &Input, today: NaiveDate) -> Api<i64> {
    check(day(&v.day)? <= today || v.pending, "未来日期需要待确认")?;
    let account = v.account.ok_or_else(|| Error::bad("请选择账户"))?;
    check(
        v.amount != 0 && (-MAX..=MAX).contains(&v.amount) && (v.kind == "adjust" || v.amount > 0),
        "金额无效",
    )?;
    check(
        (v.kind == "transfer") == v.destination.is_some() && v.destination != v.account,
        "请选择不同的转入账户",
    )?;
    let mut sub = v.subscription;
    let mut loan = v.loan;
    let mut seq = v.seq;
    if v.id != 0 {
        let old: (Option<i64>, Option<i64>, Option<i64>, String) =
            sqlx::query_as("SELECT subscription,loan,seq,kind FROM ledger WHERE id=?")
                .bind(v.id)
                .fetch_one(&mut *c)
                .await?;
        (sub, loan, seq) = (old.0, old.1, old.2);
        check(
            seq != Some(0) && (sub.is_none() && loan.is_none() || v.kind == old.3),
            "关联流水不能修改类型或借款本金",
        )?;
    }
    check(sub.is_none() || loan.is_none(), "无效来源")?;
    if let Some(l) = loan {
        let n = seq.ok_or_else(|| Error::bad("缺少还款期次"))?;
        let (direction,start,principal,paid,last):(String,String,i64,i64,i64)=sqlx::query_as("SELECT direction,start,principal,(SELECT coalesce(sum(amount-interest),0) FROM transactions WHERE loan=? AND seq>0 AND id!=?),(SELECT coalesce(max(seq),0) FROM loan_payments WHERE loan=?) FROM loans WHERE id=?").bind(l).bind(v.id).bind(l).bind(l).fetch_one(&mut *c).await?;
        check(
            v.day >= start && !v.pending && n == last + if v.id == 0 { 1 } else { 0 } && n > 0,
            "请按顺序确认或修改最近一期",
        )?;
        check(
            v.kind
                == if direction == "borrowed" {
                    "repay"
                } else {
                    "collect"
                }
                && v.interest >= 0
                && v.interest < v.amount
                && v.amount - v.interest <= principal - paid,
            "本息金额无效",
        )?;
    } else {
        check(
            seq.is_none()
                && v.interest == 0
                && matches!(
                    v.kind.as_str(),
                    "income" | "expense" | "transfer" | "adjust"
                ),
            "流水类型无效",
        )?;
    }
    if sub.is_some() {
        check(!v.pending && v.kind == "expense", "续费应为已确认支出")?;
    }
    let id=sqlx::query_scalar("INSERT INTO transactions(id,kind,title,day,account,destination,amount,interest,category,notes,pending,loan,seq,task,event) VALUES(NULLIF(?,0),?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET kind=excluded.kind,title=excluded.title,day=excluded.day,account=excluded.account,destination=excluded.destination,amount=excluded.amount,interest=excluded.interest,category=excluded.category,notes=excluded.notes,pending=excluded.pending,task=excluded.task,event=excluded.event RETURNING id")
 .bind(v.id).bind(&v.kind).bind(&v.title).bind(&v.day).bind(account).bind(v.destination).bind(v.amount).bind(v.interest).bind(v.category).bind(&v.notes).bind(v.pending).bind(loan).bind(seq).bind(v.task).bind(v.event).fetch_one(&mut *c).await?;
    if let Some(s) = sub
        && v.id == 0
    {
        advance_subscription(c, s, &v.scheduled, Some(id)).await?;
    }
    if let (Some(l), Some(n)) = (loan, seq) {
        if v.id == 0 {
            sqlx::query("INSERT INTO loan_payments VALUES(?,?,?)")
                .bind(l)
                .bind(n)
                .bind(id)
                .execute(&mut *c)
                .await?;
        }
        let changed=sqlx::query("UPDATE loan_installments SET interest=?,principal=?,balance=(SELECT principal FROM loans WHERE id=?)-(SELECT sum(amount-interest) FROM transactions WHERE loan=? AND seq>0) WHERE loan=? AND seq=?")
   .bind(v.interest).bind(v.amount-v.interest).bind(l).bind(l).bind(l).bind(n).execute(&mut *c).await?;
        check(changed.rows_affected() == 1, "还款计划已结清")?;
        schedule(c, l).await?;
    }
    Ok(id)
}
pub async fn write(
    State(app): State<App>,
    Path(resource): Path<String>,
    Json(v): Json<Input>,
) -> Response {
    let _lock = app.writer.lock().await;
    let mut c = app.pool.begin().await?;
    let op = match (resource.as_str(), v.action.as_str()) {
        ("subscriptions", "skip") => {
            Some(advance_subscription(&mut c, v.id, &v.scheduled, None).await?)
        }
        ("subscriptions" | "loans", "delete") => Some(delete_plan(&mut c, &resource, &v).await?),
        _ => None,
    };
    if let Some(id) = op {
        c.commit().await?;
        return Ok(Json(json!({"id":id})));
    }
    if !matches!(resource.as_str(), "budgets" | "tags") && v.action != "undo" {
        check(!v.title.trim().is_empty(), "名称不能为空")?;
    }
    let id = match resource.as_str() {
        "accounts" => account(&mut c, &v).await?,
        "subscriptions" => subscription(&mut c, &v).await?,
        "loans" => loan(&mut c, &v, app.today()).await?,
        "transactions" if v.action == "undo" => undo(&mut c, v.id).await?,
        "transactions" => book(&mut c, &v, app.today()).await?,
        "budgets" => budget(&mut c, &v).await?,
        "tags" => tag(&mut c, &v).await?,
        _ => return Err(Error::bad("未知财务操作")),
    };
    if matches!(
        resource.as_str(),
        "subscriptions" | "loans" | "transactions"
    ) && v.action != "undo"
    {
        save_tags(&mut c, &resource, id, &v.tags).await?;
    }
    c.commit().await?;
    Ok(Json(json!({"id":id})))
}
