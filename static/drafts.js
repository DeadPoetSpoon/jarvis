"use strict";

// Each open editor owns its own draft key, including two tabs on the same memo.
const drafts = (() => {
  let database;
  const active = new Map();
  function open() {
    if (!database)
      database = new Promise((resolve, reject) => {
        const req = indexedDB.open("jarvis-memos", 1);
        req.onupgradeneeded = () =>
          req.result.createObjectStore("drafts", { keyPath: "key" });
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
    return database;
  }
  async function store(method, value) {
    const db = await open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(
        "drafts",
        method === "getAll" ? "readonly" : "readwrite",
      );
      const table = tx.objectStore("drafts");
      const req = method === "getAll" ? table.getAll() : table[method](value);
      tx.oncomplete = () => resolve(req.result);
      tx.onabort = () => reject(tx.error);
    });
  }

  function blank(kind) {
    return {
      id: crypto.randomUUID(),
      revision: 0,
      kind,
      title: "",
      body: "",
      word_count: 0,
      archived: false,
    };
  }
  function session(memo, notify, commit) {
    const recoveryKey = memo.recoveryKey;
    delete memo.recoveryKey;
    // Timestamps belong to read responses only. Do not add them to later saves.
    delete memo.created;
    delete memo.updated;
    const key = crypto.randomUUID();
    const controller = new AbortController();
    let generation = 0,
      dirty = false,
      local = false,
      closed = false,
      conflict = false,
      timer,
      running,
      composing = false,
      retrying = false,
      requested = false;
    const auto = memo.kind === "article";
    function status(text, saving = false) {
      if (!closed) notify(text, conflict, saving);
    }
    function defer(ms) {
      clearTimeout(timer);
      timer = setTimeout(save, ms);
    }
    function persist() {
      const n = generation;
      local = false;
      store("put", { key, memo: { ...memo }, time: Date.now() })
        .then(() => {
          if (recoveryKey && n === 1)
            store("delete", recoveryKey)
              .then(refresh)
              .catch(() => status("请检查本机暂存"));
          if (n === generation && dirty) {
            local = true;
            if (retrying) status("已暂存至本机，等待重试");
          }
        })
        .catch(() => status("本机暂存失败，请勿关闭"));
    }
    function change(title, body) {
      memo.title = title;
      memo.body = body;
      dirty = true;
      generation++;
      retrying = false;
      if (!auto) clearTimeout(timer);
      persist();
      status(conflict ? "有版本冲突，请另存为新稿" : "尚未保存");
      if (auto && !composing && !conflict) defer(1000);
    }
    async function send() {
      const n = generation;
      const snapshot = { ...memo };
      retrying = false;
      status("保存中…", true);
      try {
        if (auto) snapshot.word_count = await writing.count(snapshot.body);
        const result = await api("memos", snapshot);
        if (
          result.id !== snapshot.id ||
          result.revision !== snapshot.revision + 1
        )
          throw Error("未收到保存确认");
        memo.revision = result.revision;
        if (n === generation) {
          dirty = false;
          await store("delete", key).catch(() => status("请检查本机暂存"));
          if (!dirty) {
            status(auto ? "已自动保存" : "已保存");
            commit?.(memo);
          }
        } else {
          // Keep edits made during the request, based on the acknowledged version.
          persist();
          status("尚未保存");
          if (auto && !composing && !closed) defer(1000);
        }
      } catch (e) {
        if (e.status === 409) {
          conflict = true;
          status("原稿已更改或删除，请另存为新稿");
        } else if (e.status === 403) {
          status("登录已失效，请刷新后恢复草稿");
        } else if (e.status && e.status < 500) {
          status(e.status === 413 ? "内容过长，请拆分后保存" : e.message);
        } else {
          retrying = true;
          status(local ? "已暂存至本机，等待重试" : "未能保存，请勿关闭");
          if (!closed) defer(5000);
        }
      }
    }
    function save() {
      clearTimeout(timer);
      if (!dirty || composing || conflict) return;
      if (running) {
        requested = true;
        return running;
      }
      if (!memo.title.trim() && !memo.body.trim()) {
        status("内容为空，未提交");
        return;
      }
      running = send().finally(() => {
        running = null;
        if (requested) {
          requested = false;
          save();
        }
        if (closed && !running) {
          active.delete(key);
          refresh();
        }
      });
      return running;
    }
    const editor = {
      signal: controller.signal,
      memo,
      change,
      save,
      get dirty() {
        return dirty;
      },
      get unsafe() {
        return dirty && !local;
      },
      composition(value) {
        composing = value;
        if (!value && dirty && auto && !conflict) defer(1000);
      },
      fork() {
        if (!conflict) return;
        conflict = false;
        memo.id = crypto.randomUUID();
        memo.revision = 0;
        generation++;
        persist();
        return save();
      },
      close() {
        closed = true;
        controller.abort();
        clearTimeout(timer);
        if (auto && dirty) save();
        if (!running) {
          active.delete(key);
          refresh();
        }
      },
      retry() {
        if (auto || retrying) save();
      },
    };
    active.set(key, editor);
    return editor;
  }

  let refreshId = 0;
  async function refresh() {
    const ticket = ++refreshId;
    const records = await store("getAll").catch(() => []);
    if (ticket !== refreshId) return;
    const pending = records
      .filter((r) => !active.has(r.key))
      .sort((a, b) => b.time - a.time);
    const banner = $("#draftBanner");
    banner.hidden = !pending.length;
    banner.innerHTML = pending.length
      ? btn(
          "memoRecover",
          "有 " + pending.length + " 份本机草稿待恢复",
          "",
          "link",
        )
      : "";
    return pending;
  }
  addEventListener("online", () => active.forEach((d) => d.retry()));
  addEventListener("beforeunload", (e) => {
    if ([...active.values()].some((d) => d.unsafe)) {
      e.preventDefault();
      e.returnValue = true;
    }
  });
  addEventListener("DOMContentLoaded", () => refresh());
  return {
    session,
    blank,
    refresh,
    discard: (key) => store("delete", key).then(refresh),
  };
})();
