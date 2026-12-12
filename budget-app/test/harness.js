const fs = require("fs");
const path = require("path");
const vm = require("vm");
const { execFileSync } = require("child_process");

const ROOT = path.join(__dirname, "..");
function findXlsx() {
  if (process.env.BUDGET_XLSX && fs.existsSync(process.env.BUDGET_XLSX)) return process.env.BUDGET_XLSX;
  const uploadDir = "/home/ubuntu/.cursor/projects/agent-repos-Code1/uploads";
  if (!fs.existsSync(uploadDir)) return "";
  const found = fs.readdirSync(uploadDir)
    .filter((name) => /weekly-budgets.*\.xlsx$/i.test(name))
    .sort();
  return found.length ? path.join(uploadDir, found[found.length - 1]) : "";
}

function loadFixture(xlsxPath) {
  const json = execFileSync("python3", [path.join(__dirname, "export_fixture.py"), xlsxPath], {
    maxBuffer: 64 * 1024 * 1024
  });
  return JSON.parse(json.toString());
}

function parseA1(a1) {
  const match = String(a1).match(/^([A-Z]+)(\d+)$/);
  if (!match) throw new Error("Bad A1 " + a1);
  let col = 0;
  for (const ch of match[1]) col = col * 26 + (ch.charCodeAt(0) - 64);
  return { row: Number(match[2]), col };
}

function columnLetter(col) {
  let n = col;
  let letters = "";
  while (n > 0) {
    const rem = (n - 1) % 26;
    letters = String.fromCharCode(65 + rem) + letters;
    n = Math.floor((n - 1) / 26);
  }
  return letters;
}

class MockRange {
  constructor(sheet, row, col, numRows, numCols) {
    this.sheet = sheet;
    this.row = row;
    this.col = col;
    this.numRows = numRows;
    this.numCols = numCols;
  }

  getValue() {
    return this.sheet.getCell(this.row, this.col);
  }

  getFormula() {
    const value = this.getValue();
    return typeof value === "string" && value.charAt(0) === "=" ? value : "";
  }

  getValues() {
    const grid = [];
    for (let r = 0; r < this.numRows; r++) {
      const line = [];
      for (let c = 0; c < this.numCols; c++) line.push(this.sheet.getCell(this.row + r, this.col + c));
      grid.push(line);
    }
    return grid;
  }

  setValue(value) {
    this.sheet.setCell(this.row, this.col, value);
  }

  setValues(grid) {
    grid.forEach((line, r) => {
      line.forEach((value, c) => this.sheet.setCell(this.row + r, this.col + c, value));
    });
  }

  clearContent() {
    for (let r = 0; r < this.numRows; r++) {
      for (let c = 0; c < this.numCols; c++) this.sheet.setCell(this.row + r, this.col + c, "");
    }
  }

  setNumberFormat() {}
}

class MockSheet {
  constructor(name, a1cells) {
    this.name = name;
    this.cells = new Map();
    Object.keys(a1cells || {}).forEach((key) => {
      const pos = parseA1(key);
      this.cells.set(pos.row + "," + pos.col, a1cells[key]);
    });
  }

  getName() {
    return this.name;
  }

  getCell(row, col) {
    const value = this.cells.get(row + "," + col);
    return value == null ? "" : value;
  }

  setCell(row, col, value) {
    if (value == null || value === "") this.cells.delete(row + "," + col);
    else this.cells.set(row + "," + col, value);
  }

  getRange(rowOrA1, col, numRows, numCols) {
    if (typeof rowOrA1 === "string") {
      const pos = parseA1(rowOrA1);
      return new MockRange(this, pos.row, pos.col, 1, 1);
    }
    return new MockRange(this, rowOrA1, col, numRows || 1, numCols || 1);
  }

  getLastRow() {
    let max = 0;
    for (const key of this.cells.keys()) {
      const row = Number(key.split(",")[0]);
      if (row > max) max = row;
    }
    return max;
  }
}

function createMockSpreadsheet(fixture) {
  const sheets = Object.keys(fixture.sheets).map((name) => new MockSheet(name, fixture.sheets[name]));
  const byName = Object.fromEntries(sheets.map((sheet) => [sheet.name, sheet]));
  return {
    getId() {
      return "1hdm306gNfv8sduUgjAmbJrYRIbfPPvsm7Ak_-qd83Pc";
    },
    getSheets() {
      return sheets;
    },
    getSheetByName(name) {
      return byName[name] || null;
    }
  };
}

function loadContext(fixture) {
  const ss = createMockSpreadsheet(fixture);
  const props = {};
  const context = {
    console,
    SpreadsheetApp: {
      getActiveSpreadsheet: () => ss,
      openById: () => ss
    },
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: (key) => (Object.prototype.hasOwnProperty.call(props, key) ? props[key] : null),
        setProperty: (key, value) => {
          props[key] = String(value);
        }
      })
    },
    LockService: {
      getScriptLock: () => ({
        waitLock() {},
        releaseLock() {}
      })
    },
    HtmlService: {},
    Session: {
      getScriptTimeZone: () => "America/Detroit"
    },
    Utilities: {
      formatDate(date, timeZone, format) {
        if (format !== "yyyy-MM-dd") return String(date);
        const parts = new Intl.DateTimeFormat("en-US", {
          timeZone,
          year: "numeric",
          month: "2-digit",
          day: "2-digit"
        }).formatToParts(date);
        const grab = (type) => parts.find((part) => part.type === type).value;
        return grab("year") + "-" + grab("month") + "-" + grab("day");
      }
    },
    WEBAPP_TODAY_OVERRIDE: "2026-12-12"
  };
  context.globalThis = context;
  vm.createContext(context);
  vm.runInContext(fs.readFileSync(path.join(ROOT, "WebAppLogic.gs"), "utf8"), context, { filename: "WebAppLogic.gs" });
  vm.runInContext(fs.readFileSync(path.join(ROOT, "WebApp.gs"), "utf8"), context, { filename: "WebApp.gs" });
  context.__ss = ss;
  context.__props = props;
  return context;
}

module.exports = {
  ROOT,
  findXlsx,
  loadFixture,
  loadContext,
  columnLetter,
  MockSheet
};
