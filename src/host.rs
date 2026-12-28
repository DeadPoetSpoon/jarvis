use crate::{
    App,
    web::{Api, Error, check},
};
use axum::{
    Json,
    extract::{Path, State},
};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sqlx::FromRow;
use std::{
    collections::HashMap,
    time::{Duration, Instant},
};
use tokio::{process::Command, time::timeout};
#[derive(Default)]
pub struct Demo {
    running: Option<bool>,
    woken: bool,
    updated: bool,
    wakes: HashMap<String, Instant>,
}

impl Demo {
    fn call(&mut self, op: &str, arg: &str) -> Value {
        let state = if self.running.unwrap_or(true) {
            "running"
        } else {
            "exited"
        };
        match op {
            "devices" => {
                json!([{"id":"pi","name":"raspberrypi","ip":"100.64.0.1","online":true,"os":"linux","link":"本机"},{"id":"desktop","name":"工作台式机","ip":"100.64.0.2","online":self.woken,"os":"windows","link":"直连","last":"2026-01-01T00:00:00Z"},{"id":"phone","name":"手机","ip":"100.64.0.3","online":true,"os":"android","link":"中继"}])
            }
            "containers" => {
                json!([{"name":"demo","image":"example/library:latest","state":state,"health":"healthy","ports":"3000:3000","cpu":"0.3%","memory":"32 MiB","managed":"compose","project":"library","started":"2026-01-01T08:00:00Z"},{"name":"jarvis","image":"jarvis:dev","state":"running","self":true,"ports":"3100:3100","memory":"15 MiB","cpu":"0.1%"}])
            }
            "detail" => json!({"network":"bridge","mounts":"/app/data","service":"模拟服务"}),
            "wake" => {
                self.woken = true;
                json!({"message":"模拟唤醒指令已发送"})
            }
            "logs" => json!({"text":"[demo] 服务已就绪"}),
            "check" => {
                json!({"available":!self.updated,"message":if self.updated{"已是最新版本"}else{"检测到新镜像"}})
            }
            _ => {
                self.running = Some(op != "stop");
                if op == "update" {
                    self.updated = true
                }
                json!({"message":format!("模拟操作完成 · {arg}")})
            }
        }
    }
}
fn safe(s: &str) -> bool {
    !s.is_empty()
        && s.len() <= 128
        && s.as_bytes()[0].is_ascii_alphanumeric()
        && s.bytes()
            .all(|b| b.is_ascii_alphanumeric() || b"._-".contains(&b))
}
impl App {
    async fn call(&self, op: &str, arg: &str) -> Api<Value> {
        let Some(auth) = &self.auth else {
            return Ok(self.demo.lock().await.call(op, arg));
        };
        let mut cmd = Command::new("ssh");
        cmd.kill_on_drop(true).args([
            "-F",
            "/dev/null",
            "-i",
            "/run/jarvis/key",
            "-oBatchMode=yes",
            "-oIdentitiesOnly=yes",
            "-oStrictHostKeyChecking=yes",
            "-oUserKnownHostsFile=/run/jarvis/known_hosts",
            "-oConnectTimeout=5",
            "-oServerAliveInterval=10",
            "-oServerAliveCountMax=3",
            "--",
            &auth.ssh,
            op,
        ]);
        if !arg.is_empty() {
            cmd.arg(arg);
        }
        let wait = match op {
            "update" => 1100,
            "check" => 240,
            "start" | "stop" | "restart" => 240,
            _ => 30,
        };
        let out = timeout(Duration::from_secs(wait), cmd.output())
            .await
            .map_err(|_| Error::host("宿主机操作超时，请核对实际状态"))?
            .map_err(|_| Error::host("启动 SSH 失败"))?;
        let v: Value = serde_json::from_slice(&out.stdout).map_err(|_| {
            tracing::warn!(op,code=?out.status.code(),"host unavailable");
            Error::host("树莓派连接失败，请检查 SSH 和受限脚本")
        })?;
        if let Some(s) = v["error"].as_str() {
            return Err(Error::host(s));
        }
        if !out.status.success() {
            return Err(Error::host("宿主机操作失败"));
        }
        Ok(v)
    }
    async fn operate(&self, op: &str, arg: &str, target: &str) -> Api<Json<Value>> {
        let result = self.call(op, arg).await;
        let msg = match &result {
            Ok(v) => v["message"].as_str().unwrap_or("成功"),
            Err(e) => e.message(),
        };
        sqlx::query("INSERT INTO operation_logs(action,target,result) VALUES(?,?,?)")
            .bind(op)
            .bind(target)
            .bind(msg)
            .execute(&self.pool)
            .await?;
        result.map(Json)
    }
}
#[derive(Deserialize, Serialize, FromRow)]
pub struct Device {
    id: String,
    alias: String,
    mac: String,
}
pub async fn devices(State(a): State<App>) -> Api<Json<Value>> {
    let mut list = a.call("devices", "").await?;
    let settings = sqlx::query_as::<_, Device>("SELECT * FROM devices")
        .fetch_all(&a.pool)
        .await?;
    for d in list
        .as_array_mut()
        .ok_or_else(|| Error::host("设备数据格式错误"))?
    {
        if let Some(s) = settings.iter().find(|s| s.id == d["id"]) {
            d["alias"] = json!(s.alias);
            d["mac"] = json!(s.mac)
        } else if a.auth.is_none() && d["id"] == "desktop" {
            d["mac"] = json!("02:00:00:00:00:01")
        }
    }
    Ok(Json(list))
}
pub async fn configure(State(a): State<App>, Json(d): Json<Device>) -> Api<Json<Value>> {
    check(safe(&d.id) && d.alias.len() < 160, "设备名称或标识无效")?;
    let mac = d.mac.replace('-', ":").to_ascii_uppercase();
    check(
        mac.is_empty()
            || (mac.len() == 17
                && mac
                    .split(':')
                    .all(|b| b.len() == 2 && b.bytes().all(|v| v.is_ascii_hexdigit()))),
        "MAC 地址格式错误",
    )?;
    sqlx::query("INSERT OR REPLACE INTO devices VALUES(?,?,?)")
        .bind(d.id)
        .bind(d.alias.trim())
        .bind(mac)
        .execute(&a.pool)
        .await?;
    Ok(Json(json!({"ok":true})))
}
pub async fn wake(State(a): State<App>, Path(id): Path<String>) -> Api<Json<Value>> {
    check(safe(&id), "无效设备")?;
    let mac: Option<String> = sqlx::query_scalar("SELECT mac FROM devices WHERE id=?")
        .bind(&id)
        .fetch_optional(&a.pool)
        .await?;
    let mac = mac
        .or_else(|| (a.auth.is_none() && id == "desktop").then(|| "02:00:00:00:00:01".into()))
        .unwrap_or_default();
    check(!mac.is_empty(), "请先设置 MAC 地址")?;
    let mut state = a.demo.lock().await;
    check(
        state
            .wakes
            .get(&id)
            .is_none_or(|t| t.elapsed().as_secs() >= 10),
        "请稍候再试",
    )?;
    state.wakes.insert(id.clone(), Instant::now());
    drop(state);
    a.operate("wake", &mac, &id).await
}
pub async fn containers(State(a): State<App>) -> Api<Json<Value>> {
    let mut list = a.call("containers", "").await?;
    let rows = list
        .as_array()
        .ok_or_else(|| Error::host("容器数据格式错误"))?;
    let mut tx = a.pool.begin().await?;
    sqlx::query("DELETE FROM managed_containers")
        .execute(&mut *tx)
        .await?;
    for row in rows {
        if let (Some(name), Some(kind)) = (row["name"].as_str(), row["managed"].as_str()) {
            sqlx::query("INSERT INTO managed_containers VALUES(?,?)")
                .bind(name)
                .bind(kind)
                .execute(&mut *tx)
                .await?;
        }
    }
    let aliases = sqlx::query_as::<_, (String, String)>("SELECT name,alias FROM container_aliases")
        .fetch_all(&mut *tx)
        .await?;
    tx.commit().await?;
    for r in list.as_array_mut().unwrap() {
        if let Some((_, name)) = aliases.iter().find(|(name, _)| *name == r["name"]) {
            r["alias"] = json!(name)
        }
    }
    Ok(Json(list))
}
pub async fn control(
    State(a): State<App>,
    Path((id, op)): Path<(String, String)>,
    Json(v): Json<Value>,
) -> Api<Json<Value>> {
    if safe(&id) && op == "alias" {
        let name = v["alias"].as_str().unwrap_or("").trim();
        check(name.len() <= 160, "别名过长")?;
        sqlx::query("INSERT OR REPLACE INTO container_aliases VALUES(?,?)")
            .bind(id)
            .bind(name)
            .execute(&a.pool)
            .await?;
        return Ok(Json(json!({"ok":true})));
    }
    if safe(&id) && op == "detail" {
        return a.call("detail", &id).await.map(Json);
    }
    check(
        safe(&id)
            && matches!(
                op.as_str(),
                "start" | "stop" | "restart" | "logs" | "check" | "update"
            ),
        "无效操作",
    )?;
    check(id != "jarvis" || op == "logs", "请在宿主机管理 Jarvis")?;
    a.operate(&op, &id, &id).await
}
#[derive(Serialize, FromRow)]
pub struct Log {
    created: String,
    action: String,
    target: String,
    result: String,
}
pub async fn logs(State(a): State<App>) -> Api<Json<Vec<Log>>> {
    Ok(Json(
        sqlx::query_as(
            "SELECT created,action,target,result FROM operation_logs ORDER BY id DESC LIMIT 50",
        )
        .fetch_all(&a.pool)
        .await?,
    ))
}
