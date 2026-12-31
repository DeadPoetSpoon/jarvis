mod db;
mod finance;
mod fnine;
mod host;
mod memos;
mod planner;
mod web;
use anyhow::{Result, ensure};
use chrono::{NaiveDate, Utc};
use sqlx::SqlitePool;
use std::{
    env,
    net::{IpAddr, SocketAddr},
    path::PathBuf,
    sync::Arc,
};
use tokio::sync::Mutex;

#[derive(Clone)]
struct App {
    pool: SqlitePool,
    tz: chrono_tz::Tz,
    auth: Option<Arc<Auth>>,
    token: String,
    writer: Arc<Mutex<()>>,
    demo: Arc<Mutex<host::Demo>>,
    fnine: Option<Arc<fnine::Fnine>>,
}

struct Auth {
    owner: String,
    proxy: IpAddr,
    origin: String,
    ssh: String,
}

impl App {
    fn today(&self) -> NaiveDate {
        Utc::now().with_timezone(&self.tz).date_naive()
    }
    async fn open(dir: PathBuf, auth: Option<Auth>) -> Result<Self> {
        let pool = db::open(&dir).await?;
        Ok(Self {
            pool,
            tz: env::var("JARVIS_TZ")
                .unwrap_or_else(|_| "Asia/Shanghai".into())
                .parse()?,
            auth: auth.map(Arc::new),
            token: uuid::Uuid::new_v4().to_string(),
            writer: Default::default(),
            demo: Default::default(),
            fnine: None,
        })
    }
}

fn healthcheck() -> Result<()> {
    use std::io::{BufRead, BufReader, Write};
    use std::net::TcpStream;
    use std::time::Duration;
    let port = env::var("JARVIS_PORT")
        .unwrap_or_else(|_| "3100".into())
        .parse::<u16>()?;
    let addr = SocketAddr::from(([127, 0, 0, 1], port));
    let mut socket = TcpStream::connect_timeout(&addr, Duration::from_secs(1))?;
    socket.set_read_timeout(Some(Duration::from_secs(3)))?;
    write!(
        socket,
        "GET /healthz HTTP/1.1\r\nHost: {addr}\r\nConnection: close\r\n\r\n"
    )?;
    let mut line = String::new();
    BufReader::new(socket).read_line(&mut line)?;
    ensure!(line.starts_with("HTTP/1.1 200 "), "Jarvis unavailable");
    Ok(())
}

#[tokio::main]
async fn main() -> Result<()> {
    if env::args().nth(1).as_deref() == Some("healthcheck") {
        return healthcheck();
    }
    tracing_subscriber::fmt()
        .with_env_filter(
            tracing_subscriber::EnvFilter::try_from_default_env()
                .unwrap_or_else(|_| "jarvis=info".into()),
        )
        .init();
    if env::args().nth(1).as_deref() == Some("migrate") {
        let dir = PathBuf::from(env::var("JARVIS_DATA").unwrap_or_else(|_| "data".into()));
        db::open(&dir).await?.close().await;
        return Ok(());
    }
    let production = match env::var("JARVIS_MODE").as_deref().unwrap_or("local") {
        "serve" => true,
        "local" => false,
        _ => anyhow::bail!("invalid JARVIS_MODE"),
    };
    let auth = if production {
        let owner = env::var("JARVIS_OWNER")?;
        let origin = env::var("JARVIS_ORIGIN")?;
        let proxy = env::var("JARVIS_PROXY_IP")?.parse()?;
        ensure!(
            !owner.trim().is_empty()
                && origin.starts_with("https://")
                && !origin[8..].contains('/')
                && origin.len() > 8,
            "Invalid Serve identity or origin"
        );
        Some(Auth {
            owner,
            proxy,
            origin,
            ssh: env::var("JARVIS_SSH").unwrap_or_else(|_| "jarvis@host.docker.internal".into()),
        })
    } else {
        None
    };
    let port = env::var("JARVIS_PORT")
        .unwrap_or_else(|_| "3100".into())
        .parse::<u16>()?;
    let addr = SocketAddr::from((
        if production {
            [0, 0, 0, 0]
        } else {
            [127, 0, 0, 1]
        },
        port,
    ));
    let dir = PathBuf::from(env::var("JARVIS_DATA").unwrap_or_else(|_| "data".into()));
    let mut app = App::open(dir.clone(), auth).await?;
    let origin = env::var("JARVIS_FNINE_ORIGIN").unwrap_or_else(|_| {
        if production {
            String::new()
        } else {
            "http://127.0.0.1:3000".into()
        }
    });
    if !origin.is_empty() {
        app.fnine = Some(Arc::new(fnine::Fnine::new(&origin, production)?));
    }
    db::backups(app.pool.clone(), dir);
    let listener = tokio::net::TcpListener::bind(addr).await?;
    tracing::info!(%addr,production,"Jarvis ready");
    axum::serve(
        listener,
        web::router(app).into_make_service_with_connect_info::<SocketAddr>(),
    )
    .await?;
    Ok(())
}

#[cfg(test)]
mod finance_tests;
#[cfg(test)]
mod memo_tests;
