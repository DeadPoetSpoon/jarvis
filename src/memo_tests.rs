use crate::{App, web};
use axum::{
    body::{Body, to_bytes},
    extract::ConnectInfo,
    http::{Method, Request},
};
use serde_json::{Value, json};
use std::net::SocketAddr;
use tower::ServiceExt;

async fn request(app: &App, method: Method, path: &str, payload: &Value, status: u16) -> Value {
    let req = Request::builder()
        .method(method)
        .uri(format!("/api/v1/{path}"))
        .extension(ConnectInfo("127.0.0.1:3900".parse::<SocketAddr>().unwrap()))
        .header("host", "127.0.0.1:3100")
        .header("origin", "http://127.0.0.1:3100")
        .header("content-type", "application/json")
        .header("x-csrf-token", &app.token)
        .body(Body::from(payload.to_string()))
        .unwrap();
    let res = web::router(app.clone()).oneshot(req).await.unwrap();
    assert_eq!(res.status(), status, "{path}");
    let bytes = to_bytes(res.into_body(), usize::MAX).await.unwrap();
    serde_json::from_slice(&bytes).unwrap_or(Value::Null)
}

#[tokio::test]
async fn memo_lifecycle_and_conflicts() {
    let dir = tempfile::tempdir().unwrap();
    let app = App::open(dir.path().into(), None).await.unwrap();
    let id = uuid::Uuid::new_v4().to_string();
    let path = format!("memos/{id}");
    let mut edit = json!({"id":id,"kind":"short","body":"想法\n第二行","title":"","revision":0,"word_count":0,"archived":false});
    for _ in 0..2 {
        let result = request(&app, Method::POST, "memos", &edit, 200).await;
        assert_eq!(result["revision"], 1);
    }
    let first = request(&app, Method::GET, &path, &Value::Null, 200).await;
    edit["kind"] = json!("article");
    edit["revision"] = json!(1);
    request(&app, Method::POST, "memos", &edit, 200).await;
    let second = request(&app, Method::GET, &path, &Value::Null, 200).await;
    assert_eq!(first["created"], second["created"]);
    assert_eq!(first["body"], second["body"]);
    assert_eq!(second["revision"], 2);
    request(&app, Method::POST, "memos", &first, 409).await;
    edit["title"] = json!("Notes");
    edit["body"] = json!("文字".repeat(30000) + "注意%_");
    request(&app, Method::POST, "memos", &edit, 409).await;
    edit["revision"] = json!(2);
    request(&app, Method::POST, "memos", &edit, 200).await;
    for key in ["q=notes", "q=%25_", "kind=article"] {
        let list = request(
            &app,
            Method::GET,
            &format!("memos?{key}"),
            &Value::Null,
            200,
        )
        .await;
        assert_eq!(list["items"].as_array().unwrap().len(), 1);
        assert_eq!(
            list["items"][0]["body"].as_str().unwrap().chars().count(),
            160
        );
    }
    edit["revision"] = json!(3);
    edit["archived"] = json!(true);
    request(&app, Method::POST, "memos", &edit, 200).await;
    assert_eq!(
        request(&app, Method::GET, "memos", &Value::Null, 200).await["items"],
        json!([])
    );
    let archived = request(&app, Method::GET, "memos?archived=true", &Value::Null, 200).await;
    assert_eq!(archived["items"][0]["revision"], 4);
    request(
        &app,
        Method::DELETE,
        &format!("{path}?revision=3"),
        &Value::Null,
        409,
    )
    .await;
    request(
        &app,
        Method::DELETE,
        &format!("{path}?revision=4"),
        &Value::Null,
        200,
    )
    .await;
    request(&app, Method::GET, &path, &Value::Null, 404).await;
    request(&app, Method::POST, "memos", &edit, 409).await;
}

#[tokio::test]
async fn memo_validation_and_payload_limits() {
    let dir = tempfile::tempdir().unwrap();
    let app = App::open(dir.path().into(), None).await.unwrap();
    let mut edit = json!({"id":uuid::Uuid::new_v4().to_string(),"kind":"short","body":"  ","title":"","revision":0,"word_count":0,"archived":false});
    request(&app, Method::POST, "memos", &edit, 400).await;
    edit["body"] = json!("x".repeat(135000));
    request(&app, Method::POST, "memos", &edit, 400).await;
    request(&app, Method::POST, "tasks", &edit, 413).await;
    edit["kind"] = json!("article");
    edit["body"] = json!("x".repeat(2 * 1024 * 1024));
    request(&app, Method::POST, "memos", &edit, 413).await;
}
