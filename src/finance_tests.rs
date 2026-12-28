use crate::{App, finance::*};
use axum::{
    Json,
    extract::{Path, State},
};
use serde_json::{Value, json};
async fn post(app: &App, resource: &str, payload: Value) -> crate::web::Api<i64> {
    let Json(r) = write(
        State(app.clone()),
        Path(resource.to_string()),
        Json(serde_json::from_value(payload).unwrap()),
    )
    .await?;
    Ok(r["id"].as_i64().unwrap())
}
async fn snapshot(app: &App) -> Value {
    read(State(app.clone()), Path("overview".into()))
        .await
        .unwrap()
        .0
}
async fn setup() -> (tempfile::TempDir, App) {
    let dir = tempfile::tempdir().unwrap();
    let app = App::open(dir.path().to_path_buf(), None).await.unwrap();
    for title in ["现金", "储蓄"] {
        post(
            &app,
            "accounts",
            json!({"title":title,"kind":"cash","opening":50000,"color":"#5364af"}),
        )
        .await
        .unwrap();
    }
    (dir, app)
}
#[tokio::test]
async fn transfer_has_two_balanced_postings() {
    let (_dir, app) = setup().await;
    let mut input = json!({"kind":"transfer","day":"2024-03-10","title":"转账","amount":2000,"account":1,"destination":2,"tags":["travel"]});
    let id = post(&app, "transactions", input.clone()).await.unwrap();
    let state = snapshot(&app).await;
    assert_eq!(state["accounts"][0]["balance"], 48000);
    assert_eq!(state["accounts"][1]["balance"], 52000);
    assert_eq!(state["stats"][0]["net"], 0);
    input["id"] = json!(id);
    input["destination"] = json!(1);
    assert!(post(&app, "transactions", input).await.is_err());
    post(&app, "transactions", json!({"action":"undo","id":id}))
        .await
        .unwrap();
    let state = snapshot(&app).await;
    assert_eq!(state["accounts"][1]["balance"], 50000);
    assert_eq!(state["tags"], json!([]));
}
#[tokio::test]
async fn subscription_guard_and_undo() {
    let (_dir, app) = setup().await;
    post(&app,"subscriptions",json!({"title":"monthly","amount":1200,"cycle":1,"next_day":"2024-01-31","remaining":2,"state":"active","account":1})).await.unwrap();
    let payload = json!({"subscription":1,"scheduled":"2024-01-31","title":"payment","kind":"expense","amount":1000,"account":2,"day":"2024-01-31"});
    let id = post(&app, "transactions", payload.clone()).await.unwrap();
    assert!(post(&app, "transactions", payload).await.is_err());
    let state = snapshot(&app).await;
    assert_eq!(state["subscriptions"][0]["next_day"], "2024-02-29");
    assert_eq!(state["stats"][0]["expense"], 1000);
    post(&app, "transactions", json!({"action":"undo","id":id}))
        .await
        .unwrap();
    let state = snapshot(&app).await;
    assert_eq!(state["subscriptions"][0]["next_day"], "2024-01-31");
    assert_eq!(state["subscriptions"][0]["remaining"], 2);
    assert_eq!(state["accounts"][1]["balance"], 50000);
}
#[tokio::test]
async fn loan_partial_and_early_settlement() {
    let (_dir, app) = setup().await;
    post(&app,"loans",json!({"title":"loan","principal":120000,"mode":"variable","rate":350,"periods":12,"start":"2024-01-01","first_day":"2024-02-01","account":1,"direction":"borrowed"})).await.unwrap();
    let pay = json!({"kind":"repay","title":"partial","amount":5100,"interest":100,"day":"2024-02-01","account":1,"loan":1,"seq":1});
    post(&app, "transactions", pay.clone()).await.unwrap();
    assert!(post(&app, "transactions", pay).await.is_err());
    let state = snapshot(&app).await;
    assert_eq!(state["installments"][0]["balance"], 115000);
    assert_eq!(state["stats"][1]["expense"], 100);
    let id=post(&app,"transactions",json!({"kind":"repay","title":"early","amount":115000,"day":"2024-02-02","account":1,"loan":1,"seq":2})).await.unwrap();
    let state = snapshot(&app).await;
    assert_eq!(state["accounts"][0]["balance"], 49900);
    assert_eq!(state["pending"], json!([]));
    post(&app, "transactions", json!({"action":"undo","id":id}))
        .await
        .unwrap();
    assert_eq!(snapshot(&app).await["pending"][0]["kind"], "loan");
}
#[tokio::test]
async fn budgets_isolate_months() {
    let (_dir, app) = setup().await;
    sqlx::query("INSERT INTO categories(name,color,position) VALUES('home','#333333',1)")
        .execute(&app.pool)
        .await
        .unwrap();
    for (month, n) in [("2026-01", 12000), ("2026-02", 8000), ("2026-02", 10000)] {
        post(
            &app,
            "budgets",
            json!({"total":n,"month":month,"limits":[[1,n]],"savings":n}),
        )
        .await
        .unwrap();
    }
    let state = snapshot(&app).await;
    assert_eq!(state["budgets"][1]["total"], 12000);
    assert_eq!(state["budgets"][0]["savings"], 10000);
    assert_eq!(state["limits"].as_array().unwrap().len(), 2);
}

#[tokio::test]
async fn imported_schedule_survives_confirmation_and_undo() {
    let (_dir, app) = setup().await;
    post(&app,"loans",json!({"title":"imported","principal":30000,"mode":"variable","rate":0,"periods":3,"start":"2024-01-01","first_day":"2024-01-31","account":1,"direction":"lent"})).await.unwrap();
    // A one-cent difference between the source's rounding and Jarvis's calculation.
    sqlx::query("UPDATE loan_installments SET principal=principal+CASE seq WHEN 2 THEN 1 ELSE -1 END,balance=CASE seq WHEN 2 THEN 9999 ELSE 0 END WHERE seq>1").execute(&app.pool).await.unwrap();
    sqlx::query("INSERT INTO original_installments SELECT *,0,10000 FROM loan_installments")
        .execute(&app.pool)
        .await
        .unwrap();
    let mut pay = json!({"kind":"collect","title":"repayment","amount":10000,"interest":0,"day":"2024-01-31","account":1,"loan":1,"seq":1});
    let id = post(&app, "transactions", pay.clone()).await.unwrap();
    let state = snapshot(&app).await;
    assert_eq!(state["installments"][1]["principal"], 10001);
    pay["id"] = json!(id);
    pay["amount"] = json!(11000);
    pay["interest"] = json!(100);
    post(&app, "transactions", pay).await.unwrap();
    let state = snapshot(&app).await;
    assert_eq!(state["installments"][0]["balance"], 19100);
    assert_eq!(state["installments"][1]["principal"], 10000);
    assert_eq!(state["stats"][1]["income"], 100);
    post(&app, "transactions", json!({"id":id,"action":"undo"}))
        .await
        .unwrap();
    assert_eq!(snapshot(&app).await["installments"][1]["principal"], 10001);
}

#[tokio::test]
async fn skip_renewal_once_then_remove_subscription_without_losing_expenses() {
    let (_dir, app) = setup().await;
    post(&app,"subscriptions",json!({"title":"monthly","amount":750,"cycle":1,"next_day":"2024-01-31","remaining":2,"state":"active","account":1,"tags":["service"]})).await.unwrap();
    let skip = json!({"id":1,"action":"skip","scheduled":"2024-01-31"});
    post(&app, "subscriptions", skip.clone()).await.unwrap();
    assert!(post(&app, "subscriptions", skip).await.is_err());
    let state = snapshot(&app).await;
    assert_eq!(state["subscriptions"][0]["remaining"], 1);
    assert_eq!(state["pending"][0]["day"], "2024-02-29");
    assert_eq!(state["transactions"], json!([]));
    post(&app,"transactions",json!({"title":"charge","amount":750,"subscription":1,"scheduled":"2024-02-29","account":1,"kind":"expense","day":"2024-02-29"})).await.unwrap();
    let state = snapshot(&app).await;
    assert_eq!(state["subscriptions"][0]["next_day"], "2024-03-31");
    assert_eq!(state["pending"], json!([]));
    post(&app, "subscriptions", json!({"id":1,"action":"delete"}))
        .await
        .unwrap();
    let state = snapshot(&app).await;
    assert_eq!(state["tags"], json!([]));
    assert_eq!(state["subscriptions"], json!([]));
    assert_eq!(state["accounts"][0]["balance"], 49250);
    assert_eq!(state["transactions"][0]["subscription"], Value::Null);
}

#[tokio::test]
async fn loan_deletion_requires_confirmation_of_all_related_entries() {
    let (_dir, app) = setup().await;
    post(&app,"loans",json!({"title":"loan","direction":"borrowed","mode":"none","principal":30000,"periods":3,"account":1,"start":"2024-01-01","first_day":"2024-02-01","tags":["loan"]})).await.unwrap();
    post(&app,"transactions",json!({"kind":"repay","amount":10001,"interest":1,"seq":1,"loan":1,"account":1,"day":"2024-02-01","title":"payment","tags":["loan"]})).await.unwrap();
    assert!(
        post(
            &app,
            "loans",
            json!({"action":"delete","id":1,"confirm_entries":1})
        )
        .await
        .is_err()
    );
    assert_eq!(
        snapshot(&app).await["transactions"]
            .as_array()
            .unwrap()
            .len(),
        2
    );
    post(
        &app,
        "loans",
        json!({"action":"delete","id":1,"confirm_entries":2}),
    )
    .await
    .unwrap();
    let state = snapshot(&app).await;
    for key in ["loans", "installments", "transactions", "pending", "tags"] {
        assert_eq!(state[key], json!([]));
    }
    assert_eq!(state["accounts"][0]["balance"], 50000);
}
