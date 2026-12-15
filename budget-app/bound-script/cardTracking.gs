/**
 * Discover vs bank origin, plus payment-to-payment card reconcile in T1:W33.
 *
 * Why this exists:
 * - Discover charges are real spend when they post.
 * - The bank's credit card payoff is the same money leaving checking, not new spend.
 * - Tag that payoff as Credit Card Payment. The side panel sums Discover charges
 *   after the previous payoff until this one, so you can see if they add up.
 */

function installCardTracking() {
  const ss = SpreadsheetApp.getActive();
  const count = installCardTracking_(ss);
  SpreadsheetApp.getUi().alert(
    "Card tracking is on " + count + " weekly sheet(s).\n\n" +
    "Column M (From) is Discover or Bank. Existing rows were filled from ImportLog when possible.\n" +
    "Mark the bank payoff as Credit Card Payment. The check in T1:W33 sums Discover charges from that payment to the next one."
  );
}

function installCardTracking_(ss) {
  const names = getExistingWeekSheetNames_(ss);
  const originMap = loadMsgIdOriginMap_(ss);
  names.forEach(name => {
    const sheet = ss.getSheetByName(name);
    if (!sheet) return;
    ensureCardTrackingOnSheet_(sheet);
    backfillOriginsOnSheet_(sheet, originMap);
  });
  refreshCardReconcilePanels_(ss);
  return names.length;
}

function originFromTxKind_(txKind) {
  return txKind === "card" ? ORIGIN_DISCOVER : ORIGIN_BANK;
}

function handleCardTrackingEdit_(e) {
  if (!e || !e.range) return;
  const sheet = e.range.getSheet();
  if (e.range.getRow() < LOG_FIRST_ROW) return;
  const col = e.range.getColumn();
  if (col !== LOG_TYPE_COL && col !== LOG_ORIGIN_COL) return;
  if (col === LOG_TYPE_COL && e.range.getNumRows() === 1 && e.range.getNumColumns() === 1) {
    if (!cardTypeChangeMatters_(e.oldValue, e.value)) return;
  }
  // One panel, not every weekly tab. A simple onEdit trigger dies at 30 seconds
  // if it rewrites T1:W33 on every week.
  refreshCardReconcilePanelForSheet_(e.source, sheet);
}

function cardTypeChangeMatters_(oldValue, newValue) {
  if (oldValue === undefined || newValue === undefined) return true;
  const watch = {};
  watch[CAT_CREDIT_CARD_PAYMENT] = true;
  watch[CAT_IGNORE] = true;
  const before = String(oldValue || "").trim();
  const after = String(newValue || "").trim();
  if (before === after) return false;
  return !!watch[before] || !!watch[after];
}

function ensureCardTrackingOnSheet_(sheet) {
  ensureOriginHeader_(sheet);
  applyLogDropdowns_(sheet);
  ensureSpendExcludesCardPayment_(sheet);
  styleCardReconcilePanel_(sheet);
}

function applyLogDropdowns_(sheet) {
  const numRows = LOG_LAST_ROW - LOG_FIRST_ROW + 1;
  const typeRule = SpreadsheetApp.newDataValidation()
    .requireValueInList(LOG_TYPE_CHOICES, true)
    .setAllowInvalid(true)
    .build();
  const originRule = SpreadsheetApp.newDataValidation()
    .requireValueInList(LOG_ORIGIN_CHOICES, true)
    .setAllowInvalid(true)
    .build();
  sheet.getRange(LOG_FIRST_ROW, LOG_TYPE_COL, numRows, 1).setDataValidation(typeRule);
  sheet.getRange(LOG_FIRST_ROW, LOG_ORIGIN_COL, numRows, 1).setDataValidation(originRule);
}

function ensureOriginHeader_(sheet) {
  const header = sheet.getRange(3, LOG_ORIGIN_COL);
  if (String(header.getValue() || "").trim()) return;
  header.setValue("From");
  header.setFontWeight("bold");
}

function ensureSpendExcludesCardPayment_(sheet) {
  const cell = sheet.getRange("B15");
  const formula = cell.getFormula();
  if (!formula || formula.indexOf('"<>Ignore"') !== -1) return;
  if (typeof budgetPatchFormula_ !== "function") return;
  const next = budgetPatchFormula_(formula);
  if (next && next !== formula) cell.setFormula(next);
}

function loadMsgIdOriginMap_(ss) {
  const map = {};
  const logSheet = ss.getSheetByName(IMPORT_LOG_SHEET);
  if (!logSheet || logSheet.getLastRow() < 2) return map;
  const data = logSheet.getRange(2, 1, logSheet.getLastRow() - 1, 3).getValues();
  data.forEach(row => {
    const id = String(row[0] || "").trim();
    const kind = String(row[2] || "").trim();
    if (!id) return;
    if (kind === "card") map[id] = ORIGIN_DISCOVER;
    else if (kind === "withdrawal") map[id] = ORIGIN_BANK;
  });
  return map;
}

function backfillOriginsOnSheet_(sheet, originMap) {
  const lastRow = Math.max(sheet.getLastRow(), LOG_FIRST_ROW);
  const numRows = lastRow - LOG_FIRST_ROW + 1;
  const range = sheet.getRange(LOG_FIRST_ROW, LOG_START_COL, numRows, LOG_NUM_COLS);
  const values = range.getValues();
  let changed = false;
  for (let i = 0; i < values.length; i++) {
    const merchant = String(values[i][1] || "").trim();
    const amount = values[i][2];
    const date = values[i][0];
    if (!date && !merchant && (amount === "" || amount === null)) continue;
    if (String(values[i][5] || "").trim()) continue;
    const msgId = String(values[i][4] || "").trim();
    if (msgId && originMap[msgId]) {
      values[i][5] = originMap[msgId];
      changed = true;
    }
  }
  if (changed) range.setValues(values);
}

function refreshCardReconcilePanels_(ss) {
  const spreadsheet = ss || SpreadsheetApp.getActive();
  const names = getExistingWeekSheetNames_(spreadsheet);
  const model = buildCardCycleModel_(collectWeekLogRows_(spreadsheet, names));
  const byName = sheetByName_(spreadsheet);
  names.forEach(name => {
    const sheet = byName[name];
    if (!sheet) return;
    writeCardReconcilePanelIfNeeded_(sheet, model);
  });
}

function refreshCardReconcilePanelForSheet_(ss, sheet) {
  const spreadsheet = ss || SpreadsheetApp.getActive();
  const names = getExistingWeekSheetNames_(spreadsheet);
  if (names.indexOf(sheet.getName()) === -1) return;
  const model = buildCardCycleModel_(collectWeekLogRows_(spreadsheet, names));
  writeCardReconcilePanelIfNeeded_(sheet, model);
}

function writeCardReconcilePanelIfNeeded_(sheet, model) {
  if (String(sheet.getRange("T1").getValue() || "") !== CARD_PANEL_TITLE) {
    styleCardReconcilePanel_(sheet);
  }
  writeCardReconcilePanel_(sheet, model);
}

function sheetByName_(ss) {
  const map = {};
  ss.getSheets().forEach(sheet => { map[sheet.getName()] = sheet; });
  return map;
}

function getExistingWeekSheetNames_(ss) {
  const weeksSheet = ss.getSheetByName(WEEKS_SHEET);
  if (!weeksSheet) return [];
  const lastRow = weeksSheet.getLastRow();
  if (lastRow < 2) return [];
  const have = sheetByName_(ss);
  return weeksSheet
    .getRange("C2:C" + lastRow)
    .getValues()
    .flat()
    .map(n => String(n || "").trim())
    .filter(name => name && have[name]);
}

function collectWeekLogRows_(ss, weekNames) {
  const batched = batchCollectWeekLogRows_(ss, weekNames);
  if (batched) return batched;
  const rows = [];
  const byName = sheetByName_(ss);
  const numRows = LOG_LAST_ROW - LOG_FIRST_ROW + 1;
  weekNames.forEach((name, weekIndex) => {
    const sheet = byName[name];
    if (!sheet) return;
    const values = sheet.getRange(LOG_FIRST_ROW, LOG_START_COL, numRows, LOG_NUM_COLS).getValues();
    const needsStart = values.some(row => /^\d{1,2}\/\d{1,2}$/.test(String(row[0] || "").trim()));
    const weekStart = needsStart ? sheet.getRange("B1").getValue() : null;
    pushWeekLogRows_(rows, name, weekIndex, values, weekStart);
  });
  rows.sort(compareLogRows_);
  return rows;
}

function batchCollectWeekLogRows_(ss, weekNames) {
  if (!weekNames.length || typeof Sheets === "undefined" || !Sheets.Spreadsheets || !Sheets.Spreadsheets.Values) {
    return null;
  }
  const ranges = weekNames.map(name => {
    const quoted = "'" + String(name).replace(/'/g, "''") + "'";
    return quoted + "!H4:M" + LOG_LAST_ROW;
  });
  let response;
  try {
    response = Sheets.Spreadsheets.Values.batchGet(ss.getId(), {
      ranges: ranges,
      valueRenderOption: "UNFORMATTED_VALUE",
      dateTimeRenderOption: "SERIAL_NUMBER"
    });
  } catch (err) {
    return null;
  }
  const blocks = (response && response.valueRanges) || [];
  if (blocks.length !== weekNames.length) return null;
  const needsWeekStart = blocks.some(block => {
    const values = (block && block.values) || [];
    return values.some(row => /^\d{1,2}\/\d{1,2}$/.test(String(row[0] || "").trim()));
  });
  if (needsWeekStart) return null;
  const rows = [];
  weekNames.forEach((name, weekIndex) => {
    pushWeekLogRows_(rows, name, weekIndex, (blocks[weekIndex] && blocks[weekIndex].values) || [], null);
  });
  rows.sort(compareLogRows_);
  return rows;
}

function pushWeekLogRows_(rows, name, weekIndex, values, weekStart) {
  values.forEach((row, i) => {
    const dateVal = row[0];
    const merchant = String(row[1] || "").trim();
    const amount = row[2];
    if (!dateVal && !merchant && (amount === "" || amount === null)) return;
    rows.push({
      sheet: name,
      weekIndex: weekIndex,
      row: LOG_FIRST_ROW + i,
      date: coerceLogDate_(dateVal, weekStart),
      merchant: merchant,
      amount: Number(amount) || 0,
      category: String(row[3] || "").trim(),
      origin: String((row[5] || "")).trim()
    });
  });
}

function coerceLogDate_(value, weekStart) {
  if (value instanceof Date && !isNaN(value.getTime())) return value;
  if (typeof value === "number" && isFinite(value)) {
    return new Date(Math.round((value - 25569) * 86400 * 1000));
  }
  const text = String(value || "").trim();
  if (!text) return null;
  const md = text.match(/^(\d{1,2})\/(\d{1,2})$/);
  if (md && weekStart instanceof Date && !isNaN(weekStart.getTime())) {
    const month = Number(md[1]) - 1;
    const day = Number(md[2]);
    let year = weekStart.getFullYear();
    if (weekStart.getMonth() === 11 && month === 0) year += 1;
    if (weekStart.getMonth() === 0 && month === 11) year -= 1;
    return new Date(year, month, day);
  }
  const parsed = new Date(text);
  return isNaN(parsed.getTime()) ? null : parsed;
}

function compareLogRows_(a, b) {
  const aTime = a.date ? a.date.getTime() : 0;
  const bTime = b.date ? b.date.getTime() : 0;
  if (aTime !== bTime) return aTime - bTime;
  if (a.weekIndex !== b.weekIndex) return a.weekIndex - b.weekIndex;
  return a.row - b.row;
}

function isAfterLogRow_(row, boundary) {
  return compareLogRows_(row, boundary) > 0;
}

function isBeforeLogRow_(row, boundary) {
  return compareLogRows_(row, boundary) < 0;
}

function buildCardCycleModel_(rows) {
  const payments = rows.filter(r => r.category === CAT_CREDIT_CARD_PAYMENT);
  const discover = rows.filter(r =>
    r.origin === ORIGIN_DISCOVER &&
    r.category !== CAT_CREDIT_CARD_PAYMENT &&
    r.category !== CAT_IGNORE
  );

  const closed = [];
  for (let i = 0; i < payments.length; i++) {
    const payment = payments[i];
    const previous = i === 0 ? null : payments[i - 1];
    const charges = discover.filter(d => {
      if (previous && !isAfterLogRow_(d, previous)) return false;
      return isBeforeLogRow_(d, payment);
    });
    const discoverSum = sumAmounts_(charges);
    closed.push({
      payment: payment,
      previous: previous,
      charges: charges,
      discoverSum: discoverSum,
      diff: payment.amount - discoverSum
    });
  }

  const lastPayment = payments.length ? payments[payments.length - 1] : null;
  const openCharges = discover.filter(d => !lastPayment || isAfterLogRow_(d, lastPayment));
  return {
    closed: closed,
    open: {
      previous: lastPayment,
      charges: openCharges,
      discoverSum: sumAmounts_(openCharges)
    }
  };
}

function sumAmounts_(rows) {
  return rows.reduce((sum, row) => sum + (Number(row.amount) || 0), 0);
}

function formatPanelDate_(date) {
  if (!date) return "—";
  return Utilities.formatDate(date, Session.getScriptTimeZone(), "MMM d");
}

function cycleStatus_(diff) {
  if (Math.abs(diff) < 0.05) return "Match";
  if (diff > 0) return "Payment higher";
  return "Discover higher";
}

function writeCardReconcilePanel_(sheet, model) {
  const grid = [];
  for (let i = 0; i < 33; i++) grid.push(["", "", "", ""]);

  const open = model.open;
  const last = model.closed.length ? model.closed[model.closed.length - 1] : null;

  grid[0][0] = CARD_PANEL_TITLE;
  grid[1][0] = "Discover charges vs the bank payoff you tag as Credit Card Payment. Window is previous payment → this payment.";

  grid[3][0] = "Open cycle";
  grid[4][0] = "Since last payment";
  grid[4][1] = open.previous ? formatPanelDate_(open.previous.date) : "No payment tagged yet";
  grid[5][0] = "Discover so far";
  grid[5][1] = open.discoverSum;
  grid[6][0] = "Charge count";
  grid[6][1] = open.charges.length;

  grid[8][0] = "Last closed cycle";
  if (last) {
    grid[9][0] = "Payment date";
    grid[9][1] = formatPanelDate_(last.payment.date);
    grid[10][0] = "Credit card payment";
    grid[10][1] = last.payment.amount;
    grid[11][0] = "Discover in cycle";
    grid[11][1] = last.discoverSum;
    grid[12][0] = "Difference";
    grid[12][1] = last.diff;
    grid[13][0] = "Status";
    grid[13][1] = cycleStatus_(last.diff);
    grid[14][0] = "Window";
    grid[14][1] = (last.previous ? formatPanelDate_(last.previous.date) : "start") +
      " → " + formatPanelDate_(last.payment.date);
  } else {
    grid[9][0] = "Payment date";
    grid[9][1] = "—";
    grid[10][0] = "Credit card payment";
    grid[10][1] = "";
    grid[11][0] = "Discover in cycle";
    grid[11][1] = "";
    grid[12][0] = "Difference";
    grid[12][1] = "";
    grid[13][0] = "Status";
    grid[13][1] = "Tag a Credit Card Payment to close a cycle";
    grid[14][0] = "Window";
    grid[14][1] = "—";
  }

  grid[16][0] = "Recent closed cycles";
  grid[17][0] = "Paid";
  grid[17][1] = "Payment";
  grid[17][2] = "Discover";
  grid[17][3] = "Diff";

  const history = model.closed.slice().reverse();
  const maxHistory = 15;
  for (let i = 0; i < maxHistory; i++) {
    const dest = 18 + i;
    if (i >= history.length) break;
    const cycle = history[i];
    grid[dest][0] = formatPanelDate_(cycle.payment.date);
    grid[dest][1] = cycle.payment.amount;
    grid[dest][2] = cycle.discoverSum;
    grid[dest][3] = cycle.diff;
  }

  const range = sheet.getRange(CARD_PANEL_RANGE);
  range.setValues(grid);
  sheet.getRange("U6").setNumberFormat("$#,##0.00");
  sheet.getRange("U11:U13").setNumberFormat("$#,##0.00");
  sheet.getRange("U19:W33").setNumberFormat("$#,##0.00");

  const statusCell = sheet.getRange("U14");
  if (last && Math.abs(last.diff) < 0.05) {
    statusCell.setFontColor("#38761D");
  } else if (last) {
    statusCell.setFontColor("#B45F06");
  } else {
    statusCell.setFontColor("#5E5E5E");
  }
}

function styleCardReconcilePanel_(sheet) {
  const range = sheet.getRange(CARD_PANEL_RANGE);
  range.setFontFamily("Arial");
  range.setFontSize(9);
  range.setFontColor("#5E5E5E");
  range.setBackground("#F7F6F3");
  range.setBorder(true, true, true, true, false, false, "#D5D0C7", SpreadsheetApp.BorderStyle.SOLID);
  range.setWrap(true);
  range.setVerticalAlignment("top");

  const merges = sheet.getRange("T1:W33").getMergedRanges();
  merges.forEach(m => m.breakApart());
  sheet.getRange("T1:W1").merge();
  sheet.getRange("T2:W2").merge();

  sheet.getRange("T1").setFontSize(10).setFontWeight("bold").setFontColor("#1C1C1C");
  sheet.getRange("T4").setFontWeight("bold").setFontColor("#1C1C1C");
  sheet.getRange("T9").setFontWeight("bold").setFontColor("#1C1C1C");
  sheet.getRange("T17").setFontWeight("bold").setFontColor("#1C1C1C");
  sheet.getRange("T18:W18").setFontWeight("bold");
  sheet.setColumnWidth(20, 150);
  sheet.setColumnWidth(21, 120);
  sheet.setColumnWidth(22, 100);
  sheet.setColumnWidth(23, 90);
}
