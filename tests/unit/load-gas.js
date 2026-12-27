// Code.gs を Node.js 上で読み込み、Google のサービスを偽物に差し替える
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const FILE = path.resolve(__dirname, "../../gas/Code.gs");

// 書式設定など、テストで見ないメソッドは何もせず自分自身を返す
function chainable(target) {
  const proxy = new Proxy(target, {
    get: (t, key) => (key in t ? t[key] : () => proxy)
  });
  return proxy;
}

function fakeSheet() {
  const rows = [];
  const cell = (r, c) => rows[r - 1]?.[c - 1] ?? "";
  const put = (r, c, v) => {
    while (rows.length < r) rows.push([]);
    rows[r - 1][c - 1] = v;
  };
  const sheet = chainable({
    rows,
    getLastRow: () => rows.length,
    getMaxColumns: () => 8,
    clear: () => { rows.length = 0; },
    appendRow: row => { rows.push([...row]); },
    getDataRange: () => sheet.getRange(1, 1, Math.max(rows.length, 1), 8),
    getParent: () => ({ getUrl: () => "https://example.test/sheet" }),
    getRange: (r, c, h = 1, w = 1) => {
      if (typeof r === "string") {
        c = r.charCodeAt(0) - 64;
        r = Number(r.match(/\d+/)[0]);
      }
      return chainable({
        getValue: () => cell(r, c),
        setValue(v) { put(r, c, v); return this; },
        getValues: () => Array.from({ length: h }, (_, i) =>
          Array.from({ length: w }, (_, j) => cell(r + i, c + j))),
        setValues(vals) {
          vals.forEach((line, i) => line.forEach((v, j) => put(r + i, c + j, v)));
          return this;
        }
      });
    }
  });
  return sheet;
}

function fakeCalendar() {
  const events = new Map();
  let n = 0;
  return {
    events,
    createEvent(title, start, end) {
      const id = `event-${++n}`;
      const event = {
        title, start, end, reminders: [],
        getId: () => id,
        removeAllReminders: () => { event.reminders = []; },
        addPopupReminder: m => event.reminders.push(m),
        deleteEvent: () => events.delete(id)
      };
      events.set(id, event);
      return event;
    },
    getEventById: id => events.get(id) ?? null
  };
}

function loadGas({ now = new Date(2026, 4, 1, 12, 0) } = {}) {
  const sheets = {};
  const calendar = fakeCalendar();
  class FakeDate extends Date {
    constructor(...args) { super(...(args.length ? args : [now.getTime()])); }
  }
  const spreadsheet = {
    getSheetByName: name => sheets[name] ?? null,
    insertSheet: name => (sheets[name] = fakeSheet())
  };
  const context = vm.createContext({
    Date: FakeDate,
    SpreadsheetApp: {
      getActiveSpreadsheet: () => spreadsheet,
      BorderStyle: { SOLID: "SOLID" }
    },
    CalendarApp: { getCalendarsByName: () => [calendar] },
    ContentService: {
      MimeType: { JSON: "application/json" },
      createTextOutput: text => ({ text, setMimeType() { return this; } })
    }
  });
  vm.runInContext(fs.readFileSync(FILE, "utf8"), context, { filename: FILE });
  return { gas: context, sheets, calendar };
}

module.exports = { loadGas };
