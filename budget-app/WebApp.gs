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

function webappToIso_(value, tz) {
  if (Object.prototype.toString.call(value) === "[object Date]" && !isNaN(value.getTime())) {
    return Utilities.formatDate(value, tz || webappTimeZone_(), "yyyy-MM-dd");
  }
  if (typeof value === "number" && value > 20000 && value < 80000) return webappSerialToIso_(value);
  return webappIsoDate(value);
}

function webappWithLock_(fn) {
  var lock = null;
  try {
    if (typeof LockService !== "undefined" && LockService.getScriptLock) lock = LockService.getScriptLock();
  } catch (err) {
    lock = null;
  }
  if (lock) {
    try {
      lock.waitLock(15000);
    } catch (err) {
      throw new Error("The sheet is busy. Wait a few seconds and try again.");
    }
  }
  try {
    return fn();
  } finally {
    if (lock) {
      try { lock.releaseLock(); } catch (err) {}
    }
  }
}

var WEBAPP_CACHE_DASH = "webapp-dash-v4";
var WEBAPP_CACHE_HIST = "webapp-hist-v3";
var WEBAPP_CACHE_SECONDS = 21600;
var WEBAPP_CACHE_GEN_KEY = "WEBAPP_CACHE_GEN";

function webappCacheGen_() {
  try {
    return PropertiesService.getScriptProperties().getProperty(WEBAPP_CACHE_GEN_KEY) || "0";
  } catch (err) {
    return "0";
  }
}

/** Bump after a write or a sheet edit so the next load cannot reuse a stale model. */
function webappCacheBump_() {
  try {
    var props = PropertiesService.getScriptProperties();
    var next = String(Number(props.getProperty(WEBAPP_CACHE_GEN_KEY) || "0") + 1);
    props.setProperty(WEBAPP_CACHE_GEN_KEY, next);
  } catch (err) {}
  try {
    if (typeof CacheService !== "undefined") {
      var cache = CacheService.getScriptCache();
      cache.remove(WEBAPP_CACHE_DASH);
      cache.remove("webapp-dash-v3");
      cache.remove(WEBAPP_CACHE_HIST);
      cache.remove("webapp-model-v1");
    }
  } catch (err) {}
}

function webappCacheRead_(key, gen) {
  try {
    if (typeof CacheService === "undefined") return null;
    var raw = CacheService.getScriptCache().get(key);
    if (!raw) return null;
    var parsed = JSON.parse(raw);
    if (!parsed || parsed.gen !== gen || !parsed.payload) return null;
    return parsed.payload;
  } catch (err) {
    return null;
  }
}

function webappCacheWrite_(key, gen, payload) {
  try {
    if (typeof CacheService === "undefined") return;
    var raw = JSON.stringify({ gen: gen, payload: payload });
    if (raw.length > 90000) return;
    CacheService.getScriptCache().put(key, raw, WEBAPP_CACHE_SECONDS);
  } catch (err) {}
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

function webappTimeZone_() {
  if (webappTimeZone_.cached) return webappTimeZone_.cached;
  var tz = "America/Detroit";
  try {
    tz = Session.getScriptTimeZone() || tz;
  } catch (err) {}
  webappTimeZone_.cached = tz;
  return tz;
}

function webappKnownNonLog_(name) {
  return name === "Weeks" || name === "Savings Goals" || name === "Logged Subscriptions" ||
    name === "ImportLog" || name === "Summary" || name === "Investments and Debts" ||
    name === "Form Responses 1" || name === "Error Log Information";
}

function webappLogCandidate_(name) {
  return / - [12]$/.test(name) || /july/i.test(name);
}

function webappQuoteSheet_(name) {
  return "'" + String(name).replace(/'/g, "''") + "'";
}

function webappSerialToIso_(serial) {
  if (typeof serial !== "number" || !isFinite(serial)) return "";
  var ms = Math.round((serial - 25569) * 86400 * 1000);
  try {
    return Utilities.formatDate(new Date(ms), "UTC", "yyyy-MM-dd");
  } catch (err) {
    return "";
  }
}

function webappGetHome(options) {
  var opts = options || {};
  if (opts.full) {
    var full = webappHomeFromModel_(webappReadModel_(webappSpreadsheet_()));
    full.partial = false;
    full.historyPending = false;
    return full;
  }
  var fresh = !!opts.fresh;
  var gen = webappCacheGen_();
  if (!fresh) {
    var cached = webappCacheRead_(WEBAPP_CACHE_DASH, gen);
    if (cached) {
      cached.settings = webappLoadSettings_();
      return cached;
    }
  }
  var model = webappReadDashboard_(webappSpreadsheet_());
  var home = webappHomeFromModel_(model);
  home.partial = true;
  home.historyPending = true;
  home.loadedSheets = model.loadedSheets || [];
  if (webappCacheGen_() === gen) webappCacheWrite_(WEBAPP_CACHE_DASH, gen, webappCacheBody_(home));
  return home;
}

function webappGetHistory(options) {
  var fresh = options && options.fresh;
  var gen = webappCacheGen_();
  if (!fresh) {
    var cached = webappCacheRead_(WEBAPP_CACHE_HIST, gen);
    if (cached) return cached;
  }
  var history = webappBuildHistory_(webappSpreadsheet_());
  if (webappCacheGen_() === gen) webappCacheWrite_(WEBAPP_CACHE_HIST, gen, history);
  return history;
}

function webappCacheBody_(home) {
  var copy = {};
  Object.keys(home).forEach(function (key) {
    if (key !== "settings") copy[key] = home[key];
  });
  return copy;
}

function webappHomeFromModel_(model) {
  var home = webappBuildHome(model, webappTodayIso_());
  home.settings = webappLoadSettings_();
  if (model.partial) {
    home.partial = true;
    home.historyPending = true;
    home.loadedSheets = model.loadedSheets || [];
  }
  return home;
}

function webappSaveSettings(settings) {
  var clean = webappNormalizePaySettings(settings);
  PropertiesService.getScriptProperties().setProperty(WEBAPP_SETTINGS_KEY, JSON.stringify(clean));
  return {
    settings: clean,
    sample: webappPredictPaycheck({ regularHours: 80, overtimeHours: 8, phone: true }, clean)
  };
}

function webappCommit_(request, planFn) {
  return webappWithLock_(function () {
    webappCacheBump_();
    var gen = webappCacheGen_();
    var ss = webappSpreadsheet_();
    var model = webappReadForWrite_(ss, request);
    var plan = planFn(model, request || {});
    webappApplyPlan_(ss, plan);
    webappApplyPlanToModel(model, plan);
    webappInvalidateCalculated_(model, plan);
    webappNudgeGoals_(model, plan);
    // A sheet edit during this save bumps the generation again. Don't cache
    // the snapshot we read before that edit.
    var home = webappHomeFromModel_(model);
    if (webappCacheGen_() === gen) webappCacheWrite_(WEBAPP_CACHE_DASH, gen, webappCacheBody_(home));
    return { ok: true, message: plan.message, home: home };
  });
}

function webappSaveMove(request) {
  return webappCommit_(request, webappPlanMove);
}

function webappSaveIncome(request) {
  return webappCommit_(request, webappPlanIncome);
}

function webappAssign(request) {
  return webappCommit_(request, webappPlanAssign);
}

function webappWriteValue_(value) {
  if (value && typeof value === "object" && value.date) {
    var parts = String(value.date).split("-");
    // 17:00 UTC is noon in Detroit (EST or EDT), so the calendar day
    // does not slip when the script host is on UTC.
    return new Date(Date.UTC(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]), 17, 0, 0));
  }
  return value;
}

function webappApplyPlan_(ss, plan) {
  webappAssertPlanSafe(plan);
  var bySheet = {};
  function bucket(name) {
    if (!bySheet[name]) bySheet[name] = { sets: [], clears: [] };
    return bySheet[name];
  }
  (plan.clears || []).forEach(function (clear) { bucket(clear.sheet).clears.push(clear); });
  (plan.sets || []).forEach(function (set) { bucket(set.sheet).sets.push(set); });
  Object.keys(bySheet).forEach(function (name) {
    var sheet = ss.getSheetByName(name);
    if (!sheet) throw new Error("Missing tab " + name);
    webappWriteSheetOps_(sheet, bySheet[name]);
  });
}

function webappWriteSheetOps_(sheet, ops) {
  var byRow = {};
  ops.sets.forEach(function (set) {
    if (!byRow[set.row]) byRow[set.row] = {};
    byRow[set.row][set.col] = set.value;
  });
  var rows = Object.keys(byRow).map(Number).sort(function (a, b) { return a - b; });
  var index = 0;
  while (index < rows.length) {
    var row = rows[index];
    var cols = byRow[row];
    if (webappRowIsFullLog_(cols)) {
      var end = row;
      var next = index + 1;
      while (next < rows.length && rows[next] === end + 1 && webappRowIsFullLog_(byRow[rows[next]])) {
        end = rows[next];
        next++;
      }
      var height = end - row + 1;
      var grid = [];
      var r;
      for (r = row; r <= end; r++) {
        var line = [];
        var col;
        for (col = WEBAPP_COL_DATE; col <= WEBAPP_COL_FOR; col++) line.push(webappWriteValue_(byRow[r][col]));
        grid.push(line);
      }
      sheet.getRange(row, WEBAPP_COL_DATE, height, 7).setValues(grid);
      sheet.getRange(row, WEBAPP_COL_AMOUNT, height, 1).setNumberFormat("$#,##0.00");
      index = next;
      continue;
    }
    Object.keys(cols).forEach(function (colKey) {
      var col = Number(colKey);
      var range = sheet.getRange(row, col);
      range.setValue(webappWriteValue_(cols[col]));
      if (col === WEBAPP_COL_AMOUNT || (row === WEBAPP_INCOME_ROW && col === WEBAPP_INCOME_COL)) {
        range.setNumberFormat("$#,##0.00");
      }
    });
    index++;
  }
  if (ops.clears.length) {
    ops.clears.forEach(function (clear) {
      sheet.getRange(clear.row, clear.col).clearContent();
    });
  }
}

function webappRowIsFullLog_(cols) {
  var keys = Object.keys(cols);
  if (keys.length !== 7) return false;
  return keys.every(function (key) {
    var col = Number(key);
    return col >= WEBAPP_COL_DATE && col <= WEBAPP_COL_FOR;
  });
}

// Formula outputs the phone screen prefers when they are already numbers.
// After a write those numbers are stale, so drop them and let the pure
// math rebuild envelopes and checking from the log. B4:B8 and B62 stay:
// those are typed balances and the start-balance override.
var WEBAPP_FORMULA_CELLS = [
  "B11", "B12", "B13", "B14", "B15", "B16",
  "B61", "B63", "B64", "B65", "B66", "B67", "B68", "B69", "B70", "B71", "B72", "B73"
];

function webappSavingsDelta_(plan) {
  var rows = {};
  (plan.sets || []).forEach(function (set) {
    var key = set.sheet + ":" + set.row;
    if (!rows[key]) rows[key] = {};
    if (set.col === WEBAPP_COL_AMOUNT) rows[key].amount = set.value;
    if (set.col === WEBAPP_COL_TYPE) rows[key].type = set.value;
    if (set.col === WEBAPP_COL_FOR) rows[key].goal = set.value || "";
  });
  var byGoal = {};
  var total = 0;
  Object.keys(rows).forEach(function (key) {
    var row = rows[key];
    if (row.type !== "Savings Transfer" || row.amount == null) return;
    var amount = Number(row.amount) || 0;
    var goal = row.goal || "";
    byGoal[goal] = (byGoal[goal] || 0) + amount;
    total += amount;
  });
  return { byGoal: byGoal, total: total };
}

function webappNudgeGoals_(model, plan) {
  if (!model || !model.partial) return;
  var delta = webappSavingsDelta_(plan);
  if (!delta.total) return;
  (model.goals || []).forEach(function (goal) {
    var add = delta.byGoal[goal.name];
    if (!add || goal.saved == null) return;
    var next = webappRound2(goal.saved + add);
    var target = webappNum(goal.target);
    if (target > 0) next = webappRound2(Math.min(target, next));
    goal.saved = next;
  });
  if (!model.goalSummary) return;
  if (model.goalSummary.total != null) {
    model.goalSummary.total = webappRound2(model.goalSummary.total + delta.total);
  }
  model.goalSummary.unassigned = null;
  model.goalSummary.earmarked = null;
}

function webappPlanTouchesSavings_(plan) {
  var hit = false;
  (plan.sets || []).forEach(function (set) {
    if (set.col === WEBAPP_COL_TYPE && set.value === "Savings Transfer") hit = true;
    if (set.col === WEBAPP_COL_FOR && set.value) hit = true;
  });
  (plan.clears || []).forEach(function (clear) {
    if (clear.col === WEBAPP_COL_FOR) hit = true;
  });
  return hit;
}

function webappInvalidateCalculated_(model, plan) {
  // A dashboard read does not have every week. Dropping B13 and the money-flow
  // block would replace the sheet's totals with a sum of only the loaded tabs.
  // Those cells stay. Living Life, Stuff I Want, and spent are this week's log,
  // which is loaded, so those can be recomputed.
  var drop = model.partial
    ? ["B11", "B12", "B14", "B15", "B16"]
    : WEBAPP_FORMULA_CELLS;
  Object.keys(model.tabs || {}).forEach(function (name) {
    var cells = model.tabs[name].cells;
    if (!cells) return;
    drop.forEach(function (a1) { delete cells[a1]; });
  });
  if (model.partial || !webappPlanTouchesSavings_(plan)) return;
  (model.goals || []).forEach(function (goal) { goal.saved = null; });
  if (model.goalSummary) {
    model.goalSummary.total = null;
    model.goalSummary.unassigned = null;
    model.goalSummary.earmarked = null;
  }
}

function webappSheetMap_(ss) {
  var map = {};
  ss.getSheets().forEach(function (sheet) { map[sheet.getName()] = sheet; });
  return map;
}

function webappCanBatch_() {
  return typeof Sheets !== "undefined" && Sheets.Spreadsheets && Sheets.Spreadsheets.Values;
}

/** Sheets batchGet, in small chunks so a long range list cannot fail the whole read. */
function webappBatchGet_(ss, ranges) {
  if (!webappCanBatch_() || !ranges || !ranges.length) return null;
  var out = [];
  var size = 8;
  var offset;
  for (offset = 0; offset < ranges.length; offset += size) {
    var slice = ranges.slice(offset, offset + size);
    var response;
    try {
      response = Sheets.Spreadsheets.Values.batchGet(ss.getId(), {
        ranges: slice,
        valueRenderOption: "UNFORMATTED_VALUE",
        dateTimeRenderOption: "SERIAL_NUMBER"
      });
    } catch (err) {
      return null;
    }
    var values = (response && response.valueRanges) || [];
    if (values.length !== slice.length) return null;
    out = out.concat(values);
  }
  return out;
}

function webappReadTabCellsFromSheet_(sheet, tz) {
  var cells = {};
  webappStoreSummary_(cells, sheet.getRange(4, 2, 70, 2).getValues());
  var logRows = WEBAPP_LOG_LAST_ROW - WEBAPP_LOG_FIRST_ROW + 1;
  webappStoreLog_(cells, sheet.getRange(WEBAPP_LOG_FIRST_ROW, WEBAPP_COL_DATE, logRows, 7).getValues(), tz);
  return cells;
}

function webappReadGoalsFast_(ss) {
  var empty = { goals: [], summary: { total: null, unassigned: null, earmarked: null } };
  var sheet = ss.getSheetByName("Savings Goals");
  if (!sheet) return empty;
  return webappGoalsFromGrid_(sheet.getRange(4, 1, 17, 6).getValues());
}

/**
 * Current pay-period tabs, goal totals, and the last few weeks' spent cells.
 * Older logs wait for webappGetHistory. That is the difference between a
 * couple of reads and walking every weekly tab before the first paint.
 */
function webappReadDashboard_(ss) {
  var tz = webappTimeZone_();
  var byName = webappSheetMap_(ss);
  var sheetNames = {};
  Object.keys(byName).forEach(function (name) { sheetNames[name] = true; });
  var weeks = webappReadWeeks_(ss, tz);
  var week = webappFindWeek(weeks, webappTodayIso_());
  if (!week) {
    var existing = weeks.filter(function (item) { return sheetNames[item.name]; });
    week = existing.length ? existing[existing.length - 1] : null;
  }
  var loaded = [];
  if (week) {
    webappPairNames(week.name).forEach(function (name) {
      if (sheetNames[name] && loaded.indexOf(name) === -1) loaded.push(name);
    });
  }
  var trendNames = [];
  if (week) {
    var index = -1;
    var i;
    for (i = 0; i < weeks.length; i++) if (weeks[i].name === week.name) index = i;
    var start = Math.max(0, index - 7);
    for (i = start; i < index; i++) {
      var name = weeks[i].name;
      if (!sheetNames[name] || loaded.indexOf(name) !== -1) continue;
      trendNames.push(name);
    }
  }
  var packed = webappDashboardBatch_(ss, tz, loaded, trendNames);
  var tabs = {};
  var spentBySheet = {};
  var goals;
  var subs;
  if (packed) {
    tabs = packed.tabs;
    spentBySheet = packed.spentBySheet;
    goals = packed.goals;
    subs = packed.subscriptionsMonthly;
  } else {
    loaded.forEach(function (name) {
      tabs[name] = { cells: webappReadTabCellsFromSheet_(byName[name], tz) };
    });
    trendNames.forEach(function (name) {
      var spent = webappPlainNumber_(byName[name].getRange(15, 2).getValue());
      if (spent != null) spentBySheet[name] = spent;
    });
    goals = webappReadGoalsFast_(ss);
    subs = webappReadSubscriptions_(ss);
  }
  return {
    weeks: weeks,
    tabs: tabs,
    goals: goals.goals,
    goalSummary: goals.summary,
    subscriptionsMonthly: subs,
    spentBySheet: spentBySheet,
    sheetNames: sheetNames,
    loadedSheets: loaded,
    partial: true
  };
}

function webappDashboardBatch_(ss, tz, loaded, trendNames) {
  if (!webappCanBatch_()) return null;
  var ranges = ["'Savings Goals'!A4:F20", "'Logged Subscriptions'!B2:B25"];
  var jobs = [
    { kind: "goals", index: 0 },
    { kind: "subs", index: 1 }
  ];
  loaded.forEach(function (name) {
    var quoted = webappQuoteSheet_(name);
    jobs.push({ kind: "summary", name: name, index: ranges.length });
    ranges.push(quoted + "!B4:C73");
    jobs.push({ kind: "log", name: name, index: ranges.length });
    ranges.push(quoted + "!H4:N212");
  });
  trendNames.forEach(function (name) {
    jobs.push({ kind: "spent", name: name, index: ranges.length });
    ranges.push(webappQuoteSheet_(name) + "!B15");
  });
  var values = webappBatchGet_(ss, ranges);
  if (!values) return null;
  function grid(index) {
    var block = values[index];
    return (block && block.values) || [];
  }
  var tabs = {};
  var spentBySheet = {};
  jobs.forEach(function (job) {
    if (job.kind === "summary") {
      if (!tabs[job.name]) tabs[job.name] = { cells: {} };
      webappStoreSummary_(tabs[job.name].cells, grid(job.index));
    } else if (job.kind === "log") {
      if (!tabs[job.name]) tabs[job.name] = { cells: {} };
      webappStoreLog_(tabs[job.name].cells, grid(job.index), tz);
    } else if (job.kind === "spent") {
      var row = grid(job.index);
      var spent = webappPlainNumber_(row[0] && row[0][0]);
      if (spent != null) spentBySheet[job.name] = spent;
    }
  });
  return {
    tabs: tabs,
    spentBySheet: spentBySheet,
    goals: webappGoalsFromGrid_(grid(0)),
    subscriptionsMonthly: webappSubscriptionsMonthly(webappColumnMap_(grid(1), 2), "")
  };
}

function webappPlainNumber_(value) {
  if (typeof value === "string" && value.charAt(0) === "=") return null;
  return webappNum(value);
}

function webappReadForWrite_(ss, request) {
  var model = webappReadDashboard_(ss);
  var req = request || {};
  var extra = [];
  function add(name) {
    if (!name || !model.sheetNames[name] || model.tabs[name]) return;
    if (extra.indexOf(name) === -1) extra.push(name);
  }
  if (req.sheet) add(String(req.sheet));
  if (req.date) {
    var week = webappFindWeek(model.weeks, String(req.date).slice(0, 10));
    if (week) webappPairNames(week.name).forEach(add);
  }
  if (!extra.length) return model;
  var tz = webappTimeZone_();
  var byName = webappSheetMap_(ss);
  extra.forEach(function (name) {
    if (!byName[name]) return;
    model.tabs[name] = { cells: webappReadTabCellsFromSheet_(byName[name], tz) };
    model.loadedSheets.push(name);
  });
  return model;
}

function webappBuildHistory_(ss) {
  var tz = webappTimeZone_();
  var names = [];
  ss.getSheets().forEach(function (sheet) {
    if (webappLogCandidate_(sheet.getName())) names.push(sheet.getName());
  });
  var tabs = webappReadLogTabs_(ss, tz, names);
  var model = { tabs: tabs };
  return {
    purchases: webappPurchases(model),
    sort: webappUncategorized(model)
  };
}

function webappReadLogTabs_(ss, tz, names) {
  var tabs = {};
  var ranges = names.map(function (name) { return webappQuoteSheet_(name) + "!H3:N212"; });
  var values = names.length ? webappBatchGet_(ss, ranges) : [];
  if (values && values.length === names.length) {
    names.forEach(function (name, index) {
      var grid = (values[index] && values[index].values) || [];
      if (String((grid[0] && grid[0][0]) || "").trim() !== "Date") return;
      var cells = {};
      webappStoreLog_(cells, grid.slice(1), tz);
      tabs[name] = { cells: cells };
    });
    return tabs;
  }
  var byName = webappSheetMap_(ss);
  names.forEach(function (name) {
    var sheet = byName[name];
    if (!sheet) return;
    var height = WEBAPP_LOG_LAST_ROW - 3 + 1;
    var block = sheet.getRange(3, 8, height, 7).getValues();
    if (String(block[0][0] || "").trim() !== "Date") return;
    var cells = {};
    webappStoreLog_(cells, block.slice(1), tz);
    tabs[name] = { cells: cells };
  });
  return tabs;
}

function webappReadModel_(ss) {
  var tz = webappTimeZone_();
  var batched = webappReadModelBatch_(ss, tz);
  if (batched) return batched;
  return webappReadModelSheets_(ss, tz);
}

function webappReadModelSheets_(ss, tz) {
  var tabs = {};
  ss.getSheets().forEach(function (sheet) {
    var name = sheet.getName();
    if (webappKnownNonLog_(name)) return;
    if (!webappLogCandidate_(name)) {
      var probe = String(sheet.getRange(3, 8).getValue() || "").trim();
      if (probe !== "Date") return;
    }
    var block = sheet.getRange(3, 8, WEBAPP_LOG_LAST_ROW - 3 + 1, 7).getValues();
    if (String(block[0][0] || "").trim() !== "Date") return;
    var cells = {};
    var summary = sheet.getRange(4, 2, 70, 2).getValues();
    webappStoreSummary_(cells, summary);
    webappStoreLog_(cells, block.slice(1), tz);
    tabs[name] = { cells: cells };
  });
  var goals = webappReadGoals_(ss);
  return {
    weeks: webappReadWeeks_(ss, tz),
    tabs: tabs,
    goals: goals.goals,
    goalSummary: goals.summary,
    subscriptionsMonthly: webappReadSubscriptions_(ss)
  };
}

function webappReadModelBatch_(ss, tz) {
  if (typeof Sheets === "undefined" || !Sheets.Spreadsheets || !Sheets.Spreadsheets.Values) return null;
  var names = ss.getSheets().map(function (sheet) { return sheet.getName(); });
  var ranges = ["Weeks!A2:C200", "'Savings Goals'!A4:F20", "'Logged Subscriptions'!B2:B25"];
  var jobs = [];
  names.forEach(function (name) {
    if (webappKnownNonLog_(name)) return;
    var quoted = webappQuoteSheet_(name);
    if (webappLogCandidate_(name)) {
      jobs.push({ name: name, kind: "header", index: ranges.length });
      ranges.push(quoted + "!H3");
      jobs.push({ name: name, kind: "summary", index: ranges.length });
      ranges.push(quoted + "!B4:C73");
      jobs.push({ name: name, kind: "log", index: ranges.length });
      ranges.push(quoted + "!H4:N212");
    } else {
      jobs.push({ name: name, kind: "probe", index: ranges.length });
      ranges.push(quoted + "!H3");
    }
  });
  var response;
  try {
    response = Sheets.Spreadsheets.Values.batchGet(ss.getId(), {
      ranges: ranges,
      valueRenderOption: "UNFORMATTED_VALUE",
      dateTimeRenderOption: "SERIAL_NUMBER"
    });
  } catch (err) {
    return null;
  }
  var values = (response && response.valueRanges) || [];
  if (values.length !== ranges.length) return null;
  function grid(index) {
    var block = values[index];
    return (block && block.values) || [];
  }
  var tabs = {};
  var pending = [];
  jobs.forEach(function (job) {
    if (job.kind === "probe") {
      var header = grid(job.index);
      var text = header[0] && header[0][0];
      if (String(text || "").trim() === "Date") pending.push(job.name);
      return;
    }
    if (!tabs[job.name]) tabs[job.name] = { cells: {}, header: "" };
    if (job.kind === "header") {
      var head = grid(job.index);
      tabs[job.name].header = head[0] ? String(head[0][0] || "").trim() : "";
    } else if (job.kind === "summary") {
      webappStoreSummary_(tabs[job.name].cells, grid(job.index));
    } else if (job.kind === "log") {
      webappStoreLog_(tabs[job.name].cells, grid(job.index), tz);
    }
  });
  Object.keys(tabs).forEach(function (name) {
    if (tabs[name].header !== "Date") delete tabs[name];
    else delete tabs[name].header;
  });
  if (pending.length) {
    var extraRanges = [];
    pending.forEach(function (name) {
      var quoted = webappQuoteSheet_(name);
      extraRanges.push(quoted + "!B4:C73");
      extraRanges.push(quoted + "!H4:N212");
    });
    try {
      var extra = Sheets.Spreadsheets.Values.batchGet(ss.getId(), {
        ranges: extraRanges,
        valueRenderOption: "UNFORMATTED_VALUE",
        dateTimeRenderOption: "SERIAL_NUMBER"
      });
      var extraValues = (extra && extra.valueRanges) || [];
      pending.forEach(function (name, i) {
        var cells = {};
        webappStoreSummary_(cells, (extraValues[i * 2] && extraValues[i * 2].values) || []);
        webappStoreLog_(cells, (extraValues[i * 2 + 1] && extraValues[i * 2 + 1].values) || [], tz);
        tabs[name] = { cells: cells };
      });
    } catch (err) {
      return null;
    }
  }
  var weeks = webappWeeksFromGrid_(grid(0), tz);
  var goals = webappGoalsFromGrid_(grid(1));
  return {
    weeks: weeks,
    tabs: tabs,
    goals: goals.goals,
    goalSummary: goals.summary,
    subscriptionsMonthly: webappSubscriptionsMonthly(webappColumnMap_(grid(2), 2), "")
  };
}

function webappColumnMap_(rows, startRow) {
  var map = {};
  rows.forEach(function (row, index) {
    map[startRow + index] = row[0];
  });
  return map;
}

function webappStoreSummary_(cells, summary) {
  summary.forEach(function (row, index) {
    var sheetRow = 4 + index;
    if (sheetRow > 73) return;
    webappStoreCell_(cells, webappA1(sheetRow, 2), row[0]);
    webappStoreCell_(cells, webappA1(sheetRow, 3), row[1]);
  });
}

function webappStoreLog_(cells, log, tz) {
  log.forEach(function (row, index) {
    var sheetRow = WEBAPP_LOG_FIRST_ROW + index;
    if (sheetRow > WEBAPP_LOG_LAST_ROW) return;
    var col;
    for (col = 0; col < 7 && col < row.length; col++) {
      var value = row[col];
      if (col === 0) value = webappToIso_(value, tz) || value;
      webappStoreCell_(cells, webappA1(sheetRow, WEBAPP_COL_DATE + col), value);
    }
  });
}

function webappReadWeeks_(ss, tz) {
  var sheet = ss.getSheetByName("Weeks");
  if (!sheet) return [];
  var last = sheet.getLastRow();
  if (last < 2) return [];
  return webappWeeksFromGrid_(sheet.getRange(2, 1, last - 1, 3).getValues(), tz || webappTimeZone_());
}

function webappWeeksFromGrid_(values, tz) {
  var weeks = [];
  (values || []).forEach(function (row) {
    var start = webappToIso_(row[0], tz);
    var end = webappToIso_(row[1], tz);
    var name = String(row[2] || "").trim();
    if (!start || !end || !name) return;
    weeks.push({ start: start, end: end, name: name });
  });
  return weeks;
}

function webappStoreCell_(cells, a1, value) {
  if (value == null || value === "") return;
  cells[a1] = value;
}

function webappGoalNumber_(value) {
  if (typeof value === "string" && value.charAt(0) === "=") return null;
  return webappNum(value);
}

/** Rows from Savings Goals!A4:F20. Row 4 is the totals. Goals are rows 9–20. */
function webappGoalsFromGrid_(rows) {
  var empty = { goals: [], summary: { total: null, unassigned: null, earmarked: null } };
  if (!rows || !rows.length) return empty;
  var summaryRow = rows[0] || [];
  var summary = {
    total: webappGoalNumber_(summaryRow[1]),
    earmarked: webappGoalNumber_(summaryRow[3]),
    unassigned: webappGoalNumber_(summaryRow[5])
  };
  var goals = [];
  var index;
  for (index = 5; index < rows.length && index < 17; index++) {
    var row = rows[index] || [];
    var name = String(row[0] || "").trim();
    if (!name) continue;
    goals.push({
      name: name,
      target: webappNum(row[3]),
      saved: webappGoalNumber_(row[5])
    });
  }
  return { goals: goals, summary: summary };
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
