const { chromium } = require("playwright");
const assert = require("node:assert/strict");
(async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({
      viewport: { width: 1366, height: 900 },
    });
    const failures = [];
    page.on("pageerror", (err) => {
      failures.push(err.message);
      console.error(err.message);
    });
    page.on("dialog", async (d) => {
      if (d.type() === "alert") {
        failures.push(d.message());
        console.error(d.message());
      }
      await d.accept();
    });
    page.setDefaultTimeout(5000);
    const click = (s) => page.locator(s).first().click();
    const act = (k) => click('[data-do="' + k + '"]');
    const fill = (k, v) => page.fill("dialog [name=" + k + "]", v);
    const pick = (k, v) => page.selectOption("dialog [name=" + k + "]", v);
    const nav = (k) => click('#nav a[href="#' + k + '"]');
    const save = async () => {
      await click("dialog [type=submit]");
      await page.waitForSelector("dialog", { state: "hidden" });
      await page.waitForTimeout(200);
    };
    await page.goto(process.env.TEST_URL || "http://127.0.0.1:3101/");
    await page.waitForSelector(".hero");
    await nav("accounts");
    const suffix = String(Date.now()).slice(-6);
    for (const name of ["现金", "储蓄卡"]) {
      await click('[data-do=faccount][data-id=""]');
      await fill("title", name + suffix);
      await fill("opening", "1000.50");
      await save();
    }
    await act("new");
    await click("dialog [data-do=fbook]");
    await fill("title", "午饭");
    await fill("amount", "30.15");
    await fill("tags", "家庭, 测试");
    await save();
    await act("new");
    await click("dialog [data-do=fbook]");
    await pick("kind", "transfer");
    await fill("title", "转存");
    await fill("amount", "100");
    await pick("destination", { label: "储蓄卡" + suffix });
    await save();
    await nav("subscriptions");
    await act("fsub");
    await fill("title", "会员");
    await fill("amount", "35");
    await save();
    await act("fdue");
    await save();
    await nav("loans");
    await act("floan");
    await fill("title", "测试分期");
    await fill("principal", "1200");
    await pick("mode", "variable");
    await fill("rate", "3.5");
    await save();
    await act("fdue");
    await save();
    await nav("budgets");
    await act("fbudget");
    await fill("total", "3000");
    await fill("savings", "500");
    await save();
    const month = await page.inputValue(".budgetNav input");
    await act("fbprev");
    assert.notEqual(await page.inputValue(".budgetNav input"), month);
    await act("fbnext");
    assert.equal(await page.inputValue(".budgetNav input"), month);
    await page.fill(".budgetNav input", "2023-05");
    assert.equal(await page.inputValue(".budgetNav input"), "2023-05");
    await act("fbtoday");
    assert.equal(await page.inputValue(".budgetNav input"), month);
    await nav("finance");
    assert.equal(await page.locator("#view [data-do=fbook]").count(), 0);
    await page.waitForSelector("#trend svg");
    await page.waitForTimeout(300);
    if (process.env.CAPTURE)
      await page.screenshot({ path: "target/finance.png", fullPage: true });
    await page.locator("[data-do=frange][data-id=week]").click();
    await page.locator("[data-do=frange][data-id=year]").click();
    await page.waitForSelector("#heat svg");
    await nav("transactions");
    await page.waitForSelector(".journal");
    const ledger = await page.evaluate(() =>
      fetch("/api/v1/finance/overview").then((r) => r.json()),
    );
    assert(
      ledger.transactions.some(
        (x) => x.kind === "transfer" && x.flow === 0 && x.amount === 10000,
      ),
    );
    assert(
      ledger.transactions.some((x) => x.kind === "repay" && x.flow === -350),
    );
    assert(ledger.transactions.some((x) => x.subscription && x.flow === -3500));
    const download = page.waitForEvent("download");
    await act("fcsv");
    await download;
    await page.setViewportSize({ width: 390, height: 844 });
    for (const key of [
      "finance",
      "accounts",
      "loans",
      "subscriptions",
      "budgets",
      "transactions",
      "containers",
    ]) {
      await click("button.mobile");
      await nav(key);
      await page.waitForTimeout(250);
      if (key === "finance" && process.env.CAPTURE)
        await page.screenshot({ path: "target/mobile.png", fullPage: true });
      assert(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
        key + " overflow",
      );
    }
    await act("container");
    await page.waitForSelector("dialog.drawer");
    await act("close");
    await click("button.mobile");
    await nav("subscriptions");
    await act("fdue");
    await act("fskip");
    await page.waitForSelector("dialog", { state: "hidden" });
    await page.waitForFunction(
      (d) => fin.subscriptions[0].next_day > d,
      ledger.subscriptions[0].next_day,
    );
    assert.equal(
      await page.evaluate(() => fin.transactions.length),
      ledger.transactions.length,
    );
    await click('[data-do=fsub][data-id="1"]');
    await act("fdeleteSub");
    await page.waitForFunction(() => !fin.subscriptions.length);
    await click("button.mobile");
    await nav("loans");
    await click('[data-do=floan][data-id="1"]');
    await act("fdeleteLoan");
    await page.waitForFunction(() => !fin.loans.length);
    assert.equal(
      await page.evaluate(() => fin.transactions.length),
      ledger.transactions.length - 2,
    );
    assert.deepEqual(failures, []);
    console.log("Finance desktop/mobile passed");
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
