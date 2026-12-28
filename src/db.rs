use anyhow::Result;
use sqlx::{
    SqlitePool,
    sqlite::{SqliteConnectOptions, SqliteJournalMode, SqlitePoolOptions},
};
use std::{
    path::{Path, PathBuf},
    time::Duration,
};
pub async fn open(dir: &Path) -> Result<SqlitePool> {
    tokio::fs::create_dir_all(dir).await?;
    let options = SqliteConnectOptions::new()
        .filename(dir.join("jarvis.db"))
        .create_if_missing(true)
        .foreign_keys(true)
        .busy_timeout(Duration::from_secs(10))
        .journal_mode(SqliteJournalMode::Wal);
    let pool = SqlitePoolOptions::new()
        .max_connections(4)
        .connect_with(options)
        .await?;
    sqlx::migrate!().run(&pool).await?;
    Ok(pool)
}
async fn snapshot(pool: &SqlitePool, dir: &Path) -> Result<()> {
    let dir = dir.join("backups");
    tokio::fs::create_dir_all(&dir).await?;
    let path = dir.join(chrono::Utc::now().format("%Y-%m-%d.db").to_string());
    if path.exists() {
        return Ok(());
    }
    let tmp = path.with_extension("tmp");
    if tmp.exists() {
        tokio::fs::remove_file(&tmp).await?;
    }
    sqlx::query("VACUUM INTO ?")
        .bind(tmp.to_string_lossy().as_ref())
        .execute(pool)
        .await?;
    tokio::fs::rename(tmp, path).await?;
    let mut entries = tokio::fs::read_dir(dir).await?;
    let mut files = vec![];
    while let Some(e) = entries.next_entry().await? {
        if chrono::NaiveDate::parse_from_str(&e.file_name().to_string_lossy(), "%Y-%m-%d.db")
            .is_ok()
        {
            files.push(e.path());
        }
    }
    files.sort();
    for f in files.into_iter().rev().skip(7) {
        tokio::fs::remove_file(f).await?;
    }
    Ok(())
}
pub fn backups(pool: SqlitePool, dir: PathBuf) {
    tokio::spawn(async move {
        loop {
            if let Err(e) = snapshot(&pool, &dir).await {
                tracing::error!(%e,"backup failed");
            }
            tokio::time::sleep(Duration::from_secs(3600)).await;
        }
    });
}
