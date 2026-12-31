"use strict";
const writing = (() => {
  let loading;
  function parser() {
    if (!loading)
      loading = new Promise((resolve, reject) => {
        const script = document.createElement("script");
        script.src = "/static/markdown-it.min.js";
        script.onload = () => {
          const md = window.markdownit({ html: false });
          const allowed = md.validateLink;
          md.validateLink = (url) =>
            allowed(url) && /^(https?:\/\/|mailto:|#)/i.test(url);
          md.renderer.rules.image = (tokens, i) => esc(tokens[i].content);
          md.renderer.rules.link_open = (tokens, i, opts, env, renderer) => {
            tokens[i].attrSet("target", "_blank");
            tokens[i].attrSet("rel", "noopener noreferrer");
            return renderer.renderToken(tokens, i, opts);
          };
          resolve(md);
        };
        script.onerror = () => {
          loading = null;
          reject(Error("排版组件加载失败，请联网重试"));
        };
        document.head.append(script);
      });
    return loading;
  }
  function plain(tokens) {
    return tokens
      .map((t) => {
        if (t.children) return plain(t.children);
        if (["text", "code_inline", "code_block", "fence"].includes(t.type))
          return t.content;
        return t.block || t.type.endsWith("break") ? " " : "";
      })
      .join("");
  }
  function words(tokens) {
    return (
      plain(tokens).match(
        /\p{Script=Han}|[a-zA-Z0-9]+(?:['’-][a-zA-Z0-9]+)*/gu,
      ) || []
    ).length;
  }
  async function count(body) {
    return words((await parser()).parse(body, {}));
  }
  function open(root, m, restore) {
    root.innerHTML = `<div class="row wrap writeTools">
      <a href="#memos" class="back">${icon("left")}返回备忘录</a>
      <small class="grow" role="status" id="writeState"></small>
      <button id="saveCopy" type="button" class="soft" hidden>另存为新稿</button>
      <button id="outlineToggle" type="button" aria-expanded="false">大纲</button>
      <button id="previewToggle" type="button">预览</button>
      <button id="focusToggle" type="button">专注</button>
      <button id="writeMenu" type="button" aria-label="文章操作">${icon("more")}</button>
    </div>
    <div id="writeOutline" hidden></div>
    <div class="pageText">
      <input id="writeTitle" aria-label="文章标题" placeholder="无标题" autocomplete="off">
      <textarea id="writeBody" aria-label="文章正文" placeholder="从这里开始写作……" spellcheck="false"></textarea>
      <div id="writePreview" hidden></div>
      <small id="wordCount">0 字</small>
    </div>`;
    const title = $("#writeTitle"),
      body = $("#writeBody"),
      output = $("#writePreview"),
      outline = $("#writeOutline"),
      state = $("#writeState"),
      fork = $("#saveCopy"),
      preview = $("#previewToggle"),
      focus = $("#focusToggle"),
      wordCount = $("#wordCount");
    title.value = m.title;
    body.value = m.body;
    state.textContent = m.revision ? "已保存" : "新草稿";
    let editorHash = location.hash;
    const editor = drafts.session(
      m,
      (text, conflict) => {
        state.textContent = text;
        fork.hidden = !conflict;
      },
      () => {
        if (!root.isConnected) {
          memoUI.refresh();
          return;
        }
        if (location.hash !== editorHash) return;
        if (editorHash !== "#memos/" + m.id) {
          editorHash = "#memos/" + m.id;
          history.replaceState(null, "", editorHash);
        }
      },
    );
    let timer, frame, parsedBody, tokens, md;
    const positionKey = () => "memo-position:" + m.id;
    function remember() {
      if (body.hidden) return;
      try {
        localStorage.setItem(
          positionKey(),
          JSON.stringify([
            body.selectionStart,
            body.selectionEnd,
            body.scrollTop,
          ]),
        );
      } catch {}
    }
    function restorePosition() {
      try {
        const [start, end, scroll] = JSON.parse(
          localStorage.getItem(positionKey()) || "[0,0,0]",
        );
        body.setSelectionRange(start, end);
        body.scrollTop = scroll;
      } catch {}
    }
    function update() {
      if (!md) return;
      if (parsedBody !== body.value) {
        parsedBody = body.value;
        tokens = md.parse(parsedBody, {});
        wordCount.textContent = words(tokens).toLocaleString() + " 字";
        outline.replaceChildren();
        for (const [i, t] of tokens.entries()) {
          if (t.type !== "heading_open") continue;
          const index = outline.childElementCount;
          t.attrSet("id", "memoHeading-" + index);
          const link = document.createElement("button");
          link.textContent = plain(tokens[i + 1].children) || "无标题";
          link.style.paddingLeft = Number(t.tag[1]) * 12 + "px";
          link.onclick = () => {
            if (!output.hidden) {
              const h = output.querySelector("#memoHeading-" + index);
              if (h) output.scrollTop = h.offsetTop;
            } else {
              const start = parsedBody
                .split("\n", t.map[0])
                .reduce((sum, line) => sum + line.length + 1, 0);
              body.focus({ preventScroll: true });
              body.setSelectionRange(start, start);
              const mirror = document.createElement("div");
              mirror.className = "writeMeasure";
              mirror.style.width = body.clientWidth + "px";
              mirror.textContent = parsedBody.slice(0, start) + "\u200b";
              body.after(mirror);
              body.scrollTop = Math.max(0, mirror.offsetHeight - 45);
              mirror.remove();
            }
          };
          outline.append(link);
        }
        if (!outline.childElementCount)
          outline.textContent = "使用 # 和空格添加标题";
      }
    }
    async function ensureParser() {
      md = await parser();
      update();
    }
    ensureParser().catch((e) => (state.textContent = e.message));
    if (restore) editor.change(m.title, m.body);
    if (!m.title && !m.body) title.focus({ preventScroll: true });
    else body.focus({ preventScroll: true });
    restorePosition();
    for (const field of [title, body]) {
      field.oninput = () => {
        editor.change(title.value, body.value);
        clearTimeout(timer);
        timer = setTimeout(update, 160);
      };
      field.addEventListener(
        "compositionstart",
        () => editor.composition(true),
        { signal: editor.signal },
      );
      field.addEventListener(
        "compositionend",
        () => editor.composition(false),
        { signal: editor.signal },
      );
    }
    body.onselect =
      body.onscroll =
      body.onkeyup =
      body.onclick =
        () => {
          cancelAnimationFrame(frame);
          frame = requestAnimationFrame(remember);
        };
    fork.onclick = () => editor.fork();
    $("#outlineToggle").onclick = async (e) => {
      outline.hidden = !outline.hidden;
      e.target.setAttribute("aria-expanded", !outline.hidden);
      if (!outline.hidden) await ensureParser().catch(report);
    };
    preview.onclick = async () => {
      if (output.hidden) {
        await ensureParser().catch(report);
        if (!md) return;
        remember();
        output.innerHTML = md.renderer.render(tokens, md.options, {});
        const fraction =
          body.scrollTop / Math.max(1, body.scrollHeight - body.clientHeight);
        output.hidden = false;
        body.hidden = true;
        preview.textContent = "编辑";
        output.scrollTop =
          fraction * (output.scrollHeight - output.clientHeight);
      } else {
        output.hidden = true;
        body.hidden = false;
        preview.textContent = "预览";
        body.focus({ preventScroll: true });
        restorePosition();
      }
    };
    focus.onclick = () => {
      focus.textContent = document.body.classList.toggle("writingFocus")
        ? "退出专注"
        : "专注";
    };
    function keydown(e) {
      if (dialog.open || e.isComposing) return;
      if (
        e.key === "Escape" &&
        document.body.classList.contains("writingFocus")
      )
        focus.click();
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        editor.save();
      }
    }
    addEventListener("keydown", keydown);
    $("#writeMenu").onclick = () => {
      modal(
        "文章操作",
        '<div class="choices"><button id="writeNow">立即保存</button><button id="writeCopy">复制全文</button><button id="downloadMd">下载 .md</button></div>',
      );
      $("#writeNow").onclick = () => {
        dialog.close();
        editor.save();
      };
      $("#writeCopy").onclick = () => {
        memoUI.copy(memoUI.content(m)).catch(report);
        dialog.close();
      };
      $("#downloadMd").onclick = () => {
        const a = document.createElement("a");
        a.download =
          (m.title.trim() || m.body.trim().split("\n")[0] || "无标题")
            .slice(0, 90)
            .replace(/[\\/:*?"<>|]/g, "_") + ".md";
        a.href = URL.createObjectURL(
          new Blob([memoUI.content(m)], {
            type: "text/markdown;charset=utf-8",
          }),
        );
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 1000);
        dialog.close();
      };
    };
    function pageHide() {
      if (!body.hidden) remember();
    }
    addEventListener("pagehide", pageHide);
    return {
      close() {
        clearTimeout(timer);
        cancelAnimationFrame(frame);
        pageHide();
        editor.close();
        removeEventListener("keydown", keydown);
        removeEventListener("pagehide", pageHide);
        document.body.classList.remove("writingFocus");
      },
    };
  }
  return { open, count };
})();
