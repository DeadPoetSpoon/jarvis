use crate::{
    App,
    web::{Api, Error, check},
};
use axum::{
    Json,
    extract::{Path, Query, State},
};
use chrono::{Datelike, Days, NaiveDate as Date, NaiveDateTime, Utc};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sqlx::{FromRow, SqliteConnection};

#[derive(Deserialize, Serialize, FromRow, Default)]
#[serde(default)]
struct Sub {
    title: String,
    done: bool,
}

#[derive(Deserialize, Serialize, FromRow, Default)]
#[serde(default)]
pub struct Item {
    id: i64,
    title: String,
    notes: String,
    category: Option<i64>,
    start: String,
    #[sqlx(default)]
    due: Option<String>,
    #[sqlx(default)]
    importance: i32,
    #[sqlx(default)]
    urgency: i32,
    #[sqlx(default)]
    mode: String,
    #[sqlx(default)]
    through: Option<String>,
    #[sqlx(default)]
    kind: String,
    #[sqlx(default)]
    step: i32,
    #[sqlx(default)]
    weekdays: i32,
    #[sqlx(default)]
    until: Option<String>,
    #[sqlx(default)]
    from_completion: bool,
    #[sqlx(default)]
    next_day: Option<String>,
    #[sqlx(default)]
    yearly: bool,
    #[sqlx(default)]
    finish: String,
    #[sqlx(default)]
    all_day: bool,
    #[sqlx(skip)]
    subtasks: Vec<Sub>,
    #[sqlx(skip)]
    tags: Vec<String>,
    #[sqlx(skip)]
    current: Option<Date>,
    #[sqlx(skip)]
    deadline: Option<String>,
    #[sqlx(skip)]
    calendar: Vec<Date>,
}

const TASKS: &str = "SELECT t.*,r.kind,r.step,r.weekdays,r.until,r.from_completion,r.next_day FROM tasks t JOIN task_recurrences r ON t.id=r.task";
pub(crate) fn date(s: &str) -> Api<Date> {
    let d = s.parse::<Date>().map_err(|_| Error::bad("日期格式错误"))?;
    check((1900..=2199).contains(&d.year()), "日期超出范围")?;
    Ok(d)
}
fn time(s: &str) -> Api<NaiveDateTime> {
    let d = NaiveDateTime::parse_from_str(s, "%Y-%m-%dT%H:%M")
        .map_err(|_| Error::bad("时间格式错误"))?;
    check(
        (1900..=2199).contains(&d.year()) && d.format("%Y-%m-%dT%H:%M").to_string() == s,
        "时间超出范围",
    )?;
    Ok(d)
}
impl Item {
    fn occurs(&self, start: Date, d: Date) -> bool {
        if d < start || self.until.as_ref().is_some_and(|u| d.to_string() > *u) {
            return false;
        }
        if self.from_completion {
            return self.next_day.as_deref().unwrap_or(&self.start) == d.to_string();
        }
        match self.kind.as_str() {
            "daily" => true,
            "workdays" => d.weekday().number_from_monday() <= 5,
            "weekly" => {
                ((d - start).num_days() / 7) % i64::from(self.step.max(1)) == 0
                    && self.weekdays & (1 << d.weekday().num_days_from_monday()) != 0
            }
            "monthly" => {
                d.day() == start.day()
                    || (d.day() < start.day() && d.succ_opt().is_some_and(|next| next.day() == 1))
            }
            "interval" => (d - start).num_days() % i64::from(self.step) == 0,
            _ => d == start,
        }
    }
    async fn sync(&mut self, c: &mut SqliteConnection, today: Date) -> Api<()> {
        if self.mode != "active" {
            return Ok(());
        }
        let start = date(&self.start)?;
        if self.from_completion {
            let next = date(self.next_day.as_deref().unwrap_or(&self.start))?;
            if next<=today && self.occurs(start,next) && sqlx::query_scalar::<_,i64>("SELECT count(*) FROM task_occurrences WHERE task=? AND (status='open' OR day=?)").bind(self.id).bind(next.to_string()).fetch_one(&mut *c).await?==0{
              reset_subs(c,self.id).await?;
              sqlx::query("INSERT INTO task_occurrences(task,day,status) VALUES(?,?,'open')").bind(self.id).bind(next.to_string()).execute(c).await?;
            }
            return Ok(());
        }
        let mut day = if let Some(s) = &self.through {
            date(s)?.succ_opt().unwrap()
        } else {
            start
        };
        if self.kind == "once" && day > start {
            return Ok(());
        }
        let end = if self.kind == "once" {
            start.min(today)
        } else {
            self.until
                .as_deref()
                .map(date)
                .transpose()?
                .unwrap_or(today)
                .min(today)
        };
        if day > end {
            return Ok(());
        }
        let mut pending = Vec::new();
        while day <= end {
            if self.occurs(start, day) {
                pending.push(day.to_string())
            }
            day = day.succ_opt().unwrap();
        }
        if !pending.is_empty() {
            if self.through.is_some() {
                reset_subs(c, self.id).await?;
            }
            sqlx::query("UPDATE task_occurrences SET status='missed',changed=CURRENT_TIMESTAMP WHERE task=? AND status='open'")
              .bind(self.id).execute(&mut *c).await?;
            sqlx::query("INSERT OR IGNORE INTO task_occurrences(task,day,status) SELECT ?,value,CASE WHEN key=? THEN 'open' ELSE 'missed' END FROM json_each(?)")
        .bind(self.id).bind(pending.len() as i64-1).bind(json!(pending).to_string()).execute(&mut *c).await?;
        }
        sqlx::query("UPDATE tasks SET through=? WHERE id=?")
            .bind(end.to_string())
            .bind(self.id)
            .execute(c)
            .await?;
        self.through = Some(end.to_string());
        Ok(())
    }
}
async fn reset_subs(c: &mut SqliteConnection, id: i64) -> Api<()> {
    sqlx::query("UPDATE subtasks SET done=0 WHERE task=?")
        .bind(id)
        .execute(c)
        .await?;
    Ok(())
}
#[derive(Serialize, FromRow)]
struct Occurrence {
    id: i64,
    snapshot: Option<String>,
    task: i64,
    day: String,
    status: String,
    changed: String,
}
#[derive(Deserialize, Serialize, FromRow)]
pub struct Category {
    #[serde(default)]
    parent: Option<i64>,
    #[serde(default)]
    scope: String,
    #[serde(default)]
    icon: String,
    #[serde(default)]
    id: i64,
    name: String,
    color: String,
    position: i32,
}
#[derive(Deserialize)]
pub struct Month {
    month: Option<String>,
}

pub async fn list(State(a): State<App>, Query(q): Query<Month>) -> Api<Json<Value>> {
    let _guard = a.writer.lock().await;
    let now = Utc::now().with_timezone(&a.tz);
    let today = now.date_naive();
    let first = if let Some(m) = q.month {
        date(&format!("{m}-01"))?
    } else {
        today.with_day(1).unwrap()
    };
    let mut c = a.pool.begin().await?;
    let mut tasks = sqlx::query_as::<_, Item>(TASKS).fetch_all(&mut *c).await?;
    for t in &mut tasks {
        t.sync(&mut c, today).await?;
        let start = date(&t.start)?;
        t.current=sqlx::query_scalar::<_,String>("SELECT day FROM task_occurrences WHERE task=? AND status='open' ORDER BY day DESC LIMIT 1").bind(t.id).fetch_optional(&mut *c).await?.as_deref().map(date).transpose()?;
        if let Some(due) = &t.due {
            let d = time(due)? + (t.current.unwrap_or(start) - start);
            t.deadline = Some(d.format("%Y-%m-%dT%H:%M").to_string());
        }
        if t.mode == "active" {
            t.calendar = (0..31)
                .map(|n| first + Days::new(n))
                .filter(|d| d.month() == first.month() && t.occurs(start, *d))
                .collect();
        }
        t.subtasks =
            sqlx::query_as("SELECT title,done FROM subtasks WHERE task=? ORDER BY position")
                .bind(t.id)
                .fetch_all(&mut *c)
                .await?;
        t.tags = sqlx::query_scalar("SELECT name FROM tags JOIN task_tags ON tag=id WHERE task=?")
            .bind(t.id)
            .fetch_all(&mut *c)
            .await?;
    }
    let mut events = sqlx::query_as::<_, Item>("SELECT * FROM events ORDER BY start")
        .fetch_all(&mut *c)
        .await?;
    for e in &mut events {
        e.tags =
            sqlx::query_scalar("SELECT name FROM tags JOIN event_tags ON tag=id WHERE event=?")
                .bind(e.id)
                .fetch_all(&mut *c)
                .await?;
    }
    let history = sqlx::query_as::<_, Occurrence>(
        "SELECT * FROM task_occurrences WHERE status!='open' ORDER BY day DESC,changed DESC",
    )
    .fetch_all(&mut *c)
    .await?;
    let tags = sqlx::query_scalar::<_, String>("SELECT name FROM tags ORDER BY name")
        .fetch_all(&mut *c)
        .await?;
    for h in &history {
        let d = date(&h.day)?;
        if d.year() == first.year()
            && d.month() == first.month()
            && let Some(t) = tasks.iter_mut().find(|t| t.id == h.task)
            && !t.calendar.contains(&d)
        {
            t.calendar.push(d);
        }
    }
    let categories = sqlx::query_as::<_, Category>("SELECT * FROM categories ORDER BY position,id")
        .fetch_all(&mut *c)
        .await?;
    c.commit().await?;
    Ok(Json(
        json!({"tags":tags,"tasks":tasks,"events":events,"history":history,"categories":categories,"now":now.format("%Y-%m-%dT%H:%M").to_string(),"timezone":a.tz.to_string()}),
    ))
}

async fn save_tags(c: &mut SqliteConnection, is_task: bool, id: i64, tags: &[String]) -> Api<()> {
    let (del, ins) = if is_task {
        (
            "DELETE FROM task_tags WHERE task=?",
            "INSERT OR IGNORE INTO task_tags SELECT ?,id FROM tags WHERE name=?",
        )
    } else {
        (
            "DELETE FROM event_tags WHERE event=?",
            "INSERT OR IGNORE INTO event_tags SELECT ?,id FROM tags WHERE name=?",
        )
    };
    sqlx::query(del).bind(id).execute(&mut *c).await?;
    for tag in tags.iter().map(|s| s.trim()).filter(|s| !s.is_empty()) {
        sqlx::query("INSERT OR IGNORE INTO tags(name) VALUES(?)")
            .bind(tag)
            .execute(&mut *c)
            .await?;
        sqlx::query(ins).bind(id).bind(tag).execute(&mut *c).await?;
    }
    Ok(())
}
async fn get_task(c: &mut SqliteConnection, id: i64) -> Api<Item> {
    Ok(sqlx::query_as(&format!("{TASKS} WHERE t.id=?"))
        .bind(id)
        .fetch_one(c)
        .await?)
}
pub async fn save(
    State(a): State<App>,
    Path(resource): Path<String>,
    Json(mut t): Json<Item>,
) -> Api<Json<Value>> {
    let _guard = a.writer.lock().await;
    let mut c = a.pool.begin().await?;
    let today = a.today();
    let title = t.title.trim();
    check(
        !title.is_empty()
            && title.chars().count() <= 200
            && t.tags.len() <= 50
            && t.subtasks.len() <= 100,
        "请检查标题、标签或子任务数量",
    )?;
    let is_task = resource == "tasks";
    let id = if is_task {
        let start = date(&t.start)?;
        t.start = start.to_string();
        if let Some(s) = &t.due {
            check(time(s)?.date() >= start, "截止日期早于开始日期")?;
        }
        if let Some(s) = &t.until {
            let end = date(s)?;
            check(end >= start, "重复结束日期早于开始日期")?;
            t.until = Some(end.to_string());
        }
        check(
            (1..=4).contains(&t.importance) && (1..=4).contains(&t.urgency),
            "优先级应为 1 至 4",
        )?;
        check(
            matches!(
                t.kind.as_str(),
                "once" | "daily" | "workdays" | "weekly" | "monthly" | "interval"
            ) && (t.kind != "weekly" || (1..=127).contains(&t.weekdays))
                && (t.kind != "interval" || (1..=3650).contains(&t.step)),
            "请检查重复规则",
        )?;
        if t.kind == "once" {
            t.until = None
        }
        if t.kind == "once" {
            t.from_completion = false;
        }
        if t.kind == "weekly" {
            check((0..=52).contains(&t.step), "周间隔无效")?;
        }
        let mut next_day = if t.from_completion {
            Some(t.start.clone())
        } else {
            None
        };
        let id = if t.id == 0 {
            sqlx::query("INSERT INTO tasks(title,notes,category,start,due,importance,urgency) VALUES(?,?,?,?,?,?,?)").bind(title).bind(&t.notes).bind(t.category).bind(&t.start).bind(&t.due).bind(t.importance).bind(t.urgency).execute(&mut *c).await?.last_insert_rowid()
        } else {
            let mut old = get_task(&mut c, t.id).await?;
            old.sync(&mut c, today).await?;
            if (
                old.start,
                old.kind,
                old.step,
                old.weekdays,
                old.until,
                old.from_completion,
            ) != (
                t.start.clone(),
                t.kind.clone(),
                t.step,
                t.weekdays,
                t.until.clone(),
                t.from_completion,
            ) {
                sqlx::query("DELETE FROM task_occurrences WHERE task=? AND status='open'")
                    .bind(t.id)
                    .execute(&mut *c)
                    .await?;
                sqlx::query("UPDATE tasks SET through=NULL WHERE id=?")
                    .bind(t.id)
                    .execute(&mut *c)
                    .await?;
            } else {
                next_day = old.next_day;
            }
            sqlx::query("UPDATE tasks SET title=?,notes=?,category=?,start=?,due=?,importance=?,urgency=? WHERE id=?").bind(title).bind(&t.notes).bind(t.category).bind(&t.start).bind(&t.due).bind(t.importance).bind(t.urgency).bind(t.id).execute(&mut *c).await?;
            t.id
        };
        sqlx::query("INSERT OR REPLACE INTO task_recurrences VALUES(?,?,?,?,?,?,?)")
            .bind(id)
            .bind(&t.kind)
            .bind(t.step)
            .bind(t.weekdays)
            .bind(&t.until)
            .bind(t.from_completion)
            .bind(next_day)
            .execute(&mut *c)
            .await?;
        sqlx::query("DELETE FROM subtasks WHERE task=?")
            .bind(id)
            .execute(&mut *c)
            .await?;
        for (i, s) in t.subtasks.iter().enumerate() {
            check(!s.title.trim().is_empty(), "子任务名称不能为空")?;
            sqlx::query("INSERT INTO subtasks VALUES(?,?,?,?)")
                .bind(id)
                .bind(i as i64)
                .bind(s.title.trim())
                .bind(s.done)
                .execute(&mut *c)
                .await?;
        }
        id
    } else {
        check(resource == "events", "未知类型")?;
        check(
            time(&t.finish)? > time(&t.start)?,
            "结束时间必须晚于开始时间",
        )?;
        if t.id == 0 {
            sqlx::query(
                "INSERT INTO events(title,notes,category,start,finish,all_day,yearly) VALUES(?,?,?,?,?,?,?)",
            )
            .bind(title)
            .bind(&t.notes)
            .bind(t.category)
            .bind(&t.start)
            .bind(&t.finish)
            .bind(t.all_day).bind(t.yearly)
            .execute(&mut *c)
            .await?
            .last_insert_rowid()
        } else {
            let r=sqlx::query("UPDATE events SET title=?,notes=?,category=?,start=?,finish=?,all_day=?,yearly=? WHERE id=?").bind(title).bind(&t.notes).bind(t.category).bind(&t.start).bind(&t.finish).bind(t.all_day).bind(t.yearly).bind(t.id).execute(&mut *c).await?;
            check(r.rows_affected() == 1, "日程已删除")?;
            t.id
        }
    };
    save_tags(&mut c, is_task, id, &t.tags).await?;
    c.commit().await?;
    Ok(Json(json!({"id":id})))
}

#[derive(Deserialize)]
pub struct Change {
    occurrence: Option<i64>,
    action: String,
    day: Option<String>,
    quadrant: Option<u8>,
    position: Option<i64>,
    done: Option<bool>,
}
pub async fn change(
    State(a): State<App>,
    Path(id): Path<i64>,
    Json(cmd): Json<Change>,
) -> Api<Json<Value>> {
    let _guard = a.writer.lock().await;
    let mut c = a.pool.begin().await?;
    let mut t = get_task(&mut c, id).await?;
    let today = a.today();
    t.sync(&mut c, today).await?;
    match cmd.action.as_str() {
        "done" | "skipped" | "undo" => {
            let day = date(cmd.day.as_deref().unwrap_or(""))?;
            let undo = cmd.action == "undo";
            let next = if undo {
                if sqlx::query_scalar::<_, i64>(
                    "SELECT count(*) FROM task_occurrences WHERE task=? AND (day>? OR (day=? AND id>?))",
                )
                .bind(id)
                .bind(day.to_string()).bind(day.to_string()).bind(cmd.occurrence.unwrap_or(i64::MAX))
                .fetch_one(&mut *c)
                .await?
                    > 0
                {
                    "missed"
                } else {
                    "open"
                }
            } else {
                cmd.action.as_str()
            };
            check(t.mode == "active", "请先恢复任务")?;
            let res=sqlx::query("UPDATE task_occurrences SET status=?,changed=CURRENT_TIMESTAMP WHERE task=? AND day=? AND id=COALESCE(?,(SELECT max(id) FROM task_occurrences WHERE task=? AND day=? AND (status='open' OR ?))) AND ((? AND status IN ('done','skipped')) OR (NOT ? AND status='open'))")
        .bind(next).bind(id).bind(day.to_string()).bind(cmd.occurrence).bind(id).bind(day.to_string()).bind(undo).bind(undo).bind(undo).execute(&mut *c).await?;
            check(res.rows_affected() == 1, "该次任务状态已改变，请刷新")?;
            if t.from_completion && next != "missed" {
                let n = if undo {
                    day
                } else {
                    match t.kind.as_str() {
                        "weekly" => today + Days::new(t.step.max(1) as u64 * 7),
                        "monthly" => today + chrono::Months::new(1),
                        "interval" => today + Days::new(t.step as u64),
                        "workdays" if today.weekday().number_from_monday() >= 5 => {
                            today + Days::new(8 - today.weekday().number_from_monday() as u64)
                        }
                        _ => today + Days::new(1),
                    }
                };
                sqlx::query("UPDATE task_recurrences SET next_day=? WHERE task=?")
                    .bind(n.to_string())
                    .bind(id)
                    .execute(&mut *c)
                    .await?;
            }
        }
        "pause" | "archive" | "resume" => {
            let mode = match cmd.action.as_str() {
                "pause" => "paused",
                "archive" => "archived",
                _ => "active",
            };
            check(mode != "paused" || t.kind != "once", "一次性任务无法暂停")?;
            if mode == "active"
                && t.mode != "active"
                && t.kind != "once"
                && t.through.as_deref() != Some(today.to_string().as_str())
            {
                sqlx::query("UPDATE tasks SET through=? WHERE id=?")
                    .bind(today.pred_opt().unwrap().to_string())
                    .bind(id)
                    .execute(&mut *c)
                    .await?;
            }
            sqlx::query("UPDATE tasks SET mode=? WHERE id=?")
                .bind(mode)
                .bind(id)
                .execute(&mut *c)
                .await?;
        }
        "move" => {
            let q = cmd.quadrant.unwrap_or_default();
            check((1..=4).contains(&q), "无效象限")?;
            let level = |n: i32, high: bool| if high { n.max(3) } else { n.min(2) };
            sqlx::query("UPDATE tasks SET importance=?,urgency=? WHERE id=?")
                .bind(level(t.importance, q <= 2))
                .bind(level(t.urgency, q % 2 == 1))
                .bind(id)
                .execute(&mut *c)
                .await?;
        }
        "subtask" => {
            check(cmd.done.is_some(), "请指定子任务状态")?;
            let r = sqlx::query("UPDATE subtasks SET done=? WHERE task=? AND position=?")
                .bind(cmd.done)
                .bind(id)
                .bind(cmd.position)
                .execute(&mut *c)
                .await?;
            check(r.rows_affected() == 1, "找不到子任务")?;
        }
        _ => return Err(Error::bad("未知操作")),
    }
    c.commit().await?;
    Ok(Json(json!({"ok":true})))
}

pub async fn category(State(a): State<App>, Json(cat): Json<Category>) -> Api<Json<Value>> {
    check(
        !cat.name.trim().is_empty()
            && cat.color.len() == 7
            && cat.color.starts_with('#')
            && cat.color[1..].bytes().all(|b| b.is_ascii_hexdigit()),
        "类别名称或颜色错误",
    )?;
    let _guard = a.writer.lock().await;
    if let Some(parent) = cat.parent {
        let valid=sqlx::query_scalar::<_,i64>("SELECT count(*) FROM categories WHERE id=? AND parent IS NULL AND NOT EXISTS(SELECT 1 FROM categories WHERE parent=?)").bind(parent).bind(cat.id).fetch_one(&a.pool).await?;
        check(parent != cat.id && valid == 1, "仅支持两级类别")?;
    }
    let scope = if cat.scope.is_empty() {
        "all"
    } else {
        &cat.scope
    };
    check(
        matches!(scope, "all" | "finance" | "planner"),
        "未知类别范围",
    )?;
    let id:i64=sqlx::query_scalar("INSERT INTO categories(id,name,color,position,parent,scope,icon) VALUES(NULLIF(?,0),?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name,color=excluded.color,position=excluded.position,parent=excluded.parent,scope=excluded.scope,icon=excluded.icon RETURNING id")
 .bind(cat.id).bind(cat.name.trim()).bind(cat.color).bind(cat.position).bind(cat.parent).bind(scope).bind(cat.icon).fetch_one(&a.pool).await?;
    Ok(Json(json!({"id":id})))
}
pub async fn remove(
    State(a): State<App>,
    Path((resource, id)): Path<(String, i64)>,
) -> Api<Json<Value>> {
    let query = match resource.as_str() {
        "events" => "DELETE FROM events WHERE id=?",
        "categories" => "DELETE FROM categories WHERE id=?",
        "tasks" => "DELETE FROM tasks WHERE id=?",
        _ => return Err(Error::bad("未知类型")),
    };
    sqlx::query(query).bind(id).execute(&a.pool).await?;
    Ok(Json(json!({"ok":true})))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn recurrence_boundaries() {
        let start = date("2024-01-31").unwrap();
        let mut t = Item {
            kind: "monthly".into(),
            ..Default::default()
        };
        for (d, ok) in [
            ("2024-02-29", true),
            ("2024-03-30", false),
            ("2024-03-31", true),
            ("2025-02-28", true),
        ] {
            assert_eq!(t.occurs(start, date(d).unwrap()), ok);
        }
        t.kind = "workdays".into();
        assert!(!t.occurs(start, date("2024-02-03").unwrap()));
        t.kind = "weekly".into();
        t.weekdays = 1 | 4;
        assert!(t.occurs(start, date("2024-02-05").unwrap()));
        assert!(!t.occurs(start, date("2024-02-06").unwrap()));
        t.kind = "interval".into();
        t.step = 3;
        assert!(t.occurs(start, date("2024-02-03").unwrap()));
        t.until = Some("2024-02-03".into());
        assert!(!t.occurs(start, date("2024-02-06").unwrap()));
    }
    #[tokio::test]
    async fn biweekly_from_completion_and_undo() {
        let dir = tempfile::tempdir().unwrap();
        let app = App::open(dir.path().into(), None).await.unwrap();
        let today = app.today();
        let due = (today - Days::new(3)).to_string();
        let task = Item {
            title: "biweekly".into(),
            kind: "weekly".into(),
            weekdays: 127,
            step: 2,
            importance: 2,
            urgency: 2,
            start: due.clone(),
            from_completion: true,
            ..Default::default()
        };
        let Json(r) = save(State(app.clone()), Path("tasks".into()), Json(task))
            .await
            .unwrap();
        let id = r["id"].as_i64().unwrap();
        let load = || list(State(app.clone()), Query(Month { month: None }));
        assert_eq!(load().await.unwrap().0["tasks"][0]["current"], due);
        let apply = |action: &str| {
            change(
                State(app.clone()),
                Path(id),
                Json(Change {
                    action: action.into(),
                    day: Some(due.clone()),
                    occurrence: None,
                    position: None,
                    done: None,
                    quadrant: None,
                }),
            )
        };
        let _ = apply("done").await.unwrap();
        let Json(data) = load().await.unwrap();
        assert_eq!(
            data["tasks"][0]["next_day"],
            (today + Days::new(14)).to_string()
        );
        assert!(data["tasks"][0]["current"].is_null());
        let _ = apply("undo").await.unwrap();
        assert_eq!(load().await.unwrap().0["tasks"][0]["current"], due);
    }
    #[tokio::test]
    async fn records_and_matrix() {
        let dir = tempfile::tempdir().unwrap();
        let a = App::open(dir.path().into(), None).await.unwrap();
        let state = || State(a.clone());
        let today = a.today();
        let start = today - Days::new(3);
        let t = Item {
            kind: "daily".into(),
            importance: 4,
            urgency: 1,
            title: "example".into(),
            start: start.to_string(),
            tags: vec!["home".into()],
            due: Some(format!("{start}T18:00")),
            ..Default::default()
        };
        let Json(r) = save(state(), Path("tasks".into()), Json(t)).await.unwrap();
        let id = r["id"].as_i64().unwrap();
        let load = || list(state(), Query(Month { month: None }));
        let Json(v) = load().await.unwrap();
        assert_eq!(v["history"].as_array().unwrap().len(), 3);
        assert_eq!(v["tasks"][0]["current"], json!(today));
        assert_eq!(v["tasks"][0]["deadline"], format!("{today}T18:00"));
        let apply = |action: &str| {
            change(
                state(),
                Path(id),
                Json(Change {
                    occurrence: None,
                    action: action.into(),
                    day: Some(today.to_string()),
                    quadrant: Some(1),
                    position: None,
                    done: None,
                }),
            )
        };
        let _ = apply("done").await.unwrap();
        assert!(apply("done").await.is_err());
        let _ = apply("undo").await.unwrap();
        let _ = apply("move").await.unwrap();
        let Json(v) = load().await.unwrap();
        assert_eq!(v["history"].as_array().unwrap().len(), 3);
        assert_eq!(v["tasks"][0]["importance"], 4);
        assert_eq!(v["tasks"][0]["urgency"], 3);
        assert_eq!(v["tasks"][0]["tags"][0], "home");
        let _ = apply("skipped").await.unwrap();
        let _ = apply("pause").await.unwrap();
        let _ = apply("resume").await.unwrap();
        let Json(v) = load().await.unwrap();
        assert!(v["tasks"][0]["current"].is_null());
        assert_eq!(v["history"][0]["status"], "skipped");
    }
    #[tokio::test]
    async fn category_delete_preserves_event() {
        let dir = tempfile::tempdir().unwrap();
        let app = App::open(dir.path().into(), None).await.unwrap();
        let state = || State(app.clone());
        let Json(r) = category(
            state(),
            Json(Category {
                parent: None,
                scope: "all".into(),
                icon: String::new(),
                id: 0,
                name: "工作".into(),
                color: "#123456".into(),
                position: 0,
            }),
        )
        .await
        .unwrap();
        let id = r["id"].as_i64().unwrap();
        let event = Item {
            title: "meeting".into(),
            category: Some(id),
            start: "2026-01-01T11:00".into(),
            finish: "2026-01-01T12:00".into(),
            ..Default::default()
        };
        let _ = save(state(), Path("events".into()), Json(event))
            .await
            .unwrap();
        let _ = remove(state(), Path(("categories".into(), id)))
            .await
            .unwrap();
        app.pool.close().await;
        let app = App::open(dir.path().into(), None).await.unwrap();
        let Json(list) = list(State(app), Query(Month { month: None }))
            .await
            .unwrap();
        assert_eq!(list["events"][0]["title"], "meeting");
        assert!(list["events"][0]["category"].is_null());
    }
}
