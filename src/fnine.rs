use crate::{
    App,
    web::{Api, Error},
};
use axum::{
    Json,
    extract::{Path, State},
    http::{StatusCode, header::CONTENT_TYPE},
    response::{IntoResponse, Response},
};
use reqwest::{Client, Url};
use serde::{Deserialize, Serialize, de::DeserializeOwned};
use serde_json::{Value, json};
use std::time::Duration;
use tokio::sync::RwLock;
use uuid::Uuid;

// Jarvis is single-user. Each connection has its own in-memory cookie jar.
// The browser cannot change the FNine destination or access the service cookie.
pub struct Fnine {
    pub origin: String,
    session: RwLock<Option<Client>>,
}

impl Fnine {
    pub fn new(origin: &str, production: bool) -> anyhow::Result<Self> {
        let url = Url::parse(origin)?;
        let local = !production
            && url.scheme() == "http"
            && matches!(url.host_str(), Some("127.0.0.1" | "localhost" | "[::1]"));
        anyhow::ensure!(
            (url.scheme() == "https" || local)
                && url.username().is_empty()
                && url.password().is_none()
                && url.path() == "/"
                && url.query().is_none()
                && url.fragment().is_none(),
            "Invalid JARVIS_FNINE_ORIGIN"
        );
        Ok(Self {
            origin: url.origin().ascii_serialization(),
            session: RwLock::new(None),
        })
    }
}

fn configured(app: &App) -> Api<&Fnine> {
    app.fnine
        .as_deref()
        .ok_or_else(|| Error::bad("尚未配置 FNine 地址"))
}

fn unavailable(_: reqwest::Error) -> Error {
    Error::host("连接 FNine 失败，请检查服务和地址")
}

#[derive(Deserialize, Serialize)]
pub struct Login {
    member_id: String,
    pin: String,
}

pub async fn login(State(app): State<App>, Json(input): Json<Login>) -> Api<Json<Value>> {
    let f = configured(&app)?;
    if input.member_id.is_empty()
        || input.member_id.len() > 64
        || (!input.pin.is_empty()
            && (!(4..=32).contains(&input.pin.len())
                || !input.pin.bytes().all(|c| c.is_ascii_digit())))
    {
        return Err(Error::bad("请检查成员 ID 和 PIN"));
    }
    let client = Client::builder()
        .cookie_store(true)
        .redirect(reqwest::redirect::Policy::none())
        .timeout(Duration::from_secs(5))
        .build()
        .map_err(unavailable)?;
    let response = client
        .post(format!("{}/login", f.origin))
        .form(&input)
        .send()
        .await
        .map_err(unavailable)?;
    match response.status() {
        StatusCode::SEE_OTHER => (),
        StatusCode::BAD_REQUEST | StatusCode::UNAUTHORIZED => {
            return Err(Error::bad(
                "登录失败，请检查成员 ID 和 PIN，并确认已在 FNine 完成初始设置",
            ));
        }
        _ => return Err(Error::host("FNine 登录服务不可用")),
    }
    let previous = f.session.write().await.replace(client);
    end_session(f, previous).await;
    Ok(Json(json!({"connected": true})))
}

async fn end_session(f: &Fnine, session: Option<Client>) {
    if let Some(client) = session {
        let _ = client.post(format!("{}/logout", f.origin)).send().await;
    }
}

pub async fn logout(State(app): State<App>) -> Api<Json<Value>> {
    let f = configured(&app)?;
    let session = f.session.write().await.take();
    end_session(f, session).await;
    Ok(Json(json!({"connected": false})))
}

#[derive(Deserialize)]
struct Shelf {
    total: usize,
    items: Vec<Book>,
}

#[derive(Deserialize)]
struct Book {
    id: Uuid,
    title: String,
    author: String,
    finished: bool,
}

#[derive(Deserialize)]
struct Progress {
    chapter: u32,
    position: f64,
    updated_at: String,
}

#[derive(Deserialize)]
struct Chapter {
    index: u32,
    label: String,
}

async fn details<T: DeserializeOwned>(client: &Client, url: String) -> Option<T> {
    client
        .get(url)
        .send()
        .await
        .ok()?
        .error_for_status()
        .ok()?
        .json()
        .await
        .ok()
}

async fn book_info(client: &Client, origin: &str, book: Book) -> Value {
    let base = format!("{origin}/api/v1/books/{}", book.id);
    let (progress, toc) = tokio::join!(
        details::<Progress>(client, format!("{base}/progress")),
        details::<Vec<Chapter>>(client, format!("{base}/toc")),
    );
    let progress = progress.map(|p| {
        // Spine indices can skip an empty cover. Use the actual table of contents.
        let chapter = toc.as_ref().and_then(|entries| {
            entries.iter().find(|ch| ch.index == p.chapter).map(|ch| &ch.label)
        });
        json!({"chapter": chapter, "position": p.position.clamp(0., 1.), "updated_at": p.updated_at})
    });
    json!({"id": book.id, "title": book.title, "author": book.author, "progress": progress})
}

pub async fn reading(State(app): State<App>) -> Api<Json<Value>> {
    let f = configured(&app)?;
    let Some(client) = f.session.read().await.clone() else {
        return Ok(Json(json!({"status":"disconnected"})));
    };
    let response = client
        .get(format!(
            "{}/api/v1/books?status=reading&sort=last_read",
            f.origin
        ))
        .send()
        .await
        .map_err(unavailable)?;
    if response.status() == StatusCode::UNAUTHORIZED {
        return Ok(Json(json!({"status":"expired"})));
    }
    let shelf: Shelf = response
        .error_for_status()
        .map_err(unavailable)?
        .json()
        .await
        .map_err(unavailable)?;
    let recent = shelf.items.into_iter().filter(|b| !b.finished).take(3);
    let books =
        futures_util::future::join_all(recent.map(|book| book_info(&client, &f.origin, book)))
            .await;
    Ok(Json(
        json!({"status":"ready", "total":shelf.total, "books":books}),
    ))
}

pub async fn cover(State(app): State<App>, Path(id): Path<Uuid>) -> Result<Response, StatusCode> {
    let f = app.fnine.as_ref().ok_or(StatusCode::NOT_FOUND)?;
    let client = f
        .session
        .read()
        .await
        .clone()
        .ok_or(StatusCode::UNAUTHORIZED)?;
    let response = client
        .get(format!("{}/covers/{id}", f.origin))
        .send()
        .await
        .map_err(|_| StatusCode::BAD_GATEWAY)?;
    let content_type = response
        .headers()
        .get(CONTENT_TYPE)
        .ok_or(StatusCode::NOT_FOUND)?;
    if response.status() != StatusCode::OK
        || !matches!(
            content_type.to_str(),
            Ok("image/jpeg" | "image/png" | "image/gif" | "image/webp")
        )
    {
        return Err(StatusCode::NOT_FOUND);
    }
    let content_type = content_type.clone();
    let bytes = response
        .bytes()
        .await
        .map_err(|_| StatusCode::BAD_GATEWAY)?;
    Ok(([(CONTENT_TYPE, content_type)], bytes).into_response())
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::{
        Form, Router,
        extract::Query,
        http::{
            HeaderMap,
            header::{COOKIE, SET_COOKIE},
        },
        routing::{get, post},
    };
    use std::{collections::HashMap, sync::Arc};

    #[test]
    fn only_trusted_origins() {
        assert!(Fnine::new("https://books.example/", true).is_ok());
        assert!(Fnine::new("http://127.0.0.1:3000", false).is_ok());
        assert!(Fnine::new("http://127.0.0.1:3000", true).is_err());
        for url in [
            "http://books.example",
            "https://a@b",
            "https://a/path",
            "https://a?x",
            "file:///",
        ] {
            assert!(Fnine::new(url, false).is_err());
        }
    }

    #[tokio::test]
    async fn reading_uses_private_session_and_saved_spine_index() {
        let id = Uuid::new_v4();
        let server = Router::new()
            .route(
                "/login",
                post(|Form(input): Form<Login>| async move {
                    assert_eq!(input.member_id, "owner");
                    assert_eq!(input.pin, "0123");
                    (
                        StatusCode::SEE_OTHER,
                        [(SET_COOKIE, "fnine_session=test; HttpOnly; Path=/")],
                    )
                }),
            )
            .route(
                "/api/v1/books",
                get(
                    move |h: HeaderMap, Query(q): Query<HashMap<String, String>>| async move {
                        assert_eq!(h[COOKIE], "fnine_session=test");
                        assert_eq!(q["sort"], "last_read");
                        assert_eq!(q["status"], "reading");
                        let items = (0..4)
                            .map(|i| {
                                json!({
                                    "id": if i == 0 {id} else {Uuid::new_v4()},
                                    "title":format!("Book {i}"), "author":"Author", "finished":false
                                })
                            })
                            .collect::<Vec<_>>();
                        Json(json!({"total":4,"items":items}))
                    },
                ),
            )
            .route(
                &format!("/api/v1/books/{id}/progress"),
                get(|| async {
                    Json(json!({"chapter":2,"position":0.37,"updated_at":"2026-01-01T08:00:00Z"}))
                }),
            )
            .route(
                &format!("/api/v1/books/{id}/toc"),
                get(|| async {
                    Json(json!([{"index":1,"label":"前言"},{"index":2,"label":"第一章"}]))
                }),
            )
            .route(
                &format!("/covers/{id}"),
                get(|h: HeaderMap| async move {
                    assert_eq!(h[COOKIE], "fnine_session=test");
                    ([(CONTENT_TYPE, "image/png")], "image")
                }),
            );
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let origin = format!("http://{}", listener.local_addr().unwrap());
        let server = tokio::spawn(async move { axum::serve(listener, server).await.unwrap() });
        let dir = tempfile::tempdir().unwrap();
        let mut app = App::open(dir.path().into(), None).await.unwrap();
        app.fnine = Some(Arc::new(Fnine::new(&origin, false).unwrap()));
        let state = State(app);
        assert_eq!(
            reading(state.clone()).await.unwrap().0["status"],
            "disconnected"
        );
        let _ = login(
            state.clone(),
            Json(Login {
                member_id: "owner".into(),
                pin: "0123".into(),
            }),
        )
        .await
        .unwrap();
        let Json(shelf) = reading(state.clone()).await.unwrap();
        assert_eq!(shelf["total"], 4);
        let books = shelf["books"].as_array().unwrap();
        assert_eq!(books.len(), 3);
        assert_eq!(books[0]["progress"]["chapter"], "第一章");
        assert_eq!(books[0]["progress"]["position"], 0.37);
        assert!(books[1]["progress"].is_null());
        assert_eq!(
            cover(state.clone(), Path(id)).await.unwrap().headers()[CONTENT_TYPE],
            "image/png"
        );
        let _ = logout(state.clone()).await.unwrap();
        assert_eq!(
            cover(state, Path(id)).await.unwrap_err(),
            StatusCode::UNAUTHORIZED
        );
        server.abort();
    }
}
