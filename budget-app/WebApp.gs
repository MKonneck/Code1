/**
 * Web app entry for Weekly Budgets.
 * New file. Do not rename doGet, and do not edit the existing import files.
 * All other functions start with webapp so they do not collide.
 *
 * Deploy as a web app from the bound Weekly Budgets project:
 * execute as Me (USER_DEPLOYING), access Only myself (MYSELF).
 */

var WEBAPP_SPREADSHEET_ID = "1hdm306gNfv8sduUgjAmbJrYRIbfPPvsm7Ak_-qd83Pc";
var WEBAPP_SETTINGS_KEY = "WEBAPP_PAY_SETTINGS";

function doGet() {
  return HtmlService.createTemplateFromFile("WebApp")
    .evaluate()
    .setTitle("Budget")
    .addMetaTag("viewport", "width=device-width, initial-scale=1, viewport-fit=cover")
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

function webappInclude_(filename) {
  return HtmlService.createHtmlOutputFromFile(filename).getContent();
}

function webappSpreadsheet_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) ss = SpreadsheetApp.openById(WEBAPP_SPREADSHEET_ID);
  if (String(ss.getId()) !== WEBAPP_SPREADSHEET_ID) {
    throw new Error("Open this from the Weekly Budgets sheet.");
  }
  return ss;
}

function webappTodayIso_() {
  if (typeof WEBAPP_TODAY_OVERRIDE === "string" && WEBAPP_TODAY_OVERRIDE) return WEBAPP_TODAY_OVERRIDE;
  return Utilities.formatDate(new Date(), Session.getScriptTimeZone(), "yyyy-MM-dd");
}

function webappToIso_(value) {
  if (Object.prototype.toString.call(value) === "[object Date]" && !isNaN(value.getTime())) {
    return Utilities.formatDate(value, Session.getScriptTimeZone(), "yyyy-MM-dd");
  }
  return webappIsoDate(value);
}

function webappWithLock_(fn) {
  var lock = (typeof LockService !== "undefined" && LockService.getScriptLock) ? LockService.getScriptLock() : null;
  if (lock) lock.waitLock(15000);
  try {
    return fn();
  } finally {
    if (lock) lock.releaseLock();
  }
}

function webappLoadSettings_() {
  var raw = "";
  try {
    raw = PropertiesService.getScriptProperties().getProperty(WEBAPP_SETTINGS_KEY) || "";
  } catch (err) {
    raw = "";
  }
  var parsed = {};
  if (raw) {
    try { parsed = JSON.parse(raw); } catch (err) { parsed = {}; }
  }
  return webappNormalizePaySettings(parsed);
}

function webappHomePayload_() {
  var home = webappBuildHome(webappReadModel_(webappSpreadsheet_()), webappTodayIso_());
  home.settings = webappLoadSettings_();
  return home;
}

function webappGetHome() {
  return webappHomePayload_();
}

function webappSaveSettings(settings) {
  var clean = webappNormalizePaySettings(settings);
  PropertiesService.getScriptProperties().setProperty(WEBAPP_SETTINGS_KEY, JSON.stringify(clean));
  return {
    settings: clean,
    sample: webappPredictPaycheck({ mode: "whole", regularHours: 80, overtimeHours: 0, holidayHours: 0 }, clean)
  };
}

function webappSaveMove(request) {
  return webappWithLock_(function () {
    var ss = webappSpreadsheet_();
    var plan = webappPlanMove(webappReadModel_(ss), request || {});
    webappApplyPlan_(ss, plan);
    return { ok: true, message: plan.message, home: webappHomePayload_() };
  });
}

function webappSaveIncome(request) {
  return webappWithLock_(function () {
    var ss = webappSpreadsheet_();
    var plan = webappPlanIncome(webappReadModel_(ss), request || {});
    webappApplyPlan_(ss, plan);
    return { ok: true, message: plan.message, home: webappHomePayload_() };
  });
}

function webappAssign(request) {
  return webappWithLock_(function () {
    var ss = webappSpreadsheet_();
    var plan = webappPlanAssign(webappReadModel_(ss), request || {});
    webappApplyPlan_(ss, plan);
    return { ok: true, message: plan.message, home: webappHomePayload_() };
  });
}

function webappApplyPlan_(ss, plan) {
  webappAssertPlanSafe(plan);
  (plan.clears || []).forEach(function (clear) {
    var sheet = ss.getSheetByName(clear.sheet);
    if (!sheet) throw new Error("Missing tab " + clear.sheet);
    sheet.getRange(clear.row, clear.col).clearContent();
  });
  (plan.sets || []).forEach(function (set) {
    var sheet = ss.getSheetByName(set.sheet);
    if (!sheet) throw new Error("Missing tab " + set.sheet);
    var range = sheet.getRange(set.row, set.col);
    var value = set.value;
    if (value && typeof value === "object" && value.date) {
      var parts = String(value.date).split("-");
      // 17:00 UTC is noon in Detroit (EST or EDT), so the calendar day
      // does not slip when the script host is on UTC.
      range.setValue(new Date(Date.UTC(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]), 17, 0, 0)));
    } else {
      range.setValue(value);
    }
    if (set.col === WEBAPP_COL_AMOUNT || (set.row === WEBAPP_INCOME_ROW && set.col === WEBAPP_INCOME_COL)) {
      range.setNumberFormat("$#,##0.00");
    }
  });
}

function webappReadModel_(ss) {
  var tabs = {};
  ss.getSheets().forEach(function (sheet) {
    var header = sheet.getRange(3, 8).getValue();
    if (String(header || "").trim() !== "Date") return;
    tabs[sheet.getName()] = { cells: webappReadTabCells_(sheet) };
  });
  var goals = webappReadGoals_(ss);
  return {
    weeks: webappReadWeeks_(ss),
    tabs: tabs,
    goals: goals.goals,
    goalSummary: goals.summary,
    subscriptionsMonthly: webappReadSubscriptions_(ss)
  };
}

function webappReadWeeks_(ss) {
  var sheet = ss.getSheetByName("Weeks");
  if (!sheet) return [];
  var last = sheet.getLastRow();
  if (last < 2) return [];
  var values = sheet.getRange(2, 1, last - 1, 3).getValues();
  var weeks = [];
  values.forEach(function (row) {
    var start = webappToIso_(row[0]);
    var end = webappToIso_(row[1]);
    var name = String(row[2] || "").trim();
    if (!start || !end || !name) return;
    weeks.push({ start: start, end: end, name: name });
  });
  return weeks;
}

function webappReadTabCells_(sheet) {
  var cells = {};
  var summary = sheet.getRange(4, 2, 70, 2).getValues();
  summary.forEach(function (row, index) {
    var sheetRow = 4 + index;
    webappStoreCell_(cells, webappA1(sheetRow, 2), row[0]);
    webappStoreCell_(cells, webappA1(sheetRow, 3), row[1]);
  });
  var log = sheet.getRange(WEBAPP_LOG_FIRST_ROW, WEBAPP_COL_DATE, WEBAPP_LOG_LAST_ROW - WEBAPP_LOG_FIRST_ROW + 1, 7).getValues();
  log.forEach(function (row, index) {
    var sheetRow = WEBAPP_LOG_FIRST_ROW + index;
    var col;
    for (col = 0; col < 7; col++) {
      var value = row[col];
      if (col === 0) value = webappToIso_(value) || value;
      webappStoreCell_(cells, webappA1(sheetRow, WEBAPP_COL_DATE + col), value);
    }
  });
  return cells;
}

function webappStoreCell_(cells, a1, value) {
  if (value == null || value === "") return;
  cells[a1] = value;
}

function webappReadGoals_(ss) {
  var empty = { goals: [], summary: { total: null, unassigned: null, earmarked: null } };
  var sheet = ss.getSheetByName("Savings Goals");
  if (!sheet) return empty;
  var summaryRow = sheet.getRange(4, 2, 1, 5).getValues()[0];
  var summary = {
    total: webappNum(summaryRow[0]),
    earmarked: webappNum(summaryRow[2]),
    unassigned: webappNum(summaryRow[4])
  };
  if (typeof summaryRow[0] === "string" && summaryRow[0].charAt(0) === "=") summary.total = null;
  if (typeof summaryRow[2] === "string" && summaryRow[2].charAt(0) === "=") summary.earmarked = null;
  if (typeof summaryRow[4] === "string" && summaryRow[4].charAt(0) === "=") summary.unassigned = null;
  var grid = sheet.getRange(9, 1, 12, 6).getValues();
  var goals = [];
  grid.forEach(function (row) {
    var name = String(row[0] || "").trim();
    if (!name) return;
    var target = webappNum(row[3]);
    var savedRaw = row[5];
    var saved = (typeof savedRaw === "string" && savedRaw.charAt(0) === "=") ? null : webappNum(savedRaw);
    goals.push({ name: name, target: target, saved: saved });
  });
  return { goals: goals, summary: summary };
}

function webappReadSubscriptions_(ss) {
  var sheet = ss.getSheetByName("Logged Subscriptions");
  if (!sheet) return 0;
  var values = sheet.getRange(2, 2, 24, 1).getValues();
  var byRow = {};
  values.forEach(function (row, index) {
    byRow[index + 2] = row[0];
  });
  var formula = "";
  try { formula = sheet.getRange(20, 2).getFormula(); } catch (err) { formula = ""; }
  return webappSubscriptionsMonthly(byRow, formula);
}
