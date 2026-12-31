const { chromium } = require("playwright");
const assert = require("node:assert/strict");
(async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({
      viewport: { width: 1366, height: 850 },
    });
    page.setDefaultTimeout(5000);
    const errors = [];
    page.on("pageerror", (err) => errors.push(err.message));
    page.on("dialog", async (d) => {
      if (d.type() === "alert") errors.push(d.message());
      await d.accept();
    });
    const origin = process.env.TEST_URL || "http://127.0.0.1:3101";
    const click = (s) => page.locator(s).first().click();
    const act = (k) => click('[data-do="' + k + '"]');
    const fill = (name, value) => page.fill('[name="' + name + '"]', value);
    const save = async () => {
      await click("form [type=submit]");
      await page.waitForSelector("dialog", { state: "hidden" });
    };
    const nav = (k) => click('#nav a[href="#' + k + '"]');
    const has = (s) => page.waitForSelector(s);
    const title = "回归测试 " + Date.now();
    const readingPath = "**/api/v1/fnine/reading";
    const book = {
      id: "0e04559c-c301-41b2-961e-25d9ad0eadf3",
      title: "书名 <测试>",
      author: "作者",
      progress: {
        chapter: "序章",
        position: 0.42,
        updated_at: "2026-01-01T00:00:00Z",
      },
    };
    let shelf = { status: "ready", total: 1, books: [book] };
    await page.route(readingPath, (route) => route.fulfill({ json: shelf }));
    await page.route("**/api/v1/fnine/covers/*", (route) =>
      route.fulfill({ status: 404 }),
    );
    await page.goto(origin);
    await has(".hero");
    await has("#reading .resume");
    assert.equal(await page.locator(".book-title").innerText(), book.title);
    assert.equal(
      await page.locator("#reading progress").getAttribute("value"),
      "0.42",
    );
    assert.match(await page.locator(".chapter").innerText(), /章内 42%/);
    const resume = new URL(await page.locator(".resume").getAttribute("href"));
    assert.equal(resume.pathname, "/book/" + book.id + "/read");
    await page.waitForSelector(".jacket img", { state: "detached" });
    await has(".jacket span");
    shelf = { status: "ready", total: 0, books: [] };
    await act("readingRefresh");
    await page.getByText(/还没有在读的书/).waitFor();
    shelf = { status: "expired" };
    await act("readingRefresh");
    await act("readingConnect");
    assert.equal(await page.inputValue("[name=member_id]"), "owner");
    await act("close");
    await page.unroute(readingPath);
    await page.unroute("**/api/v1/fnine/covers/*");
    await nav("categories");
    await act("category");
    await fill("name", title);
    await save();
    await nav("today");
    await act("task");
    await fill("title", title);
    await fill("tags", "日常,测试");
    await page.selectOption("[name=category]", { label: title });
    await page.selectOption("[name=kind]", "daily");
    await act("addSub");
    await page.fill('[aria-label="子任务名称"]', "准备");
    await save();
    await has(".task");
    const id = await page
      .getByText(title, { exact: true })
      .locator("xpath=ancestor::div[@data-task]")
      .first()
      .getAttribute("data-task");
    const task = '[data-task="' + id + '"]';
    await click(task + " [data-do=done]");
    await page.waitForSelector(task, { state: "hidden" });
    await nav("matrix");
    await has(".matrix");
    assert.equal(await page.locator(task).count(), 0);
    await nav("calendar");
    await has(".calendar");
    assert(
      !(await page.locator(".calendar .today").innerText()).includes(title),
    );
    await click(".calendar .today");
    await has("[data-completed]");
    assert(
      (await page.locator("[data-completed]").first().innerText()).includes(
        title,
      ),
    );
    await nav("history");
    await click('[data-do=undo][data-id^="' + id + '@"]');
    await page.waitForSelector('[data-do=undo][data-id^="' + id + '@"]', {
      state: "hidden",
    });
    await nav("matrix");
    await has(task);
    await page.dragAndDrop(task, '[data-quad="1"]');
    await has('[data-quad="1"] ' + task);
    await page.reload();
    await has('[data-quad="1"] ' + task);
    await click(task + " [data-do=actions]");
    await click('dialog [data-do=move][data-id$="@4"]');
    await has('[data-quad="4"] ' + task);
    await nav("calendar");
    await act("event");
    await fill("title", title + " 日程");
    await click("[name=all_day]");
    await save();
    await has(".event");
    await act("next");
    await act("prev");
    await nav("devices");
    await has(".deviceGrid");
    await act("wake");
    await page.waitForFunction(
      () => document.body.innerText.includes("设备已上线"),
      null,
      { timeout: 12000 },
    );
    await nav("containers");
    await act("container");
    await act("logs");
    await has("pre");
    await act("close");
    await page.setViewportSize({ width: 390, height: 844 });
    for (const key of [
      "today",
      "tasks",
      "matrix",
      "calendar",
      "history",
      "devices",
      "containers",
      "categories",
    ]) {
      await click("button.mobile");
      await nav(key);
      await page.waitForTimeout(120);
      assert(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
        key + " overflow",
      );
    }
    await act("new");
    await click("dialog [data-do=task]");
    await has("form");
    await act("close");
    await act("theme");
    assert.deepEqual(errors, []);
    console.log(
      "Desktop, mobile, task, matrix, calendar and device checks passed",
    );
  } finally {
    await browser.close();
  }
})().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
