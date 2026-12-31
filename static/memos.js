"use strict";

const memoUI = (() => {
  const tabs = { short: "短句", article: "文章", archive: "已归档" };
  let current,
    quick,
    popup,
    writer,
    tab = "short",
    query = "",
    offset = 0,
    expanded = false,
    request = 0,
    searchTimer;
  let records = new Map();
  const date = (m) =>
    new Date(m.updated).toLocaleString("zh-CN", {
      timeZone: data.timezone,
      month: "numeric",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  function content(m) {
    return (m.title.trim() ? "# " + m.title.trim() + "\n\n" : "") + m.body;
  }
  async function copy(value) {
    await navigator.clipboard.writeText(value);
    toast("已复制");
  }
  function row(m) {
    const article = m.kind === "article";
    const first = m.body.trim().split("\n")[0];
    const label = m.title.trim() || first.replace(/^#+\s+/, "") || "无标题";
    const summary = (
      m.title.trim() ? m.body : m.body.trim().slice(first.length)
    )
      .replace(/^#+\s+/gm, "")
      .trim();
    return `<div class="memoLine row">
      <button type="button" class="grow memoOpen" data-do="memoOpen" data-id="${m.id}">
      ${
        article
          ? `<strong>${esc(label)}</strong><span class="memoSnippet">${esc(summary)}</span>
      <small>${m.word_count.toLocaleString()} 字 · ${date(m)}</small>`
          : `<span class="memoSnippet">${esc(m.body)}</span>`
      }
      </button>
      ${article ? "" : `<small>${date(m)}</small>`}
      ${ib("memoMenu", "more", "备忘录操作", m.id)}
    </div>`;
  }
  async function refresh() {
    const box = $("#memoList");
    if (!box) return;
    const ticket = ++request;
    const home = !!$("#homeMemos");
    const limit = home ? (expanded ? 100 : 5) : 20;
    const params = new URLSearchParams({
      limit,
      offset: home ? 0 : offset,
      archived: !home && tab === "archive",
      q: home ? "" : query,
    });
    if (home || tab !== "archive") params.set("kind", home ? "short" : tab);
    try {
      const { items, more } = await api("memos?" + params);
      if (ticket !== request || !box.isConnected) return;
      let next = more;
      while (home && expanded && next) {
        params.set("offset", items.length);
        const result = await api("memos?" + params);
        if (ticket !== request || !box.isConnected) return;
        items.push(...result.items);
        next = result.more;
      }
      if (!home && !items.length && offset) {
        offset = Math.max(0, offset - limit);
        return refresh();
      }
      records = new Map(items.map((m) => [m.id, m]));
      let footer = "";
      if (home && (more || expanded))
        footer = btn("memoExpand", expanded ? "收起" : "展开全部", "", "link");
      if (!home && (more || offset))
        footer = `<div class="row">${offset ? btn("memoPrev", "上一页") : ""}<small>第 ${offset / limit + 1} 页</small>${more ? btn("memoNext", "下一页") : ""}</div>`;
      box.innerHTML =
        (items.map(row).join("") ||
          (home
            ? ""
            : empty("memos", query ? "没有匹配的记录" : "暂无" + tabs[tab]))) +
        footer;
    } catch (e) {
      if (ticket === request)
        box.innerHTML = `<small>${esc(e.message)} ${btn("memoRefresh", "重试")}</small>`;
    }
  }
  function shortEditor(root, m, onSaved, recover = false) {
    const field = root.querySelector("textarea");
    const status = root.querySelector(".memoStatus");
    const submit = root.querySelector('[data-do="memoSave"]');
    const fork = root.querySelector('[data-do="memoFork"]');
    field.value = m.body;
    const editor = drafts.session(
      m,
      (text, conflict, saving) => {
        status.textContent = text;
        fork.hidden = !conflict;
        submit.hidden = conflict;
        submit.disabled = field.readOnly = saving;
      },
      onSaved,
    );
    field.oninput = () => editor.change("", field.value);
    field.addEventListener("compositionstart", () => editor.composition(true), {
      signal: editor.signal,
    });
    field.addEventListener("compositionend", () => editor.composition(false), {
      signal: editor.signal,
    });
    field.onkeydown = (e) => {
      if (e.ctrlKey && e.key === "Enter" && !e.isComposing) {
        e.preventDefault();
        editor.save();
      }
    };
    if (recover) editor.change("", field.value);
    return editor;
  }
  function shortForm(inDialog = false) {
    return `<div class="memoForm ${inDialog ? "memoPopup" : "row"}">
     <textarea class="grow" rows="${inDialog ? 7 : 1}" aria-label="短句内容" placeholder="记下此刻的想法……"></textarea>
     <div class="row">${btn("memoSave", "保存", "", "primary")}<button type="button" data-do="memoFork" hidden>另存为新稿</button></div>
     </div><small class="memoStatus" role="status"></small>`;
  }
  function home() {
    const box = $("#homeMemos");
    if (!box.childElementCount) {
      box.innerHTML = `<div class="row head"><h3>${icon("memos")}备忘录</h3><a href="#memos">查看全部 ${icon("right")}</a></div>${shortForm()}<div id="memoList"></div>`;
      const init = () => {
        quick = shortEditor(box, drafts.blank("short"), () => {
          if (!box.isConnected) return;
          quick.close();
          init();
          refresh();
        });
      };
      init();
    }
    refresh();
  }
  function editShort(m, recover = false) {
    modal(m.revision ? "编辑短句" : "写短句", shortForm(true));
    popup = shortEditor(
      panel,
      m,
      () => {
        if (popup?.memo === m) dialog.close();
        refresh();
      },
      recover,
    );
    panel.querySelector("textarea").focus();
  }
  document.addEventListener(
    "close",
    (e) => {
      if (e.target.id === "dialog" && popup && !e.target.open) {
        popup.close();
        popup = null;
      }
    },
    true,
  );

  function leave(next) {
    current = null;
    request++;
    clearTimeout(searchTimer);
    writer?.close();
    writer = null;
    if (next !== "today") {
      quick?.close();
      quick = null;
      expanded = false;
    }
  }
  let recovered;
  function article(m) {
    recovered = m;
    const hash = "#memos/" + (m?.id || "new");
    dialog.close();
    if (location.hash === hash) {
      leave("memos");
      render();
    } else location.hash = hash;
  }
  async function openArticle(id, box) {
    try {
      if (id !== "new" && !/^[a-f0-9-]{36}$/.test(id))
        throw Error("无效的文章编号");
      const draft =
        id === "new"
          ? drafts.blank("article")
          : recovered?.id === id
            ? recovered
            : null;
      recovered = null;
      const m = draft || (await api("memos/" + id));
      if (!box.isConnected) return;
      if (m.kind !== "article") throw Error("这条记录不是文章");
      writer = writing.open(box, m, !!m.recoveryKey);
      tab = "article";
      offset = 0;
    } catch (e) {
      if (box.isConnected)
        box.innerHTML = `<a href="#memos">返回备忘录</a><p>${esc(e.status === 404 ? "暂无服务器记录。如有未保存的内容，请从上方恢复本机草稿。" : e.message)}</p>`;
    }
  }
  function render() {
    if ((writer || current === location.hash) && $("#memoRoot")) return;
    current = location.hash;
    const id = current.split("/")[1];
    if (id) {
      view.innerHTML =
        '<article id="memoRoot" class="writer">正在打开文章…</article>';
      openArticle(id, $("#memoRoot"));
      return;
    }
    view.innerHTML = `<section id="memoRoot">${heading("备忘录", `<div class="row">${btn("memoNew", "写短句", "", "soft")}${btn("memoArticle", "写文章", "", "primary")}</div>`)}
      <article><div class="row wrap memoFilter"><div>${Object.entries(tabs)
        .map(([key, label]) =>
          btn("memoTab", label, key, key === tab ? "soft" : ""),
        )
        .join("")}</div>
      <input type="search" id="memoSearch" placeholder="搜索标题和正文" aria-label="搜索备忘录" value="${esc(query)}"></div>
      <div id="memoList"></div></article></section>`;
    $("#memoSearch").oninput = (e) => {
      query = e.target.value;
      offset = 0;
      clearTimeout(searchTimer);
      searchTimer = setTimeout(refresh, 200);
    };
    refresh();
  }
  async function recover() {
    const list = await drafts.refresh();
    if (!list?.length) return;
    modal(
      "恢复本机草稿",
      list
        .map(
          ({ memo: m, key, time }) => `<div class="row memoLine">
      <div class="grow"><strong class="memoSnippet">${esc(m.title || m.body || "空白草稿")}</strong><small>${tabs[m.kind]} · ${new Date(time).toLocaleString()}</small></div>
      ${btn("memoRestore", "恢复", key, "link")}${btn("memoDiscard", "丢弃", key, "danger")}</div>`,
        )
        .join(""),
    );
  }
  async function action(act, id, b) {
    const m = records.get(id);
    switch (act) {
      case "memoNew":
        return editShort(drafts.blank("short"));
      case "memoArticle":
        return article();
      case "memoSave": {
        const editor = panel.contains(b) ? popup : quick;
        if (editor?.dirty) return editor.save();
        if (editor?.memo.revision) dialog.close();
        else toast("请先输入短句");
        return;
      }
      case "memoFork":
        return (panel.contains(b) ? popup : quick)?.fork();
      case "memoExpand":
        expanded = !expanded;
        return refresh();
      case "memoNext":
        offset += 20;
        return refresh();
      case "memoPrev":
        offset -= 20;
        return refresh();
      case "memoRefresh":
        return refresh();
      case "memoTab":
        tab = id;
        offset = 0;
        current = null;
        return render();
      case "memoRecover":
        return recover();
      case "memoRestore": {
        const pending = await drafts.refresh();
        const item = pending?.find((r) => r.key === id);
        if (!item) {
          dialog.close();
          return;
        }
        const draft = { ...item.memo, recoveryKey: id };
        if (draft.kind === "article") article(draft);
        else editShort(draft, true);
        return;
      }
      case "memoDiscard":
        if (confirm("丢弃这份未提交的草稿？")) {
          await drafts.discard(id);
          dialog.close();
        }
        return;
      case "memoOpen":
        if (m.kind === "article") {
          dialog.close();
          location.hash = "#memos/" + id;
        } else editShort({ ...m });
        return;
      case "memoMenu":
        modal(
          "备忘录操作",
          `<div class="choices">${btn("memoOpen", "编辑", id)}${btn("memoCopy", "复制", id)}
          ${m.kind === "short" ? btn("memoConvert", "扩写为文章", id) : ""}
          ${btn("memoArchive", m.archived ? "恢复归档" : "归档", id)}${btn("memoDelete", "删除", id, "danger")}</div>`,
        );
        return;
      case "memoCopy":
        await copy(
          content(m.kind === "article" ? await api("memos/" + id) : m),
        );
        dialog.close();
        return;
      case "memoConvert": {
        const article = {
          ...m,
          kind: "article",
          archived: false,
          word_count: await writing.count(m.body),
        };
        await api("memos", article);
        dialog.close();
        location.hash = "#memos/" + id;
        return;
      }
      case "memoArchive": {
        const { created, updated, ...full } =
          m.kind === "article" ? await api("memos/" + id) : m;
        await api("memos", {
          ...full,
          revision: m.revision,
          archived: !m.archived,
        });
        break;
      }
      case "memoDelete":
        if (!confirm("永久删除这条备忘录？")) return;
        await api(
          "memos/" + id + "?revision=" + m.revision,
          undefined,
          "DELETE",
        );
        break;
    }
    dialog.close();
    await refresh();
  }
  return { home, render, leave, action, copy, content, refresh };
})();
