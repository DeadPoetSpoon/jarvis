const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
(async () => {
  const browser = await chromium.launch();
  try {
    const ctx = await browser.newContext({
      viewport: { width: 1366, height: 850 },
    });
    const errors = [];
    ctx.on("page", (p) => {
      p.on("pageerror", (e) => errors.push(e.message));
      p.on("dialog", (d) => d.accept());
    });
    ctx.setDefaultTimeout(6500);
    const page = await ctx.newPage();
    const origin = process.env.TEST_URL || "http://127.0.0.1:3101";
    const act = (name, scope = page) =>
      scope
        .locator('[data-do="' + name + '"]')
        .first()
        .click();
    const wait = (s) => page.waitForSelector(s);
    const saved = async (p = page) =>
      p.waitForFunction(
        () =>
          document.querySelector("#writeState")?.textContent === "已自动保存",
      );
    const fetchMemo = async (id) =>
      (await ctx.request.get(origin + "/api/v1/memos/" + id)).json();
    const prefix = "随记" + Date.now();
    const quick = page.locator("#homeMemos textarea");
    await page.goto(origin);
    await wait("#homeMemos");
    const manifest = await (
      await ctx.request.get(origin + "/static/manifest.webmanifest")
    ).json();
    assert.equal(manifest.start_url, "/#today");
    assert.equal(manifest.display, "standalone");
    for (const icon of manifest.icons) {
      const png = await (await ctx.request.get(origin + icon.src)).body();
      assert.equal(
        png.readUInt32BE(16) + "x" + png.readUInt32BE(20),
        icon.sizes,
      );
    }
    await act("settings");
    await wait("#installBox");
    await page.evaluate(() => {
      const event = new Event("beforeinstallprompt");
      event.prompt = () => (document.body.dataset.prompted = "yes");
      window.dispatchEvent(event);
    });
    await act("installApp");
    assert.equal(await page.getAttribute("body", "data-prompted"), "yes");
    await act("close");

    for (let i = 0; i < 6; i++) {
      await quick.fill(prefix + " " + i + "\n换行");
      await quick.press("Control+Enter");
      await page
        .locator(".memoOpen")
        .filter({ hasText: prefix + " " + i })
        .waitFor();
    }
    assert.equal(await page.locator(".memoOpen").count(), 5);
    await act("memoExpand");
    await page.locator(".memoOpen").nth(5).waitFor();
    await act("memoOpen");
    await page.fill("#dialog textarea", prefix + " 修改");
    await act("memoSave", page.locator("dialog"));
    await page.getByText(prefix + " 修改").waitFor();
    await act("memoMenu");
    await act("memoArchive");
    await page.getByText(prefix + " 修改").waitFor({ state: "hidden" });
    await page.click('#nav a[href="#memos"]');
    await page.click("[data-do=memoTab][data-id=archive]");
    await page.getByText(prefix + " 修改").waitFor();
    await act("memoMenu");
    await act("memoArchive");
    await page.getByText(prefix + " 修改").waitFor({ state: "hidden" });
    await page.click("[data-do=memoTab][data-id=short]");
    await page.fill("#memoSearch", prefix + " 修改");
    await page.waitForFunction(
      () => document.querySelectorAll(".memoOpen").length === 1,
    );
    await act("memoMenu");
    await act("memoConvert");
    await wait("#writeBody");
    const id = page.url().split("/").pop();
    assert.equal(await page.inputValue("#writeBody"), prefix + " 修改");
    await page.fill("#writeTitle", prefix);
    const body = page.locator("#writeBody");
    await body.dispatchEvent("compositionstart");
    await body.fill("组合输入");
    await page.waitForTimeout(1200);
    assert.equal((await fetchMemo(id)).body, prefix + " 修改");
    await body.dispatchEvent("compositionend");
    const source = "## 春天\n\n**你好** [hello](https://example.org)\n\n## 风";
    await body.fill(source);
    await saved();
    assert.equal(await page.innerText("#wordCount"), "6 字");
    await page.click("#outlineToggle");
    await page.locator("#writeOutline button").last().click();
    const caret = () => body.evaluate((e) => e.selectionStart);
    assert.equal(await caret(), source.indexOf("## 风"));
    await page.click("#previewToggle");
    assert.equal(await page.locator("#writePreview h2").count(), 2);
    await page.click("#previewToggle");
    assert.equal(await caret(), source.indexOf("## 风"));
    await page.click("#focusToggle");
    assert.equal(await page.locator("#side").isVisible(), false);
    await page.keyboard.press("Escape");
    await page.click("#writeMenu");
    const download = page.waitForEvent("download");
    await page.click("#downloadMd");
    assert.equal(
      await fs.readFile(await (await download).path(), "utf8"),
      "# " + prefix + "\n\n" + source,
    );
    await body.fill('<img src="no"> [bad](javascript:alert(1))');
    await page.click("#previewToggle");
    assert.equal(
      await page.locator("#writePreview a,#writePreview img").count(),
      0,
    );
    await page.click("#previewToggle");

    // Hold an acknowledged write while the user continues typing.
    let release;
    const gate = new Promise((resolve) => (release = resolve));
    let received;
    const caught = new Promise((resolve) => (received = resolve));
    await page.route(
      "**/api/v1/memos",
      async (route) => {
        const response = await route.fetch();
        received();
        await gate;
        await route.fulfill({ response });
      },
      { times: 1 },
    );
    await body.fill("第一版");
    await body.press("Control+s");
    await caught;
    await body.fill("第二版");
    await body.press("Control+s");
    release();
    await saved();
    assert.equal((await fetchMemo(id)).body, "第二版");
    await ctx.setOffline(true);
    await body.fill("离线改写");
    await page
      .getByText(/已暂存至本机/)
      .first()
      .waitFor();
    await ctx.setOffline(false);
    await saved();
    assert.equal((await fetchMemo(id)).body, "离线改写");

    const other = await ctx.newPage();
    await other.goto(page.url());
    await other.waitForSelector("#writeBody");
    await body.fill("来自第一个窗口");
    await saved();
    await other.fill("#writeBody", "来自第二个窗口");
    await other.click("#saveCopy");
    await saved(other);
    const newId = other.url().split("/").pop();
    assert.notEqual(id, newId);
    assert.equal((await fetchMemo(id)).body, "来自第一个窗口");
    assert.equal((await fetchMemo(newId)).body, "来自第二个窗口");
    await other.close();

    await ctx.setOffline(true);
    await body.fill("刷新前的离线草稿");
    await page
      .getByText(/已暂存至本机/)
      .first()
      .waitFor();
    await page.route("**/api/v1/memos", (r) => r.abort());
    await ctx.setOffline(false);
    await page.reload();
    await page.unroute("**/api/v1/memos");
    await act("memoRecover");
    await act("memoRestore");
    await saved();
    assert.equal((await fetchMemo(id)).body, "刷新前的离线草稿");
    assert.equal(await page.isVisible("#draftBanner"), false);
    await page.setViewportSize({ width: 360, height: 760 });
    await act("theme");
    await page.click("#previewToggle");
    const fits = () =>
      page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
    assert(await fits());
    await page.click(".back");
    await wait("#memoSearch");
    await page.click("[data-do=memoTab][data-id=article]");
    await page.fill("#memoSearch", "刷新前的离线草稿");
    await page.waitForFunction(
      () => document.querySelectorAll(".memoOpen").length === 1,
    );
    await page
      .locator(".memoOpen")
      .filter({ hasText: "刷新前的离线草稿" })
      .waitFor();
    assert(await fits());
    await act("memoMenu");
    await act("memoDelete");
    await page.getByText("没有匹配的记录").waitFor();
    assert.equal(
      (await ctx.request.get(origin + "/api/v1/memos/" + id)).status(),
      404,
    );
    await act("memoArticle");
    await page.route("**/api/v1/memos", (r) => r.abort());
    await body.fill("首次提交前刷新");
    await page
      .getByText(/已暂存至本机/)
      .first()
      .waitFor();
    await page.reload();
    await page.unroute("**/api/v1/memos");
    await wait("#writeBody");
    await act("memoRecover");
    await act("memoRestore");
    await saved();
    assert.equal(await body.inputValue(), "首次提交前刷新");
    assert.equal(
      (await fetchMemo(page.url().split("/").pop())).body,
      "首次提交前刷新",
    );
    assert.deepEqual(errors, []);
    console.log(
      "Memo, Markdown, drafts, conflicts, mobile and installation checks passed",
    );
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
