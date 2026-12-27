const test = require("node:test");
const assert = require("node:assert/strict");
const { loadGas } = require("./load-gas");

const task = (over = {}) => ({
  assignmentId: "id-1",
  groupName: "ソフトウェア工学",
  assignmentName: "レポート1",
  deadline: "2026/05/08(金) 23:59",
  status: "提出受付中",
  isUnsubmitted: false,
  ...over
});
const ymdhm = d => [d.getFullYear(), d.getMonth() + 1, d.getDate(), d.getHours(), d.getMinutes()];

test("年つきの締切を日時に変換する", () => {
  const { gas } = loadGas();
  assert.deepEqual(ymdhm(gas.parseDateText("2026/05/08(金) 23:59")), [2026, 5, 8, 23, 59]);
});

test("年なしの締切は今年として扱う", () => {
  const { gas } = loadGas();
  assert.deepEqual(ymdhm(gas.parseDateText("05/08(金) 23:59")), [2026, 5, 8, 23, 59]);
});

test("12月に見た年なしの1月締切は翌年として扱う", () => {
  const { gas } = loadGas({ now: new Date(2026, 11, 27, 12, 0) });
  assert.deepEqual(ymdhm(gas.parseDateText("01/08(金) 23:59")), [2027, 1, 8, 23, 59]);
});

test("1月に見た年なしの12月締切は前年として扱う", () => {
  const { gas } = loadGas({ now: new Date(2027, 0, 5, 12, 0) });
  assert.deepEqual(ymdhm(gas.parseDateText("12/25(金) 23:59")), [2026, 12, 25, 23, 59]);
});

test("日付でない文字列は null になる", () => {
  const { gas } = loadGas();
  assert.equal(gas.tryParseDate("未定"), null);
  assert.equal(gas.tryParseDate(""), null);
});

test("新規の未提出課題をシートとカレンダーに登録する", () => {
  const { gas, sheets, calendar } = loadGas();
  const result = gas.syncAssignments([task()], [{ days: 1, time: "09:00" }]);
  assert.equal(result.created, 1);
  assert.equal(sheets.Assignments.rows.length, 2);
  const [event] = calendar.events.values();
  assert.equal(event.title, "ソフトウェア工学 - レポート1");
  // 前日 09:00 から当日 23:59 まで = 38時間59分
  assert.deepEqual(event.reminders, [38 * 60 + 59]);
});

test("提出済みになったらカレンダーの予定を消す", () => {
  const { gas, calendar } = loadGas();
  gas.syncAssignments([task()]);
  const result = gas.syncAssignments([task({ status: "提出済" })]);
  assert.equal(result.deleted, 1);
  assert.equal(calendar.events.size, 0);
});

test("提出済みの課題が再び受付中になったら予定を作り直す", () => {
  const { gas, calendar } = loadGas();
  gas.syncAssignments([task({ status: "提出済" })]);
  const result = gas.syncAssignments([task({ status: "再提出受付中" })]);
  assert.equal(result.created, 1);
  assert.equal(calendar.events.size, 1);
});

test("締切後の未提出課題に (未) を付ける", () => {
  const { gas, sheets } = loadGas();
  gas.syncAssignments([task({ status: "受付終了", isUnsubmitted: true })]);
  assert.equal(sheets.Assignments.rows[1][6], "受付終了(未)");
});

test("doPost は不正なデータにエラーを返す", () => {
  const { gas } = loadGas();
  const post = contents => JSON.parse(gas.doPost({ postData: { contents } }).text);
  assert.equal(post("{}").status, "error");
  assert.equal(post("not json").status, "error");
  assert.equal(post(JSON.stringify({ assignments: [task()] })).status, "success");
});
