use crate::{
    App,
    web::{Api, Error, check},
};
use axum::{
    Json,
    body::Bytes,
    extract::{Path, Query, State},
};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

#[derive(Serialize, sqlx::FromRow)]
pub struct Memo {
    id: String,
    kind: String,
    title: String,
    body: String,
    word_count: i64,
    archived: bool,
    revision: i64,
    created: String,
    updated: String,
}

#[derive(Deserialize, Default)]
pub struct Filter {
    kind: Option<String>,
    #[serde(default)]
    archived: bool,
    #[serde(default)]
    q: String,
    limit: Option<i64>,
    #[serde(default)]
    offset: i64,
}

pub async fn list(State(a): State<App>, Query(f): Query<Filter>) -> Api<Json<Value>> {
    let limit = f.limit.unwrap_or(20).clamp(1, 100);
    let mut items = sqlx::query_as::<_, Memo>(
        "SELECT id, kind, title,
            CASE WHEN kind='article' THEN substr(body, 1, 160) ELSE body END AS body,
            word_count, archived, revision, created, updated
         FROM memos WHERE archived=? AND (? IS NULL OR kind=?)
         AND (instr(lower(title),lower(?)) OR instr(lower(body),lower(?)))
         ORDER BY updated DESC, rowid DESC LIMIT ? OFFSET ?",
    )
    .bind(f.archived)
    .bind(&f.kind)
    .bind(&f.kind)
    .bind(f.q.trim())
    .bind(f.q.trim())
    .bind(limit + 1)
    .bind(f.offset.max(0))
    .fetch_all(&a.pool)
    .await?;
    let more = items.len() > limit as usize;
    items.truncate(limit as usize);
    Ok(Json(json!({"items":items, "more":more})))
}

pub async fn detail(State(a): State<App>, Path(id): Path<String>) -> Api<Json<Memo>> {
    Ok(Json(
        sqlx::query_as("SELECT * FROM memos WHERE id=?")
            .bind(id)
            .fetch_one(&a.pool)
            .await?,
    ))
}

#[derive(Deserialize)]
struct Edit {
    id: String,
    kind: String,
    title: String,
    body: String,
    word_count: u32,
    archived: bool,
    revision: i64,
}

pub async fn save(State(a): State<App>, bytes: Bytes) -> Api<Json<Value>> {
    let m: Edit = serde_json::from_slice(&bytes).map_err(|_| Error::bad("无效的备忘录"))?;
    check(
        uuid::Uuid::parse_str(&m.id).is_ok_and(|id| id.to_string() == m.id),
        "无效的记录编号",
    )?;
    check(m.revision >= 0 && m.revision < i64::MAX, "无效的版本")?;
    check(matches!(m.kind.as_str(), "short" | "article"), "未知类型")?;
    if m.kind == "short" {
        check(bytes.len() <= 128 * 1024, "短句过长，请改写为文章")?;
        check(m.title.is_empty(), "短句无需标题")?;
    }
    check(
        !m.title.trim().is_empty() || !m.body.trim().is_empty(),
        "内容不能为空",
    )?;

    // A stable client ID also covers a lost response to the first save.
    let _guard = a.writer.lock().await;
    let changed = if m.revision == 0 {
        sqlx::query(
            "INSERT INTO memos (kind,title,body,word_count,archived,id)
            VALUES (?,?,?,?,?,?) ON CONFLICT(id) DO NOTHING",
        )
        .bind(&m.kind)
        .bind(&m.title)
        .bind(&m.body)
        .bind(m.word_count)
        .bind(m.archived)
        .bind(&m.id)
        .execute(&a.pool)
        .await?
    } else {
        sqlx::query(
            "UPDATE memos SET kind=?,title=?,body=?,word_count=?,archived=?,
            updated=strftime('%Y-%m-%dT%H:%M:%fZ','now'),revision=revision+1
            WHERE id=? AND revision=? AND (kind='short' OR kind=?)",
        )
        .bind(&m.kind)
        .bind(&m.title)
        .bind(&m.body)
        .bind(m.word_count)
        .bind(m.archived)
        .bind(&m.id)
        .bind(m.revision)
        .bind(&m.kind)
        .execute(&a.pool)
        .await?
    };
    if changed.rows_affected() == 0 {
        let replay: bool = sqlx::query_scalar(
            "SELECT EXISTS(SELECT 1 FROM memos
            WHERE id=? AND revision=?+1 AND kind=? AND title=? AND body=? AND archived=?)",
        )
        .bind(&m.id)
        .bind(m.revision)
        .bind(m.kind)
        .bind(m.title)
        .bind(m.body)
        .bind(m.archived)
        .fetch_one(&a.pool)
        .await?;
        if !replay {
            return Err(Error::conflict());
        }
    }
    Ok(Json(json!({"id":m.id, "revision":m.revision+1})))
}

#[derive(Deserialize)]
pub struct Version {
    revision: i64,
}

pub async fn remove(
    State(a): State<App>,
    Path(id): Path<String>,
    Query(v): Query<Version>,
) -> Api<Json<Value>> {
    let _guard = a.writer.lock().await;
    let result = sqlx::query("DELETE FROM memos WHERE id=? AND revision=?")
        .bind(id)
        .bind(v.revision)
        .execute(&a.pool)
        .await?;
    if result.rows_affected() == 0 {
        return Err(Error::conflict());
    }
    Ok(Json(json!({"ok":true})))
}
