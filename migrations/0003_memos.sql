CREATE TABLE memos (
    id TEXT PRIMARY KEY NOT NULL,
    kind TEXT NOT NULL CHECK(kind IN ('short', 'article')),
    title TEXT NOT NULL,
    body TEXT NOT NULL,
    word_count INTEGER NOT NULL CHECK(word_count >= 0),
    archived BOOLEAN NOT NULL DEFAULT 0,
    revision INTEGER NOT NULL DEFAULT 1,
    created TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX memos_by_date ON memos(archived, kind, updated DESC);
