/**
 * Pure budget logic for the Weekly Budgets web app.
 * No SpreadsheetApp calls. The same file is embedded in WebAppClient.html
 * so the paycheck predictor can update instantly on the phone.
 *
 * Sheet layout this file follows (do not invent a second one):
 * - Weekly log is H4:N212. H date, I merchant, J amount, K type, L notes,
 *   M from (Bank/Discover), N for (savings goal). Blank N means Unassigned.
 * - The full paycheck sits in C21 on BOTH tabs of a pair ("Nov 27 - 1" and
 *   "Nov 27 - 2"). B11, B12, and B13 are envelope formulas. Never write them.
 * - Rows are never deleted. A correction clears the For cell or overwrites
 *   the type cell.
 */

var WEBAPP_LOG_FIRST_ROW = 4;
var WEBAPP_LOG_LAST_ROW = 212;
var WEBAPP_COL_DATE = 8;
var WEBAPP_COL_MERCHANT = 9;
var WEBAPP_COL_AMOUNT = 10;
var WEBAPP_COL_TYPE = 11;
var WEBAPP_COL_NOTES = 12;
var WEBAPP_COL_FROM = 13;
var WEBAPP_COL_FOR = 14;
var WEBAPP_INCOME_ROW = 21;
var WEBAPP_INCOME_COL = 3;

var WEBAPP_SPEND_EXCLUDED = {
  "CD Transfer": true,
  "Savings Transfer": true,
  "Credit Card Payment": true,
  "Financing": true,
  "Account Transfer": true
};

var WEBAPP_OTHER_FLOW_EXCLUDED = {
  "Essentials": true,
  "Living Life": true,
  "Stuff I Want": true,
  "Savings Transfer": true,
  "CD Transfer": true,
  "Credit Card Payment": true,
  "Account Transfer": true
};

var WEBAPP_DISCOVER_EXCLUDED = {
  "Savings Transfer": true,
  "CD Transfer": true,
  "Credit Card Payment": true,
  "Account Transfer": true
};

// 2026 Pub 15-T, Worksheet 1A, Percentage Method for Automated Payroll
// Systems. Single or Married Filing Separately, standard schedule
// (W-4 Step 2 box NOT checked). Column A is "over", C is the base tax.
var WEBAPP_FED_STANDARD_SINGLE = [
  { atLeast: 0, lessThan: 7500, base: 0, rate: 0, over: 0 },
  { atLeast: 7500, lessThan: 19900, base: 0, rate: 0.10, over: 7500 },
  { atLeast: 19900, lessThan: 57900, base: 1240, rate: 0.12, over: 19900 },
  { atLeast: 57900, lessThan: 113200, base: 5800, rate: 0.22, over: 57900 },
  { atLeast: 113200, lessThan: 209275, base: 17966, rate: 0.24, over: 113200 },
  { atLeast: 209275, lessThan: 263725, base: 41024, rate: 0.32, over: 209275 },
  { atLeast: 263725, lessThan: 648100, base: 58448, rate: 0.35, over: 263725 },
  { atLeast: 648100, lessThan: Infinity, base: 192979.25, rate: 0.37, over: 648100 }
];

// Same publication, Step 2 checkbox schedule, Single.
var WEBAPP_FED_STEP2_SINGLE = [
  { atLeast: 0, lessThan: 8050, base: 0, rate: 0, over: 0 },
  { atLeast: 8050, lessThan: 14250, base: 0, rate: 0.10, over: 8050 },
  { atLeast: 14250, lessThan: 33250, base: 620, rate: 0.12, over: 14250 },
  { atLeast: 33250, lessThan: 60900, base: 2900, rate: 0.22, over: 33250 },
  { atLeast: 60900, lessThan: 108938, base: 8983, rate: 0.24, over: 60900 },
  { atLeast: 108938, lessThan: 136163, base: 20512, rate: 0.32, over: 108938 },
  { atLeast: 136163, lessThan: 328350, base: 29224, rate: 0.35, over: 136163 },
  { atLeast: 328350, lessThan: Infinity, base: 96489.63, rate: 0.37, over: 328350 }
];

function webappRound2(n) {
  var x = Number(n);
  if (!isFinite(x)) return 0;
  return Math.round(x * 100) / 100;
}

function webappNum(value) {
  if (typeof value === "number" && isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "") {
    var n = Number(value.replace(/[$,]/g, ""));
    if (isFinite(n)) return n;
  }
  return null;
}

function webappParseMoney(input) {
  if (typeof input === "number") return input;
  var s = String(input == null ? "" : input).replace(/[$,\s]/g, "");
  if (!s) return NaN;
  var n = Number(s);
  return isFinite(n) ? n : NaN;
}

function webappIsHexId(value) {
  return /^[0-9a-f]{8,}$/i.test(String(value || "").trim());
}

function webappDefaultPaySettings() {
  return {
    hourlyRate: 26.5,
    overtimeMultiplier: 1.5,
    holidayMultiplier: 1,
    // The sheet and the bound script do not store phone, LTO, or GTL.
    // They start at zero until he types the amounts from a pay stub.
    phone: 0,
    lto: 0,
    gtl: 0,
    step2Checked: false,
    otherIncomeAnnual: 0,
    deductionsAnnual: 0,
    creditsAnnual: 0,
    extraWithholding: 0,
    // Worksheet 1A line 1g for single, Step 2 not checked (2026).
    withholdingAdjustment: 8600,
    michiganRate: 0.0425,
    // 2026 Michigan personal exemption. Default 1 (himself).
    michiganExemptionAnnual: 5900,
    michiganExemptions: 1,
    socialSecurityRate: 0.062,
    socialSecurityWageBase: 184500,
    medicareRate: 0.0145,
    additionalMedicareRate: 0.009,
    additionalMedicareThreshold: 200000,
    ytdSocialSecurityWages: 0,
    ytdMedicareWages: 0
  };
}

function webappNormalizePaySettings(raw) {
  var d = webappDefaultPaySettings();
  var src = raw && typeof raw === "object" ? raw : {};
  var out = {};
  Object.keys(d).forEach(function (key) {
    if (key === "step2Checked") {
      out[key] = src[key] === true || src[key] === "true";
      return;
    }
    var n = webappNum(src[key]);
    out[key] = n == null ? d[key] : n;
  });
  if (!(out.hourlyRate > 0) || out.hourlyRate > 500) out.hourlyRate = d.hourlyRate;
  if (!(out.overtimeMultiplier > 0) || out.overtimeMultiplier > 5) out.overtimeMultiplier = d.overtimeMultiplier;
  if (!(out.holidayMultiplier >= 0) || out.holidayMultiplier > 5) out.holidayMultiplier = d.holidayMultiplier;
  if (out.michiganRate < 0 || out.michiganRate > 0.2) out.michiganRate = d.michiganRate;
  if (out.michiganExemptions < 0 || out.michiganExemptions > 20) out.michiganExemptions = d.michiganExemptions;
  if (out.michiganExemptionAnnual < 0) out.michiganExemptionAnnual = d.michiganExemptionAnnual;
  if (out.withholdingAdjustment < 0) out.withholdingAdjustment = d.withholdingAdjustment;
  ["phone", "lto", "gtl", "otherIncomeAnnual", "deductionsAnnual", "creditsAnnual", "extraWithholding", "ytdSocialSecurityWages", "ytdMedicareWages"].forEach(function (key) {
    if (!isFinite(out[key])) out[key] = 0;
  });
  return out;
}

function webappFederalAnnualTax(adjustedAnnual, step2Checked) {
  var table = step2Checked ? WEBAPP_FED_STEP2_SINGLE : WEBAPP_FED_STANDARD_SINGLE;
  var wage = Math.max(0, adjustedAnnual);
  var i;
  for (i = 0; i < table.length; i++) {
    var row = table[i];
    if (wage >= row.atLeast && wage < row.lessThan) {
      return row.base + (wage - row.over) * row.rate;
    }
  }
  return 0;
}

/**
 * mode "whole" = 26 periods (biweekly). mode "half" = 52 periods.
 * Half mode also halves phone, LTO, and GTL. Federal tax is the annual
 * Pub 15-T amount divided by the period count, so a half check with half
 * the hours uses 52 the way the request describes.
 */
function webappPredictPaycheck(input, settings) {
  var cfg = webappNormalizePaySettings(settings);
  var src = input && typeof input === "object" ? input : {};
  var mode = src.mode === "half" ? "half" : "whole";
  var periods = mode === "half" ? 52 : 26;
  var regular = Math.max(0, webappNum(src.regularHours) || 0);
  var overtime = Math.max(0, webappNum(src.overtimeHours) || 0);
  var holiday = Math.max(0, webappNum(src.holidayHours) || 0);
  var gross = webappRound2(
    regular * cfg.hourlyRate +
    overtime * cfg.hourlyRate * cfg.overtimeMultiplier +
    holiday * cfg.hourlyRate * cfg.holidayMultiplier
  );
  var annualWages = gross * periods;
  var line1g = cfg.step2Checked ? 0 : cfg.withholdingAdjustment;
  var adjustedAnnual = Math.max(0, annualWages + cfg.otherIncomeAnnual - cfg.deductionsAnnual - line1g);
  var annualFederal = webappFederalAnnualTax(adjustedAnnual, cfg.step2Checked);
  var tentative = annualFederal / periods;
  var federal = webappRound2(Math.max(0, tentative - cfg.creditsAnnual / periods) + cfg.extraWithholding);

  var ssRoom = cfg.socialSecurityWageBase - cfg.ytdSocialSecurityWages;
  var ssTaxable = Math.max(0, Math.min(gross, ssRoom));
  var socialSecurity = webappRound2(ssTaxable * cfg.socialSecurityRate);
  var medicare = webappRound2(gross * cfg.medicareRate);
  var ytdAfter = cfg.ytdMedicareWages + gross;
  var addBase = Math.max(0, ytdAfter - cfg.additionalMedicareThreshold) - Math.max(0, cfg.ytdMedicareWages - cfg.additionalMedicareThreshold);
  var additionalMedicare = webappRound2(Math.max(0, addBase) * cfg.additionalMedicareRate);
  var fica = webappRound2(socialSecurity + medicare + additionalMedicare);

  var exemption = (cfg.michiganExemptionAnnual * cfg.michiganExemptions) / periods;
  var michigan = webappRound2(Math.max(0, gross - exemption) * cfg.michiganRate);

  var scale = mode === "half" ? 0.5 : 1;
  var phone = webappRound2(cfg.phone * scale);
  var lto = webappRound2(cfg.lto * scale);
  var gtl = webappRound2(cfg.gtl * scale);
  var net = webappRound2(gross - federal - fica - michigan - phone - lto - gtl);

  return {
    mode: mode,
    periods: periods,
    hours: { regular: regular, overtime: overtime, holiday: holiday },
    gross: gross,
    annualWages: webappRound2(annualWages),
    adjustedAnnual: webappRound2(adjustedAnnual),
    annualFederal: webappRound2(annualFederal),
    federal: federal,
    socialSecurity: socialSecurity,
    medicare: medicare,
    additionalMedicare: additionalMedicare,
    fica: fica,
    michigan: michigan,
    phone: phone,
    lto: lto,
    gtl: gtl,
    net: net
  };
}

/**
 * Logged Subscriptions!B25 when the sheet has already calculated it.
 * If B25 is still a formula (local fixture), add the same blocks the sheet
 * adds: B2:B7, B11:B16, and B20:B21. B20 is `=SUM(130*4)` for rent.
 */
function webappSubscriptionsMonthly(bValues, b20Formula) {
  var values = bValues || {};
  var b25 = values[25];
  if (typeof b25 === "number" && isFinite(b25)) return webappRound2(b25);
  function sum(fromRow, toRow) {
    var total = 0;
    var row;
    for (row = fromRow; row <= toRow; row++) {
      var n = webappNum(values[row]);
      if (n != null) total += n;
    }
    return total;
  }
  var rent = webappNum(values[20]);
  if (rent == null) {
    rent = /130\s*\*\s*4/.test(String(b20Formula || values[20] || "")) ? 520 : 0;
  }
  var uscca = webappNum(values[21]) || 0;
  return webappRound2(sum(2, 7) + sum(11, 16) + rent + uscca);
}

function webappPairNames(sheetName) {
  var name = String(sheetName || "").trim();
  var match = name.match(/^(.*)\s-\s([12])$/);
  if (!match) return [name];
  return [match[1] + " - 1", match[1] + " - 2"];
}

function webappFindWeek(weeks, isoDate) {
  var iso = String(isoDate || "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null;
  var i;
  for (i = 0; i < weeks.length; i++) {
    var w = weeks[i];
    if (w.start && w.end && iso >= w.start && iso <= w.end) return w;
  }
  return null;
}

function webappA1(row, col) {
  var n = col;
  var letters = "";
  while (n > 0) {
    var rem = (n - 1) % 26;
    letters = String.fromCharCode(65 + rem) + letters;
    n = Math.floor((n - 1) / 26);
  }
  return letters + row;
}

function webappCell(tab, a1) {
  if (!tab || !tab.cells) return null;
  var value = tab.cells[a1];
  return value == null || value === "" ? null : value;
}

function webappCellNumber(tab, a1) {
  var value = webappCell(tab, a1);
  if (typeof value === "string" && value.charAt(0) === "=") return null;
  return webappNum(value);
}

function webappLogsFromTab(tab, sheetName) {
  var logs = [];
  if (!tab || !tab.cells) return logs;
  var row;
  for (row = WEBAPP_LOG_FIRST_ROW; row <= WEBAPP_LOG_LAST_ROW; row++) {
    var dateRaw = webappCell(tab, webappA1(row, WEBAPP_COL_DATE));
    var merchant = webappCell(tab, webappA1(row, WEBAPP_COL_MERCHANT));
    var amount = webappCellNumber(tab, webappA1(row, WEBAPP_COL_AMOUNT));
    var type = webappCell(tab, webappA1(row, WEBAPP_COL_TYPE));
    var notes = webappCell(tab, webappA1(row, WEBAPP_COL_NOTES));
    var from = webappCell(tab, webappA1(row, WEBAPP_COL_FROM));
    var goal = webappCell(tab, webappA1(row, WEBAPP_COL_FOR));
    var date = webappIsoDate(dateRaw);
    var merchantText = merchant == null ? "" : String(merchant).trim();
    var typeText = type == null ? "" : String(type).trim();
    if (!date && !merchantText && amount == null) continue;
    logs.push({
      sheet: sheetName || "",
      row: row,
      date: date,
      merchant: merchantText,
      amount: amount == null ? 0 : amount,
      type: typeText,
      notes: notes == null ? "" : String(notes).trim(),
      from: from == null ? "" : String(from).trim(),
      goal: goal == null ? "" : String(goal).trim()
    });
  }
  return logs;
}

function webappIsoDate(value) {
  if (value == null || value === "") return "";
  if (Object.prototype.toString.call(value) === "[object Date]" && !isNaN(value.getTime())) {
    var y = value.getFullYear();
    var m = value.getMonth() + 1;
    var d = value.getDate();
    return y + "-" + (m < 10 ? "0" : "") + m + "-" + (d < 10 ? "0" : "") + d;
  }
  var text = String(value).trim();
  var iso = text.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return iso[1] + "-" + iso[2] + "-" + iso[3];
  return "";
}

function webappSumType(logs, typeName) {
  var total = 0;
  logs.forEach(function (row) {
    if (row.type === typeName) total += row.amount;
  });
  return webappRound2(total);
}

function webappIsSpend(row) {
  return row.amount > 0 && !WEBAPP_SPEND_EXCLUDED[row.type];
}

function webappSpendTotal(logs) {
  var total = 0;
  logs.forEach(function (row) {
    if (webappIsSpend(row)) total += row.amount;
  });
  return webappRound2(total);
}

function webappSpendBuckets(logs) {
  var buckets = {
    "Living Life": 0,
    "Stuff I Want": 0,
    "Essentials": 0,
    "Uncategorized": 0,
    "Other": 0
  };
  logs.forEach(function (row) {
    if (!webappIsSpend(row)) return;
    if (buckets.hasOwnProperty(row.type)) buckets[row.type] += row.amount;
    else if (!row.type) buckets.Uncategorized += row.amount;
    else buckets.Other += row.amount;
  });
  Object.keys(buckets).forEach(function (key) {
    buckets[key] = webappRound2(buckets[key]);
  });
  return buckets;
}

function webappTabLogs(model, sheetName) {
  if (!sheetName || !model.tabs || !model.tabs[sheetName]) return [];
  return webappLogsFromTab(model.tabs[sheetName], sheetName);
}

function webappEssentialsSpentThrough(model, week) {
  var cutoff = week.start;
  var month = Number(cutoff.slice(5, 7));
  var spent = 0;
  model.weeks.forEach(function (w, index) {
    // Savings-style formulas on the weekly tab start at Weeks!C4, skipping
    // the first two data rows. Essentials left uses that same window.
    if (index < 2) return;
    if (Number(w.start.slice(5, 7)) !== month) return;
    if (w.start > cutoff) return;
    spent += webappSumType(webappTabLogs(model, w.name), "Essentials");
  });
  return webappRound2(spent);
}

function webappEnvelopes(model, sheetName) {
  var tab = model.tabs[sheetName];
  var logs = webappLogsFromTab(tab, sheetName);
  var monthly = webappNum(model.subscriptionsMonthly) || 0;
  var estimatedWeek = webappCellNumber(tab, "B21") || 0;
  var leftAfter = estimatedWeek - monthly / 4;
  var computed = {
    livingLife: webappRound2(leftAfter * 0.3 - webappSumType(logs, "Living Life")),
    stuff: webappRound2(leftAfter * 0.3 - webappSumType(logs, "Stuff I Want")),
    essentialsBudget: webappRound2(monthly),
    essentials: webappRound2(monthly - webappEssentialsSpentThrough(model, webappWeekByName(model, sheetName) || { start: "0000-00-00" })),
    spent: webappSpendTotal(logs)
  };
  computed.leftForWeek = webappRound2(computed.livingLife + computed.stuff);
  return {
    livingLife: webappPreferNumber(webappCellNumber(tab, "B11"), computed.livingLife),
    stuff: webappPreferNumber(webappCellNumber(tab, "B12"), computed.stuff),
    essentials: webappPreferNumber(webappCellNumber(tab, "B13"), computed.essentials),
    leftForWeek: webappPreferNumber(webappCellNumber(tab, "B14"), computed.leftForWeek),
    spent: webappPreferNumber(webappCellNumber(tab, "B15"), computed.spent),
    essentialsBudget: computed.essentialsBudget,
    livingLifeBudget: webappRound2(leftAfter * 0.3),
    stuffBudget: webappRound2(leftAfter * 0.3),
    savingsBudget: webappRound2(leftAfter * 0.4)
  };
}

function webappPreferNumber(sheetValue, fallback) {
  return sheetValue == null ? fallback : webappRound2(sheetValue);
}

function webappWeekByName(model, name) {
  var i;
  for (i = 0; i < model.weeks.length; i++) {
    if (model.weeks[i].name === name) return model.weeks[i];
  }
  return null;
}

function webappWeekIndex(model, name) {
  var i;
  for (i = 0; i < model.weeks.length; i++) {
    if (model.weeks[i].name === name) return i;
  }
  return -1;
}

function webappOtherPositive(logs) {
  var total = 0;
  logs.forEach(function (row) {
    if (row.amount > 0 && !WEBAPP_OTHER_FLOW_EXCLUDED[row.type]) total += row.amount;
  });
  return total;
}

function webappDiscoverNotYetChecking(logs) {
  var total = 0;
  logs.forEach(function (row) {
    if (row.from === "Discover" && !WEBAPP_DISCOVER_EXCLUDED[row.type]) total += row.amount;
  });
  return total;
}

function webappMoneyFlow(model, sheetName) {
  var tab = model.tabs[sheetName];
  var index = webappWeekIndex(model, sheetName);
  var prevName = index >= 1 ? model.weeks[index - 1].name : "";
  var startName = index >= 2 ? model.weeks[index - 2].name : "";
  var nextName = index >= 0 && index + 1 < model.weeks.length ? model.weeks[index + 1].name : "";
  var here = webappTabLogs(model, sheetName);
  var prev = webappTabLogs(model, prevName);
  var b64 = webappSumType(here, "Essentials") + webappSumType(prev, "Essentials");
  var b65 = webappSumType(here, "Living Life") + webappSumType(prev, "Living Life");
  var b66 = webappSumType(here, "Stuff I Want") + webappSumType(prev, "Stuff I Want");
  var b67 = webappOtherPositive(here) + webappOtherPositive(prev);
  var b68 = webappSumType(here, "Savings Transfer") + webappSumType(here, "CD Transfer") + webappSumType(here, "Account Transfer")
    + webappSumType(prev, "Savings Transfer") + webappSumType(prev, "CD Transfer") + webappSumType(prev, "Account Transfer");
  var b69 = webappDiscoverNotYetChecking(here) + webappDiscoverNotYetChecking(prev);
  var b70 = webappSumType(here, "Credit Card Payment") + webappSumType(prev, "Credit Card Payment");
  var startTab = model.tabs[startName];
  var nextTab = model.tabs[nextName];
  var b61 = startTab ? webappCellNumber(startTab, "B4") : null;
  var b62 = webappCellNumber(tab, "B62");
  var b63 = nextTab ? (webappCellNumber(nextTab, "C21") || 0) : 0;
  var expected = null;
  if (b61 != null || b62 != null) {
    var start = b62 != null ? b62 : b61;
    expected = webappRound2(start + b63 - (b64 + b65 + b66 + b67 + b68) + b69 - b70);
  }
  var actual = webappCellNumber(tab, "B4");
  var difference = expected == null || actual == null ? null : webappRound2(actual - expected);
  return {
    startChecking: webappPreferNumber(webappCellNumber(tab, "B61"), b61),
    paycheckIn: webappPreferNumber(webappCellNumber(tab, "B63"), webappRound2(b63)),
    essentials: webappPreferNumber(webappCellNumber(tab, "B64"), webappRound2(b64)),
    livingLife: webappPreferNumber(webappCellNumber(tab, "B65"), webappRound2(b65)),
    stuff: webappPreferNumber(webappCellNumber(tab, "B66"), webappRound2(b66)),
    other: webappPreferNumber(webappCellNumber(tab, "B67"), webappRound2(b67)),
    savedAndTransfers: webappPreferNumber(webappCellNumber(tab, "B68"), webappRound2(b68)),
    discoverCharges: webappPreferNumber(webappCellNumber(tab, "B69"), webappRound2(b69)),
    cardPayments: webappPreferNumber(webappCellNumber(tab, "B70"), webappRound2(b70)),
    expected: webappPreferNumber(webappCellNumber(tab, "B71"), expected),
    actual: webappPreferNumber(webappCellNumber(tab, "B72"), actual),
    difference: webappPreferNumber(webappCellNumber(tab, "B73"), difference),
    sources: { previous: prevName, startBalanceFrom: startName, paycheckFrom: nextName }
  };
}

function webappGoalNames(model) {
  return (model.goals || []).map(function (g) { return g.name; }).filter(Boolean);
}

function webappSavedForGoal(model, goalName) {
  var total = 0;
  (model.weeks || []).forEach(function (week) {
    webappTabLogs(model, week.name).forEach(function (row) {
      if (row.type === "Savings Transfer" && row.goal === goalName) total += row.amount;
    });
  });
  // Also count log tabs that are on the Weeks list only. Tabs that are not
  // in Weeks (the old July names) are outside the sheet's own goal formulas.
  return webappRound2(total);
}

function webappAllSavingsTransfers(model) {
  var total = 0;
  (model.weeks || []).forEach(function (week) {
    total += webappSumType(webappTabLogs(model, week.name), "Savings Transfer");
  });
  return webappRound2(total);
}

function webappGoalRollup(model) {
  var items = (model.goals || []).map(function (goal) {
    var saved = goal.saved == null ? webappSavedForGoal(model, goal.name) : webappRound2(goal.saved);
    var target = webappNum(goal.target);
    var remaining = target == null ? null : webappRound2(Math.max(0, target - saved));
    var pct = target ? saved / target : null;
    return {
      name: goal.name,
      saved: saved,
      target: target,
      remaining: remaining,
      pct: pct == null ? null : webappRound2(pct * 100) / 100
    };
  });
  var earmarked = 0;
  items.forEach(function (item) { earmarked += item.saved; });
  earmarked = webappRound2(earmarked);
  var total = model.goalSummary && model.goalSummary.total != null
    ? webappRound2(model.goalSummary.total)
    : webappAllSavingsTransfers(model);
  var unassigned = model.goalSummary && model.goalSummary.unassigned != null
    ? webappRound2(model.goalSummary.unassigned)
    : webappRound2(Math.max(0, total - earmarked));
  return { total: total, unassigned: unassigned, earmarked: earmarked, items: items };
}

function webappShortLabel(name) {
  return String(name || "").replace(" - ", "-");
}

function webappTrend(model, currentName) {
  var index = webappWeekIndex(model, currentName);
  if (index < 0) return [];
  var start = Math.max(0, index - 7);
  var points = [];
  var i;
  for (i = start; i <= index; i++) {
    var week = model.weeks[i];
    if (!model.tabs[week.name]) continue;
    var logs = webappTabLogs(model, week.name);
    var buckets = webappSpendBuckets(logs);
    points.push({
      name: week.name,
      label: webappShortLabel(week.name),
      spent: webappSpendTotal(logs),
      livingLife: buckets["Living Life"],
      stuff: buckets["Stuff I Want"],
      essentials: buckets.Essentials
    });
  }
  return points;
}

function webappNoteForClient(notes) {
  var text = String(notes || "").trim();
  if (!text || webappIsHexId(text)) return "";
  return text;
}

function webappUncategorized(model) {
  var items = [];
  Object.keys(model.tabs || {}).forEach(function (name) {
    webappLogsFromTab(model.tabs[name], name).forEach(function (row) {
      if (row.type && row.type !== "Uncategorized") return;
      items.push({
        sheet: name,
        row: row.row,
        date: row.date,
        merchant: row.merchant || "Purchase",
        amount: row.amount,
        from: row.from
      });
    });
  });
  items.sort(function (a, b) {
    if (a.date !== b.date) return a.date < b.date ? 1 : -1;
    return b.row - a.row;
  });
  return items;
}

function webappPurchases(model) {
  var items = [];
  Object.keys(model.tabs || {}).forEach(function (name) {
    webappLogsFromTab(model.tabs[name], name).forEach(function (row) {
      if (!row.type || row.type === "Uncategorized") return;
      items.push({
        sheet: name,
        row: row.row,
        date: row.date,
        merchant: row.merchant || "Purchase",
        amount: row.amount,
        type: row.type,
        goal: row.goal,
        note: webappNoteForClient(row.notes)
      });
    });
  });
  items.sort(function (a, b) {
    if (a.date !== b.date) return a.date < b.date ? 1 : -1;
    if (a.sheet !== b.sheet) return a.sheet < b.sheet ? 1 : -1;
    return b.row - a.row;
  });
  return items;
}

function webappCombineBuckets(a, b) {
  var out = {};
  ["Living Life", "Stuff I Want", "Essentials", "Uncategorized", "Other"].forEach(function (key) {
    out[key] = webappRound2((a[key] || 0) + (b[key] || 0));
  });
  return out;
}

function webappBuildHome(model, todayIso) {
  var today = String(todayIso || "").slice(0, 10);
  var week = webappFindWeek(model.weeks || [], today);
  if (!week) {
    var existing = (model.weeks || []).filter(function (w) { return model.tabs && model.tabs[w.name]; });
    week = existing.length ? existing[existing.length - 1] : null;
  }
  if (!week || !model.tabs[week.name]) {
    return {
      today: today,
      ready: false,
      message: "No weekly tab covers this date yet.",
      sortCount: webappUncategorized(model).length,
      settingsEcho: true
    };
  }
  var pair = webappPairNames(week.name);
  var weekLogs = webappTabLogs(model, week.name);
  var pairLogs = [];
  pair.forEach(function (name) {
    pairLogs = pairLogs.concat(webappTabLogs(model, name));
  });
  var envelopes = webappEnvelopes(model, week.name);
  var paycheck = webappCellNumber(model.tabs[week.name], "C21");
  var tab = model.tabs[week.name];
  var flow = webappMoneyFlow(model, week.name);
  var goals = webappGoalRollup(model);
  return {
    today: today,
    ready: true,
    current: {
      name: week.name,
      start: week.start,
      end: week.end,
      weekNum: / - 2$/.test(week.name) ? 2 : 1,
      pairLabel: week.name.replace(/\s-\s[12]$/, ""),
      pair: pair
    },
    envelopes: envelopes,
    weekBuckets: webappSpendBuckets(weekLogs),
    period: {
      spent: webappSpendTotal(pairLogs),
      buckets: pair.length === 2
        ? webappCombineBuckets(webappSpendBuckets(webappTabLogs(model, pair[0])), webappSpendBuckets(webappTabLogs(model, pair[1])))
        : webappSpendBuckets(pairLogs),
      paycheck: paycheck,
      paycheckHalf: paycheck == null ? null : webappRound2(paycheck / 2)
    },
    trend: webappTrend(model, week.name),
    goals: goals,
    goalNames: webappGoalNames(model),
    balances: {
      checking: webappCellNumber(tab, "B4"),
      savings: webappCellNumber(tab, "B5"),
      discover: webappCellNumber(tab, "B6"),
      apple: webappCellNumber(tab, "B7"),
      cds: webappCellNumber(tab, "B8")
    },
    flow: flow,
    paycheckCell: {
      sheet: week.name,
      pair: pair.map(function (name) {
        var pairTab = model.tabs[name];
        return { sheet: name, amount: pairTab ? webappCellNumber(pairTab, "C21") : null, exists: !!pairTab };
      })
    },
    sort: webappUncategorized(model),
    purchases: webappPurchases(model),
    weeks: (model.weeks || []).map(function (w) {
      return { name: w.name, start: w.start, end: w.end, hasTab: !!(model.tabs && model.tabs[w.name]) };
    })
  };
}

function webappRowDateEmpty(tab, row) {
  var date = webappCell(tab, webappA1(row, WEBAPP_COL_DATE));
  return date == null || String(date).trim() === "";
}

function webappNextLogRow(tab) {
  var row;
  for (row = WEBAPP_LOG_FIRST_ROW; row <= WEBAPP_LOG_LAST_ROW; row++) {
    if (webappRowDateEmpty(tab, row)) return row;
  }
  return null;
}

/** First run of `count` empty date cells, so a two-row goal move cannot overwrite a gap. */
function webappNextLogRows(tab, count) {
  var need = count || 1;
  var row;
  for (row = WEBAPP_LOG_FIRST_ROW; row <= WEBAPP_LOG_LAST_ROW - need + 1; row++) {
    var offset;
    var open = true;
    for (offset = 0; offset < need; offset++) {
      if (!webappRowDateEmpty(tab, row + offset)) open = false;
    }
    if (open) return row;
  }
  return null;
}

function webappAssertPlanSafe(plan) {
  if (!plan || typeof plan !== "object") throw new Error("Nothing to save.");
  if (plan.deletes || plan["delete"]) throw new Error("Refusing to delete rows.");
  (plan.clears || []).forEach(function (clear) {
    if (clear.col !== WEBAPP_COL_FOR) throw new Error("Refusing to clear that cell.");
    if (clear.row < WEBAPP_LOG_FIRST_ROW || clear.row > WEBAPP_LOG_LAST_ROW) {
      throw new Error("Refusing to clear outside the log.");
    }
  });
  (plan.sets || []).forEach(function (set) {
    var income = set.row === WEBAPP_INCOME_ROW && set.col === WEBAPP_INCOME_COL;
    var inLog = set.row >= WEBAPP_LOG_FIRST_ROW && set.row <= WEBAPP_LOG_LAST_ROW
      && set.col >= WEBAPP_COL_DATE && set.col <= WEBAPP_COL_FOR;
    if (!income && !inLog) throw new Error("Refusing to write outside the log and C21.");
    if (set.col === 2 && set.row >= 11 && set.row <= 13) {
      throw new Error("Refusing to change B11:B13.");
    }
  });
  return plan;
}

function webappRequireAmount(input) {
  var amount = webappParseMoney(input);
  if (!isFinite(amount) || amount <= 0) throw new Error("Enter an amount.");
  if (amount > 1000000) throw new Error("Check that amount.");
  return webappRound2(amount);
}

function webappRequireDate(model, isoDate) {
  var week = webappFindWeek(model.weeks || [], isoDate);
  if (!week) throw new Error("That date is not on the Weeks tab.");
  if (!model.tabs[week.name]) throw new Error("No tab for " + week.name + " yet.");
  return week;
}

function webappKnownGoal(model, name) {
  var found = false;
  webappGoalNames(model).forEach(function (goal) {
    if (goal === name) found = true;
  });
  return found;
}

function webappLogSets(sheet, row, entry) {
  return [
    { sheet: sheet, row: row, col: WEBAPP_COL_DATE, value: { date: entry.date } },
    { sheet: sheet, row: row, col: WEBAPP_COL_MERCHANT, value: entry.merchant },
    { sheet: sheet, row: row, col: WEBAPP_COL_AMOUNT, value: entry.amount },
    { sheet: sheet, row: row, col: WEBAPP_COL_TYPE, value: entry.type },
    { sheet: sheet, row: row, col: WEBAPP_COL_NOTES, value: entry.notes || "" },
    { sheet: sheet, row: row, col: WEBAPP_COL_FROM, value: entry.from || "Bank" },
    { sheet: sheet, row: row, col: WEBAPP_COL_FOR, value: entry.goal || "" }
  ];
}

function webappPlanMove(model, request) {
  var req = request || {};
  var kind = String(req.kind || "");
  var week = webappRequireDate(model, req.date);
  var amount = webappRequireAmount(req.amount);
  var note = String(req.note || "").trim().slice(0, 80);
  var tab = model.tabs[week.name];
  var entries = [];

  if (kind === "account") {
    var from = String(req.fromAccount || "").trim();
    var to = String(req.toAccount || "").trim();
    if (!from || !to) throw new Error("Pick both accounts.");
    if (from === to) throw new Error("Pick two different accounts.");
    entries.push({
      date: req.date,
      merchant: (from + " → " + to).slice(0, 80),
      amount: amount,
      type: "Account Transfer",
      notes: note,
      from: from === "Discover" ? "Discover" : "Bank",
      goal: ""
    });
  } else if (kind === "savings") {
    var goal = String(req.goal || "");
    if (goal && goal !== "Unassigned" && !webappKnownGoal(model, goal)) {
      throw new Error("That goal is not on the Savings Goals tab.");
    }
    var label = !goal || goal === "Unassigned" ? "Unassigned" : goal;
    entries.push({
      date: req.date,
      merchant: ("Savings · " + label).slice(0, 80),
      amount: amount,
      type: "Savings Transfer",
      notes: note,
      from: "Bank",
      goal: label === "Unassigned" ? "" : label
    });
  } else if (kind === "between") {
    var source = String(req.fromGoal || "");
    var dest = String(req.toGoal || "");
    if (!source || !dest) throw new Error("Pick both goals.");
    if (source === dest) throw new Error("Pick two different goals.");
    [source, dest].forEach(function (name) {
      if (name !== "Unassigned" && !webappKnownGoal(model, name)) {
        throw new Error("That goal is not on the Savings Goals tab.");
      }
    });
    var arrow = source + " → " + dest;
    entries.push({
      date: req.date,
      merchant: arrow.slice(0, 80),
      amount: -amount,
      type: "Savings Transfer",
      notes: note,
      from: "Bank",
      goal: source === "Unassigned" ? "" : source
    });
    entries.push({
      date: req.date,
      merchant: arrow.slice(0, 80),
      amount: amount,
      type: "Savings Transfer",
      notes: note,
      from: "Bank",
      goal: dest === "Unassigned" ? "" : dest
    });
  } else if (kind === "cd") {
    entries.push({
      date: req.date,
      merchant: "CD",
      amount: amount,
      type: "CD Transfer",
      notes: note,
      from: "Bank",
      goal: ""
    });
  } else {
    throw new Error("Pick what kind of move this is.");
  }

  var row = webappNextLogRows(tab, entries.length);
  if (row == null) {
    throw new Error("The log on " + week.name + " is full.");
  }
  var sets = [];
  entries.forEach(function (entry, offset) {
    sets = sets.concat(webappLogSets(week.name, row + offset, entry));
  });
  return webappAssertPlanSafe({
    sets: sets,
    clears: [],
    message: "Saved on " + week.name
  });
}

function webappPlanIncome(model, request) {
  var req = request || {};
  var week = webappRequireDate(model, req.date);
  var amount = webappRequireAmount(req.amount);
  var mode = req.mode === "add" ? "add" : "set";
  var names = webappPairNames(week.name).filter(function (name) { return !!model.tabs[name]; });
  if (!names.length) throw new Error("No tab for that pay period yet.");
  var sets = names.map(function (name) {
    var current = webappCellNumber(model.tabs[name], "C21") || 0;
    var value = mode === "add" ? webappRound2(current + amount) : amount;
    return { sheet: name, row: WEBAPP_INCOME_ROW, col: WEBAPP_INCOME_COL, value: value };
  });
  var verb = mode === "add" ? "Added to" : "Set";
  return webappAssertPlanSafe({
    sets: sets,
    clears: [],
    message: verb + " C21 on " + names.join(" and ")
  });
}

function webappPlanAssign(model, request) {
  var req = request || {};
  var sheet = String(req.sheet || "");
  var row = Number(req.row);
  var type = String(req.type || "").trim();
  var tab = model.tabs[sheet];
  if (!tab) throw new Error("That tab is missing.");
  if (!row || row < WEBAPP_LOG_FIRST_ROW || row > WEBAPP_LOG_LAST_ROW) throw new Error("That row is outside the log.");
  var existing = null;
  webappLogsFromTab(tab, sheet).forEach(function (line) {
    if (line.row === row) existing = line;
  });
  if (!existing) throw new Error("That row is empty.");
  var allowed = {
    "Living Life": true,
    "Stuff I Want": true,
    Essentials: true,
    "CD Transfer": true,
    "Savings Transfer": true,
    "Account Transfer": true,
    Financing: true,
    "Credit Card Payment": true,
    Uncategorized: true
  };
  if (!allowed[type]) throw new Error("Pick a type.");
  var sets = [{ sheet: sheet, row: row, col: WEBAPP_COL_TYPE, value: type }];
  var clears = [];
  if (type === "Savings Transfer") {
    var goal = String(req.goal || "");
    if (goal && goal !== "Unassigned") {
      if (!webappKnownGoal(model, goal)) throw new Error("That goal is not on the Savings Goals tab.");
      sets.push({ sheet: sheet, row: row, col: WEBAPP_COL_FOR, value: goal });
    } else {
      clears.push({ sheet: sheet, row: row, col: WEBAPP_COL_FOR });
    }
  } else {
    clears.push({ sheet: sheet, row: row, col: WEBAPP_COL_FOR });
  }
  return webappAssertPlanSafe({
    sets: sets,
    clears: clears,
    message: "Saved as " + type
  });
}

function webappCloneModel(model) {
  return JSON.parse(JSON.stringify(model));
}

function webappApplyPlanToModel(model, plan) {
  webappAssertPlanSafe(plan);
  (plan.clears || []).forEach(function (clear) {
    var tab = model.tabs[clear.sheet];
    if (!tab) return;
    delete tab.cells[webappA1(clear.row, clear.col)];
  });
  (plan.sets || []).forEach(function (set) {
    var tab = model.tabs[set.sheet];
    if (!tab) throw new Error("Missing tab " + set.sheet);
    var value = set.value;
    if (value && typeof value === "object" && value.date) value = value.date;
    tab.cells[webappA1(set.row, set.col)] = value;
  });
  return model;
}
