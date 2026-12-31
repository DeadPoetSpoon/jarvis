use crate::{App, fnine, host, memos, planner};
use askama::Template;
use axum::{
    Json, Router,
    extract::{ConnectInfo, DefaultBodyLimit, Request, State},
    http::{HeaderMap, HeaderValue, Method, StatusCode},
    middleware::{self, Next},
    response::{Html, IntoResponse, Response},
    routing::{get, post},
};
use serde_json::json;
use std::net::SocketAddr;

pub type Api<T> = Result<T, Error>;
#[derive(Debug)]
pub struct Error(StatusCode, String);
impl Error {
    pub fn conflict() -> Self {
        Self(StatusCode::CONFLICT, "备忘录已在其他位置更改或删除".into())
    }
    pub fn bad(s: &str) -> Self {
        Self(StatusCode::BAD_REQUEST, s.into())
    }
    pub fn host(s: &str) -> Self {
        Self(StatusCode::BAD_GATEWAY, s.into())
    }
}
impl From<sqlx::Error> for Error {
    fn from(e: sqlx::Error) -> Self {
        match e {
            sqlx::Error::RowNotFound => Self(StatusCode::NOT_FOUND, "记录不存在".into()),
            sqlx::Error::Database(ref x)
                if x.is_unique_violation() || x.is_foreign_key_violation() =>
            {
                Self::bad("名称重复或类别不存在")
            }
            _ => {
                tracing::error!(%e,"database");
                Self(StatusCode::INTERNAL_SERVER_ERROR, "数据库操作失败".into())
            }
        }
    }
}
impl IntoResponse for Error {
    fn into_response(self) -> Response {
        (self.0, Json(json!({"error":self.1}))).into_response()
    }
}
pub fn check(ok: bool, msg: &str) -> Api<()> {
    if ok { Ok(()) } else { Err(Error::bad(msg)) }
}

#[derive(Template)]
#[template(path = "index.html")]
struct Index {
    token: String,
    fnine_origin: String,
    local: bool,
    date: String,
}
async fn index(State(a): State<App>) -> Response {
    let page = Index {
        token: a.token.clone(),
        fnine_origin: a
            .fnine
            .as_ref()
            .map(|f| f.origin.clone())
            .unwrap_or_default(),
        local: a.auth.is_none(),
        date: a.today().format("%Y 年 %-m 月 %-d 日").to_string(),
    };
    match page.render() {
        Ok(html) => Html(html).into_response(),
        Err(_) => StatusCode::INTERNAL_SERVER_ERROR.into_response(),
    }
}
fn header<'a>(h: &'a HeaderMap, key: &str) -> &'a str {
    let mut all = h.get_all(key).iter();
    let value = all.next().and_then(|x| x.to_str().ok()).unwrap_or("");
    if all.next().is_some() { "" } else { value }
}
async fn guard(
    State(a): State<App>,
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
    request: Request,
    next: Next,
) -> Response {
    let h = request.headers();
    let host = header(h, "host");
    let origin = if let Some(auth) = &a.auth {
        if peer.ip() != auth.proxy
            || header(h, "tailscale-user-login") != auth.owner
            || host != &auth.origin[8..]
        {
            return StatusCode::FORBIDDEN.into_response();
        }
        auth.origin.clone()
    } else {
        let Ok(authority) = host.parse::<axum::http::uri::Authority>() else {
            return StatusCode::FORBIDDEN.into_response();
        };
        if !peer.ip().is_loopback() || !matches!(authority.host(), "localhost" | "127.0.0.1") {
            return StatusCode::FORBIDDEN.into_response();
        }
        format!("http://{host}")
    };
    if !matches!(*request.method(), Method::GET | Method::HEAD)
        && (header(h, "origin") != origin || header(h, "x-csrf-token") != a.token)
    {
        return (
            StatusCode::FORBIDDEN,
            Json(json!({"error":"身份验证失效，请重新加载页面"})),
        )
            .into_response();
    }
    let mut r = next.run(request).await;
    let h = r.headers_mut();
    h.insert("content-security-policy",HeaderValue::from_static("default-src 'self'; frame-ancestors 'none'; object-src 'none'; base-uri 'none'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; form-action 'self'"));
    h.insert("cache-control", HeaderValue::from_static("no-store"));
    h.insert(
        "x-content-type-options",
        HeaderValue::from_static("nosniff"),
    );
    r
}
async fn health(State(app): State<App>) -> (StatusCode, &'static str) {
    let probe =
        sqlx::query_scalar::<_, i64>("SELECT count(*) FROM _sqlx_migrations WHERE success=1")
            .fetch_one(&app.pool);
    match tokio::time::timeout(std::time::Duration::from_secs(2), probe).await {
        Ok(Ok(n)) if n > 0 => (StatusCode::OK, "ok"),
        _ => (StatusCode::SERVICE_UNAVAILABLE, "unavailable"),
    }
}

pub fn router(a: App) -> Router {
    let api = Router::new()
        .route(
            "/finance/{resource}",
            get(crate::finance::read).post(crate::finance::write),
        )
        .route("/planner", get(planner::list))
        .route(
            "/memos",
            get(memos::list)
                .post(memos::save)
                .layer(DefaultBodyLimit::max(2 * 1024 * 1024)),
        )
        .route("/memos/{id}", get(memos::detail).delete(memos::remove))
        .route("/fnine/reading", get(fnine::reading))
        .route("/fnine/covers/{id}", get(fnine::cover))
        .route("/fnine/login", post(fnine::login))
        .route("/fnine/logout", post(fnine::logout))
        .route("/categories", post(planner::category))
        .route("/{resource}", post(planner::save))
        .route("/{resource}/{id}", axum::routing::delete(planner::remove))
        .route("/tasks/{id}/change", post(planner::change))
        .route("/devices", get(host::devices).post(host::configure))
        .route("/devices/{id}/wake", post(host::wake))
        .route("/containers", get(host::containers))
        .route("/containers/{id}/{action}", post(host::control))
        .route("/operations", get(host::logs));
    Router::new()
        .route("/", get(index))
        .nest("/api/v1", api)
        .nest_service("/static", tower_http::services::ServeDir::new("static"))
        .layer(DefaultBodyLimit::max(128 * 1024))
        .layer(middleware::from_fn_with_state(a.clone(), guard))
        .route("/healthz", get(health))
        .with_state(a)
}
impl Error {
    pub fn message(&self) -> &str {
        &self.1
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::{body::Body, http::Request};
    use tower::ServiceExt;
    #[tokio::test]
    async fn health_requires_an_available_database() {
        let dir = tempfile::tempdir().unwrap();
        let app = App::open(dir.path().into(), None).await.unwrap();
        assert_eq!(health(State(app.clone())).await.0, StatusCode::OK);
        app.pool.close().await;
        assert_eq!(health(State(app)).await.0, StatusCode::SERVICE_UNAVAILABLE);
    }

    #[tokio::test]
    async fn protects_identity_and_writes() {
        let dir = tempfile::tempdir().unwrap();
        let app = App::open(
            dir.path().into(),
            Some(crate::Auth {
                origin: "https://pi.test:8443".into(),
                proxy: "172.29.51.1".parse().unwrap(),
                owner: "user@example.com".into(),
                ssh: "".into(),
            }),
        )
        .await
        .unwrap();
        let token = app.token.clone();
        let router = router(app);
        let request = |peer: &str, user: &str, csrf: &str, origin: &str| {
            let req = Request::post("/api/v1/categories")
                .header("host", "pi.test:8443")
                .header("tailscale-user-login", user)
                .header("origin", origin)
                .header("x-csrf-token", csrf)
                .header("content-type", "application/json")
                .extension(ConnectInfo(peer.parse::<SocketAddr>().unwrap()))
                .body(Body::from(
                    r##"{"name":"test","position":0,"color":"#ffffff"}"##,
                ))
                .unwrap();
            router.clone().oneshot(req)
        };
        let (ip, owner, origin) = (
            "172.29.51.1:4100",
            "user@example.com",
            "https://pi.test:8443",
        );
        for response in [
            request(ip, owner, "", origin),
            request(ip, "other", &token, origin),
            request("172.29.51.3:3000", owner, &token, origin),
            request(ip, owner, &token, "https://untrusted.test"),
        ] {
            assert_eq!(response.await.unwrap().status(), 403);
        }
        assert_eq!(
            request(ip, owner, &token, origin).await.unwrap().status(),
            200
        );
    }
}
