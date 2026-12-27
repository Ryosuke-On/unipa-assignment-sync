// 拡張機能を本物の Chromium に読み込み、偽の UNIPA と偽の GAS を相手に一連の流れを試す
const { test: base, expect, chromium } = require("@playwright/test");
const http = require("node:http");
const path = require("node:path");

const EXTENSION = path.resolve(__dirname, "../../extension");

const row = (name, deadline, status) =>
  `<tr><td>第1回</td><td>${name}</td><td></td><td></td><td>2026/05/01(金) 00:00</td>` +
  `<td>${deadline}</td><td>Web</td><td>${status}</td><td></td></tr>`;

const UNIPA_PAGE = `<!DOCTYPE html><meta charset="utf-8"><title>UNIPA (mock)</title>
<h1>課題一覧</h1><div class="cpTgtName">ST3039sp ソフトウェア工学<span>詳細</span></div>
<table border="1"><tbody>
${row("レポート1", "2026/05/08(金) 23:59", "提出受付中")}
${row("レポート2", "2026/05/15(金) 23:59", "提出済")}
</tbody></table>`;

const test = base.extend({
  // 偽の UNIPA 画面 (/uprx/) と偽の GAS (/exec) を1つのサーバーで動かす
  server: async ({}, use) => { // eslint-disable-line no-empty-pattern
    const state = { requests: [], reply: { status: "success", created: 1, updated: 1, url: "" } };
    const server = http.createServer((req, res) => {
      if (req.url !== "/exec") {
        res.setHeader("Content-Type", "text/html; charset=utf-8");
        return res.end(UNIPA_PAGE);
      }
      let body = "";
      req.on("data", chunk => { body += chunk; });
      req.on("end", () => {
        state.requests.push(JSON.parse(body));
        res.setHeader("Access-Control-Allow-Origin", "*");
        res.setHeader("Content-Type", "application/json");
        res.end(JSON.stringify(state.reply));
      });
    });
    await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
    state.origin = `http://127.0.0.1:${server.address().port}`;
    await use(state);
    server.closeAllConnections();
    server.close();
  },
  context: async ({}, use) => { // eslint-disable-line no-empty-pattern
    const context = await chromium.launchPersistentContext("", {
      channel: "chromium",
      args: [`--disable-extensions-except=${EXTENSION}`, `--load-extension=${EXTENSION}`]
    });
    await use(context);
    await context.close();
  },
  extensionId: async ({ context }, use) => {
    const worker = context.serviceWorkers()[0] ?? await context.waitForEvent("serviceworker");
    await use(new URL(worker.url()).host);
  }
});

async function saveGasUrl(context, extensionId, url) {
  const popup = await context.newPage();
  await popup.goto(`chrome-extension://${extensionId}/popup.html`);
  await popup.fill("#gasUrl", url);
  await popup.click("#saveBtn");
  await expect(popup.locator("#status")).toBeVisible();
  return popup;
}

async function openUnipa(context, origin) {
  const page = await context.newPage();
  await page.goto(`${origin}/uprx/kadai`);
  return page;
}

async function attach(page, testInfo, name) {
  await page.waitForTimeout(500); // フェードインを待つ
  await testInfo.attach(name, { body: await page.screenshot(), contentType: "image/png" });
}

test("設定画面で保存した URL が次に開いたときも残る", async ({ context, extensionId, server }) => {
  const popup = await saveGasUrl(context, extensionId, `${server.origin}/exec`);
  await popup.reload();
  await expect(popup.locator("#gasUrl")).toHaveValue(`${server.origin}/exec`);
  await expect(popup.locator(".reminder-item")).toHaveCount(3);
});

test("課題一覧を開くと課題が GAS に送られ、完了と表示される", async ({ context, extensionId, server }, testInfo) => {
  await saveGasUrl(context, extensionId, `${server.origin}/exec`);
  const page = await openUnipa(context, server.origin);
  await expect(page.getByText("UNIPA Assignment Sync 完了")).toBeVisible();
  await attach(page, testInfo, "success");
  const { assignments, reminders } = server.requests[0];
  expect(assignments).toHaveLength(2);
  expect(assignments[0]).toMatchObject({
    groupName: "ソフトウェア工学", assignmentName: "レポート1",
    deadline: "2026/05/08(金) 23:59", status: "提出受付中"
  });
  expect(reminders).toHaveLength(3);
});

test("URL が未設定なら同期失敗と表示する", async ({ context, extensionId, server }) => {
  expect(extensionId).toBeTruthy();
  const page = await openUnipa(context, server.origin);
  await expect(page.getByText("同期失敗")).toBeVisible();
});

test("GAS がエラーを返したら同期失敗と表示する", async ({ context, extensionId, server }, testInfo) => {
  server.reply = { status: "error", message: "TypeError: Assignment to constant variable." };
  await saveGasUrl(context, extensionId, `${server.origin}/exec`);
  const page = await openUnipa(context, server.origin);
  const toast = page.getByText(/完了|同期失敗/);
  await expect(toast).toBeVisible();
  await attach(page, testInfo, "gas-error");
  await expect(toast).toContainText("同期失敗");
});
