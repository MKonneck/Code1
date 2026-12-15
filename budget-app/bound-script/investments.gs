/**
 * Financing tracker on Investments and Debts, plus a small weekly reminder.
 *
 * Why this exists:
 * - Certificates_of_Deposits is a real Google Sheets table on A:I. Anything
 *   typed in the next row under it becomes another CD row (same columns,
 *   same banding, Estimated Return formula). Financing cannot live there.
 * - Financing is a second table to the right. Add a CD under the CD table;
 *   add a laptop / payment plan under Financing.
 * - Progress is date-driven so you do not tick a counter every month.
 *   Overwrite Payments made or Monthly if the auto numbers are off.
 * - Amount on each CD is the original deposit. Monthly interest is logged
 *   under CD INTEREST LOG. Interest posted + Current value roll that up, and
 *   weekly B8 sums Current value so the budget shows what the CDs are worth now.
 */

function debtsLastRow_() {
  return DEBTS_FIRST_ROW + DEBTS_NUM_ROWS - 1;
}

function financingStartCol_(sheet) {
  const headers = sheet.getRange(1, 1, 1, 40).getValues()[0];
  const idx = headers.indexOf("Item");
  if (idx >= 0) return idx + 1;
  if (String(headers[9] || "").trim() === CD_INTEREST_COL_NAME) return 13;
  return DEBTS_START_COL;
}

function colA1_(col) {
  let n = col;
  let s = "";
  while (n > 0) {
    const m = (n - 1) % 26;
    s = String.fromCharCode(65 + m) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

function unmergeQuiet_(range) {
  range.getMergedRanges().forEach(merged => merged.breakApart());
}

function installFinancingTracker() {
  const ss = SpreadsheetApp.getActive();
  let result = { ok: false, message: "Could not finish setup." };
  try {
    rewriteWeeklyCdSum_(ss);
    result = setupFinancingTracker_(ss, true);
  } catch (err) {
    try {
      rewriteWeeklyCdSum_(ss);
    } catch (err2) {}
    result = {
      ok: false,
      message: "CD's: formula was repaired. The rest of setup stopped: " + err
    };
  }
  SpreadsheetApp.getUi().alert(result.message);
}

function maybeSetupFinancingOnOpen_() {
  try {
    const ss = SpreadsheetApp.getActive();
    const sheet = ss.getSheetByName(INVESTMENTS_SHEET);
    if (sheet) {
      const itemCol = financingStartCol_(sheet);
      const itemHeader = String(sheet.getRange(DEBTS_HEADER_ROW, itemCol).getValue() || "").trim();
      if (itemHeader === "Item") {
        rewriteWeeklyCdSum_(ss);
        return;
      }
    }
    setupFinancingTracker_(ss, false);
  } catch (err) {
    Logger.log("Financing setup on open skipped: " + err);
    try {
      rewriteWeeklyCdSum_(SpreadsheetApp.getActive());
    } catch (err2) {
      Logger.log("CD total formula retry skipped: " + err2);
    }
  }
}

function setupFinancingTracker_(ss, forceRefresh) {
  const sheet = ss.getSheetByName(INVESTMENTS_SHEET);
  if (!sheet) {
    return { ok: false, message: "No sheet named \"" + INVESTMENTS_SHEET + "\"." };
  }

  clearOldBelowCdLayout_(sheet);
  rewriteWeeklyCdSum_(ss);
  ensureCdInterestColumns_(ss, sheet);
  pinCdTable_(ss, sheet);
  ensureCdInterestLog_(ss, sheet);
  writeCdValueFormulas_(sheet);
  ensureCdCurrentNamedRange_(ss, sheet);
  rewriteOldCdSheetName_(ss);
  rewriteWeeklyCdSum_(ss);

  const itemCol = financingStartCol_(sheet);
  const itemHeader = String(sheet.getRange(DEBTS_HEADER_ROW, itemCol).getValue() || "").trim();
  const needsLayout = itemHeader !== "Item";
  if (needsLayout || forceRefresh) {
    writeFinancingLayout_(sheet, !needsLayout);
  }
  ensureFinancingTable_(ss, sheet);
  ensureDebtNamedRanges_(ss, sheet);
  ensureFinancingChart_(sheet);

  let weeklyCount = 0;
  getExistingWeekSheetNames_(ss).forEach(name => {
    const weekly = ss.getSheetByName(name);
    if (!weekly) return;
    if (ensureWeeklyFinancingSnippet_(weekly)) weeklyCount++;
  });

  if (needsLayout) {
    return {
      ok: true,
      message:
        "Financing is its own table to the right of the CDs.\n\n" +
        "Log monthly CD interest under CD INTEREST LOG. Amount stays what you deposited; " +
        "Current value and weekly CD's: both include posted interest.\n\n" +
        "A short financing reminder is under Savings breakdown on " + weeklyCount + " weekly tab(s)."
    };
  }
  return {
    ok: true,
    message:
      "Investments tracker refreshed.\n\n" +
      "Weekly CD's: uses Current value (original + logged interest). " +
      "Financing reminder is on " + weeklyCount + " tab(s)."
  };
}

function clearOldBelowCdLayout_(sheet) {
  const a10 = String(sheet.getRange("A10").getValue() || "");
  const a11 = String(sheet.getRange("A11").getValue() || "");
  if (a11 !== DEBTS_HEADER && a10.indexOf("Financing is this block") === -1) return;
  unmergeQuiet_(sheet.getRange("A10:L29"));
  sheet.getRange("A10:L29").clear();
}

function findCdInterestLogBannerRow_(sheet) {
  const last = Math.max(sheet.getLastRow(), 20);
  const vals = sheet.getRange(1, 1, last, 1).getValues();
  for (let i = 0; i < vals.length; i++) {
    if (String(vals[i][0] || "").trim() === CD_INTEREST_HEADER) return i + 1;
  }
  return 0;
}

function findCdLastDataRow_(sheet) {
  const logAt = findCdInterestLogBannerRow_(sheet);
  const lookEnd = logAt ? Math.max(logAt - 2, 2) : 20;
  const numRows = Math.max(lookEnd - 1, 1);
  const values = sheet.getRange(2, 1, numRows, 8).getValues();
  let last = 1;
  values.forEach((row, i) => {
    if (row.some(v => v !== "" && v !== null)) last = i + 2;
  });
  const floor = Math.max(last, 8);
  return logAt ? Math.min(floor, logAt - 2) : floor;
}

function cdTableEndColIndex_(sheet) {
  return String(sheet.getRange(1, 11).getValue() || "").trim() === CD_CURRENT_COL_NAME ? 11 : 9;
}

function pinCdTable_(ss, sheet) {
  const last = findCdLastDataRow_(sheet);
  let tableName = CD_TABLE_NAME;
  try {
    const table = findSheetTable_(ss, sheet, CD_TABLE_NAME) ||
      findSheetTableStartingAt_(ss, sheet, 0, 0) ||
      findSheetTable_(ss, sheet, "Certificates of Deposits");
    if (table) {
      tableName = table.name || CD_TABLE_NAME;
      Sheets.Spreadsheets.batchUpdate({
        requests: [{
          updateTable: {
            table: {
              tableId: table.tableId,
              range: {
                sheetId: sheet.getSheetId(),
                startRowIndex: 0,
                endRowIndex: last,
                startColumnIndex: 0,
                endColumnIndex: cdTableEndColIndex_(sheet)
              }
            },
            fields: "range"
          }
        }]
      }, ss.getId());
    }
  } catch (err) {
    Logger.log("Could not pin CD table: " + err);
  }
  return tableName;
}

function ensureCdCurrentNamedRange_(ss, sheet) {
  const last = findCdLastDataRow_(sheet);
  const range = sheet.getRange(2, 11, Math.max(last - 1, 1), 1);
  const existing = ss.getNamedRanges().filter(n => n.getName() === "Cd_Current")[0];
  if (existing) existing.setRange(range);
  else ss.setNamedRange("Cd_Current", range);
}

function cdSumFormula_() {
  // Do not use table structured refs. Certificates of Deposits[Amount]
  // is a parse error because the table name has spaces. Sum Current value
  // in column K directly so this works even if a named range is missing.
  return "=SUM('" + INVESTMENTS_SHEET.replace(/'/g, "''") + "'!K2:K40)";
}

function rewriteWeeklyCdSum_(ss) {
  const formula = cdSumFormula_();
  const props = PropertiesService.getScriptProperties();
  if (props.getProperty("CD_SUM_FORMULA") === formula) return;
  let pending = false;
  ss.getSheets().forEach(sheet => {
    const pack = sheet.getRange("A8:B8");
    const a8 = String(pack.getValues()[0][0] || "");
    const current = String(pack.getFormulas()[0][1] || "");
    const isCdLabel = /CD/i.test(a8);
    const looksLikeCdTotal =
      current.indexOf("!F2:F") !== -1 ||
      current.indexOf("!K2:K") !== -1 ||
      current.indexOf("[Amount]") !== -1 ||
      current.indexOf("Certificates") !== -1 ||
      current.indexOf("Cd_Current") !== -1 ||
      current.indexOf("[" + CD_CURRENT_COL_NAME + "]") !== -1;
    if (!isCdLabel && !looksLikeCdTotal) return;
    if (current === formula) return;
    pending = true;
    const cell = sheet.getRange("B8");
    cell.setFormula(formula);
    cell.setNumberFormat("$#,##0.00");
  });
  if (!pending) props.setProperty("CD_SUM_FORMULA", formula);
}

function ensureCdInterestColumns_(ss, sheet) {
  const j1 = String(sheet.getRange(1, 10).getValue() || "").trim();
  if (j1 !== CD_INTEREST_COL_NAME) {
    const k1 = String(sheet.getRange(1, 11).getValue() || "").trim();
    if (k1 === "Item" || financingStartCol_(sheet) === 11) {
      sheet.insertColumnsBefore(10, 2);
      SpreadsheetApp.flush();
    }
  }
  sheet.getRange(1, 10).setValue(CD_INTEREST_COL_NAME);
  sheet.getRange(1, 11).setValue(CD_CURRENT_COL_NAME);
  sheet.getRange(1, 10, 1, 2)
    .setFontFamily(WEEKLY_THEME.font)
    .setFontWeight("bold")
    .setFontColor(WEEKLY_THEME.ink)
    .setHorizontalAlignment("center");
  sheet.getRange("F1").setNote("Original deposit. Interest is logged below; Current value includes it.");
  sheet.getRange(1, 11).setNote("Original Amount plus every row in CD INTEREST LOG for this CD Number.");
  try {
    const table = findSheetTable_(ss, sheet, CD_TABLE_NAME) ||
      findSheetTableStartingAt_(ss, sheet, 0, 0) ||
      findSheetTable_(ss, sheet, "Certificates of Deposits");
    if (table) {
      const last = findCdLastDataRow_(sheet);
      Sheets.Spreadsheets.batchUpdate({
        requests: [{
          updateTable: {
            table: {
              tableId: table.tableId,
              range: {
                sheetId: sheet.getSheetId(),
                startRowIndex: 0,
                endRowIndex: last,
                startColumnIndex: 0,
                endColumnIndex: 11
              }
            },
            fields: "range"
          }
        }]
      }, ss.getId());
    }
    const financing = findSheetTable_(ss, sheet, FINANCING_TABLE_NAME);
    if (financing) {
      const start = financingStartCol_(sheet);
      Sheets.Spreadsheets.batchUpdate({
        requests: [{
          updateTable: {
            table: {
              tableId: financing.tableId,
              range: {
                sheetId: sheet.getSheetId(),
                startRowIndex: 0,
                endRowIndex: debtsLastRow_(),
                startColumnIndex: start - 1,
                endColumnIndex: start + DEBTS_NUM_COLS - 1
              }
            },
            fields: "range"
          }
        }]
      }, ss.getId());
    }
  } catch (err) {
    Logger.log("Could not expand CD table for current value: " + err);
  }
}

function ensureCdInterestLog_(ss, sheet) {
  const t = WEEKLY_THEME;
  let bannerRow = findCdInterestLogBannerRow_(sheet);
  if (!bannerRow) {
    bannerRow = Math.max(findCdLastDataRow_(sheet) + 4, 14);
    unmergeQuiet_(sheet.getRange(bannerRow, 1, 1, 4));
    sheet.getRange(bannerRow, 1, 1, 4).merge();
    sheet.getRange(bannerRow, 1).setValue(CD_INTEREST_HEADER);
    sheet.getRange(bannerRow, 1)
      .setFontFamily(t.font)
      .setFontWeight("bold")
      .setFontColor(t.bannerText)
      .setFontSize(12);
    sheet.getRange(bannerRow, 1, 1, 4).setBackground(t.banner);
    sheet.getRange(bannerRow + 1, 1, 1, 4).setValues([[
      "Date", "CD Number", "Interest", "Note"
    ]]);
    sheet.getRange(bannerRow + 1, 1, 1, 4)
      .setFontFamily(t.font)
      .setFontWeight("bold")
      .setFontColor(t.ink)
      .setBackground(t.week)
      .setHorizontalAlignment("center");
    sheet.getRange(bannerRow, 1).setNote(
      "One row per interest posting. Weekly CD's: sums Current value, not the original Amount."
    );
  }

  const headerRow = bannerRow + 1;
  const firstData = headerRow + 1;
  const lastData = firstData + CD_INTEREST_LOG_ROWS - 1;
  sheet.getRange(firstData, 1, CD_INTEREST_LOG_ROWS, 1).setNumberFormat("M/d/yyyy");
  sheet.getRange(firstData, 3, CD_INTEREST_LOG_ROWS, 1).setNumberFormat("$#,##0.00");
  sheet.getRange(firstData, 1, CD_INTEREST_LOG_ROWS, 4)
    .setFontFamily(t.font)
    .setFontColor(t.ink);

  try {
    const cdLast = findCdLastDataRow_(sheet);
    const cdRule = SpreadsheetApp.newDataValidation()
      .requireValueInRange(sheet.getRange("G2:G" + Math.max(cdLast, 50)), true)
      .setAllowInvalid(true)
      .build();
    sheet.getRange(firstData, 2, CD_INTEREST_LOG_ROWS, 1).setDataValidation(cdRule);
  } catch (err) {
    Logger.log("CD interest dropdown skipped: " + err);
  }

  try {
    const defs = [
      ["CdInterest_CD", "B" + firstData + ":B" + lastData],
      ["CdInterest_Posted", "C" + firstData + ":C" + lastData]
    ];
    const existing = ss.getNamedRanges();
    defs.forEach(([name, a1]) => {
      const range = sheet.getRange(a1);
      const found = existing.filter(n => n.getName() === name)[0];
      if (found) found.setRange(range);
      else ss.setNamedRange(name, range);
    });
  } catch (err) {
    Logger.log("CD interest named ranges skipped: " + err);
  }

  try {
    const range = {
      sheetId: sheet.getSheetId(),
      startRowIndex: headerRow - 1,
      endRowIndex: lastData,
      startColumnIndex: 0,
      endColumnIndex: 4
    };
    const existingTable = findSheetTable_(ss, sheet, CD_INTEREST_TABLE);
    if (existingTable) {
      Sheets.Spreadsheets.batchUpdate({
        requests: [{
          updateTable: {
            table: { tableId: existingTable.tableId, range: range },
            fields: "range"
          }
        }]
      }, ss.getId());
    } else {
      Sheets.Spreadsheets.batchUpdate({
        requests: [{
          addTable: {
            table: {
              name: CD_INTEREST_TABLE,
              range: range
            }
          }
        }]
      }, ss.getId());
    }
  } catch (err) {
    Logger.log("CD interest table skipped: " + err);
  }
}

function writeCdValueFormulas_(sheet) {
  const last = findCdLastDataRow_(sheet);
  if (last < 2) return;
  for (let row = 2; row <= last; row++) {
    sheet.getRange(row, 10).setFormula(
      "=IF($G" + row + "=\"\",\"\",SUMIF(CdInterest_CD,$G" + row + ",CdInterest_Posted))"
    );
    sheet.getRange(row, 11).setFormula(
      "=IF($F" + row + "=\"\",\"\",$F" + row + "+N($J" + row + "))"
    );
  }
  sheet.getRange(2, 10, last - 1, 2).setNumberFormat("$#,##0.00");
}

function writeFinancingLayout_(sheet, preserveInputs) {
  const t = WEEKLY_THEME;
  const last = debtsLastRow_();
  const c0 = financingStartCol_(sheet);
  const spacerCol = Math.max(c0 - 1, 10);
  const original = colA1_(c0 + 4);
  const monthly = colA1_(c0 + 5);
  const paid = colA1_(c0 + 7);
  const remaining = colA1_(c0 + 8);
  const status = colA1_(c0 + 10);

  sheet.setColumnWidth(spacerCol, 14);
  sheet.getRange(1, spacerCol, 40, 1).setBackground(t.spacer);

  const headers = [
    "Item", "Account", "First payment", "Term (mo)", "Original", "Monthly",
    "Payments made", "Paid so far", "Remaining", "% done", "Status", "Progress"
  ];
  const headerRange = sheet.getRange(DEBTS_HEADER_ROW, c0, 1, headers.length);
  headerRange.setValues([headers]);
  headerRange.setFontFamily(t.font).setFontWeight("bold").setFontColor(t.ink);
  headerRange.setBackground(t.ess);
  headerRange.setHorizontalAlignment("center");

  for (let row = DEBTS_FIRST_ROW; row <= last; row++) {
    writeDebtRowFormulas_(sheet, row, preserveInputs);
  }

  sheet.getRange(DEBTS_FIRST_ROW, c0 + 2, DEBTS_NUM_ROWS, 1).setNumberFormat("M/d/yyyy");
  sheet.getRange(DEBTS_FIRST_ROW, c0 + 3, DEBTS_NUM_ROWS, 1).setNumberFormat("0");
  sheet.getRange(DEBTS_FIRST_ROW, c0 + 4, DEBTS_NUM_ROWS, 2).setNumberFormat("$#,##0.00");
  sheet.getRange(DEBTS_FIRST_ROW, c0 + 6, DEBTS_NUM_ROWS, 1).setNumberFormat("0");
  sheet.getRange(DEBTS_FIRST_ROW, c0 + 7, DEBTS_NUM_ROWS, 2).setNumberFormat("$#,##0.00");
  sheet.getRange(DEBTS_FIRST_ROW, c0 + 9, DEBTS_NUM_ROWS, 1).setNumberFormat("0%");
  sheet.getRange(DEBTS_FIRST_ROW, c0, DEBTS_NUM_ROWS, DEBTS_NUM_COLS)
    .setFontFamily(t.font)
    .setFontColor(t.ink)
    .setBackground(t.white);

  const snapRow = last + 2;
  unmergeQuiet_(sheet.getRange(snapRow, c0, 6, DEBTS_NUM_COLS));
  sheet.getRange(snapRow, c0, 1, DEBTS_NUM_COLS).merge();
  sheet.getRange(snapRow, c0).setValue(
    "CDs stay in the table on the left. This table is financing. " +
    "Type a new CD under Date Bought. Type a financed item here (Item / first payment / term / original)."
  );
  sheet.getRange(snapRow, c0).setFontFamily(t.font).setFontSize(9).setFontColor(t.mute).setWrap(true);
  sheet.getRange(snapRow, c0, 1, DEBTS_NUM_COLS).setBackground(t.paper);
  sheet.setRowHeight(snapRow, 36);

  sheet.getRange(snapRow + 1, c0, 1, 3).merge();
  sheet.getRange(snapRow + 1, c0).setValue("ACTIVE SNAPSHOT");
  sheet.getRange(snapRow + 1, c0).setFontFamily(t.font).setFontWeight("bold").setFontColor(t.bannerText);
  sheet.getRange(snapRow + 1, c0, 1, 3).setBackground(t.banner);

  const paidRange = paid + DEBTS_FIRST_ROW + ":" + paid + last;
  const remainRange = remaining + DEBTS_FIRST_ROW + ":" + remaining + last;
  const monthlyRange = monthly + DEBTS_FIRST_ROW + ":" + monthly + last;
  const originalRange = original + DEBTS_FIRST_ROW + ":" + original + last;
  const statusRange = status + DEBTS_FIRST_ROW + ":" + status + last;

  sheet.getRange(snapRow + 2, c0).setValue("Paid so far");
  sheet.getRange(snapRow + 2, c0 + 1).setFormula("=SUM(" + paidRange + ")");
  sheet.getRange(snapRow + 3, c0).setValue("Still owed");
  sheet.getRange(snapRow + 3, c0 + 1).setFormula("=SUMIF(" + statusRange + ",\"Active\"," + remainRange + ")");
  sheet.getRange(snapRow + 4, c0).setValue("Monthly hit");
  sheet.getRange(snapRow + 4, c0 + 1).setFormula("=SUMIF(" + statusRange + ",\"Active\"," + monthlyRange + ")");
  sheet.getRange(snapRow + 5, c0).setValue("Overall paid");
  sheet.getRange(snapRow + 5, c0 + 1).setFormula("=IFERROR(SUM(" + paidRange + ")/SUM(" + originalRange + "),0)");
  sheet.getRange(snapRow + 2, c0 + 2).setFormula(
    "=IF(SUM(" + colA1_(c0 + 1) + (snapRow + 2) + ":" + colA1_(c0 + 1) + (snapRow + 3) +
    ")=0,\"\",SPARKLINE({" + colA1_(c0 + 1) + (snapRow + 2) + "," + colA1_(c0 + 1) + (snapRow + 3) +
    "},{\"charttype\",\"pie\";\"color1\",\"" + t.ll + "\";\"color2\",\"#C4B8A8\"}))"
  );
  sheet.getRange(snapRow + 5, c0 + 2).setFormula(
    "=IF(" + colA1_(c0 + 1) + (snapRow + 5) + "=\"\",\"\",SPARKLINE(" +
    colA1_(c0 + 1) + (snapRow + 5) + ",{\"charttype\",\"bar\";\"max\",1;\"color1\",\"" + t.ll + "\"}))"
  );

  sheet.getRange(snapRow + 2, c0, 4, 1).setFontFamily(t.font).setFontColor(t.mute);
  sheet.getRange(snapRow + 2, c0 + 1, 3, 1).setNumberFormat("$#,##0.00");
  sheet.getRange(snapRow + 5, c0 + 1).setNumberFormat("0%");
  sheet.getRange(snapRow + 2, c0, 4, 3).setBackground(t.paper).setFontFamily(t.font);
  sheet.getRange(snapRow + 2, c0 + 1, 4, 1).setFontWeight("bold").setFontColor(t.ink);

  sheet.setColumnWidth(c0 + 9, 72);
  sheet.setColumnWidth(c0 + 10, 88);
  sheet.setColumnWidth(c0 + 11, 140);

  sheet.getRange(1, c0).setNote(
    "Financing table. Not part of Certificates of Deposit. Add rows here for things you are paying off."
  );
}

function writeDebtRowFormulas_(sheet, row, preserveInputs) {
  const start = financingStartCol_(sheet);
  const origCol = start + 4;
  const monthCol = start + 5;
  const payCol = start + 6;
  const origA1 = "$" + colA1_(origCol) + row;
  const termA1 = "$" + colA1_(start + 3) + row;
  const dateA1 = "$" + colA1_(start + 2) + row;
  const monthA1 = "$" + colA1_(monthCol) + row;
  const payA1 = "$" + colA1_(payCol) + row;
  const paidA1 = colA1_(start + 7) + row;
  const remainA1 = colA1_(start + 8) + row;
  const pctA1 = colA1_(start + 9) + row;
  const itemA1 = "$" + colA1_(start) + row;

  const monthly = sheet.getRange(row, monthCol);
  const payments = sheet.getRange(row, payCol);

  if (!preserveInputs || isEmptyOrOurFormula_(monthly, colA1_(origCol) + row)) {
    monthly.setFormula(
      "=IF(OR(" + origA1 + "=\"\"," + termA1 + "=\"\"),\"\"," + origA1 + "/" + termA1 + ")"
    );
  }
  if (!preserveInputs || isEmptyOrOurFormula_(payments, "DATEDIF")) {
    payments.setFormula(
      "=IF(OR(" + dateA1 + "=\"\"," + termA1 + "=\"\"),\"\"," +
      "IF(TODAY()<" + dateA1 + ",0,MIN(" + termA1 + ",DATEDIF(" + dateA1 + ",TODAY(),\"M\")+1)))"
    );
  }

  sheet.getRange(row, start + 7).setFormula(
    "=IF(" + origA1 + "=\"\",\"\",MIN(" + origA1 + ",N(" + payA1 + ")*N(" + monthA1 + ")))"
  );
  sheet.getRange(row, start + 8).setFormula(
    "=IF(" + origA1 + "=\"\",\"\",MAX(0," + origA1 + "-" + paidA1 + "))"
  );
  sheet.getRange(row, start + 9).setFormula(
    "=IF(N(" + origA1 + ")=0,\"\"," + paidA1 + "/" + origA1 + ")"
  );
  sheet.getRange(row, start + 10).setFormula(
    "=IF(" + itemA1 + "=\"\",\"\"," +
    "IF(OR(N(" + payA1 + ")>=N(" + termA1 + "),N(" + remainA1 + ")<=0.005),\"Paid off\",\"Active\"))"
  );
  sheet.getRange(row, start + 11).setFormula(
    "=IF(" + pctA1 + "=\"\",\"\",SPARKLINE(" + pctA1 +
    ",{\"charttype\",\"bar\";\"max\",1;\"color1\",\"" + WEEKLY_THEME.ll + "\"}))"
  );
}

function isEmptyOrOurFormula_(cell, marker) {
  const formula = cell.getFormula();
  if (formula) return formula.indexOf(marker) !== -1;
  const value = cell.getValue();
  return value === "" || value === null;
}

function ensureDebtNamedRanges_(ss, sheet) {
  const last = debtsLastRow_();
  const start = financingStartCol_(sheet);
  const defs = [
    ["Debts_Item", colA1_(start) + DEBTS_FIRST_ROW + ":" + colA1_(start) + last],
    ["Debts_Monthly", colA1_(start + 5) + DEBTS_FIRST_ROW + ":" + colA1_(start + 5) + last],
    ["Debts_Remaining", colA1_(start + 8) + DEBTS_FIRST_ROW + ":" + colA1_(start + 8) + last],
    ["Debts_Pct", colA1_(start + 9) + DEBTS_FIRST_ROW + ":" + colA1_(start + 9) + last],
    ["Debts_Status", colA1_(start + 10) + DEBTS_FIRST_ROW + ":" + colA1_(start + 10) + last]
  ];
  const existing = ss.getNamedRanges();
  defs.forEach(([name, a1]) => {
    const range = sheet.getRange(a1);
    const found = existing.filter(n => n.getName() === name)[0];
    if (found) found.setRange(range);
    else ss.setNamedRange(name, range);
  });
}

function financingGridRange_(sheet) {
  const start = financingStartCol_(sheet);
  return {
    sheetId: sheet.getSheetId(),
    startRowIndex: DEBTS_HEADER_ROW - 1,
    endRowIndex: debtsLastRow_(),
    startColumnIndex: start - 1,
    endColumnIndex: start + DEBTS_NUM_COLS - 1
  };
}

function ensureFinancingTable_(ss, sheet) {
  const range = financingGridRange_(sheet);
  try {
    const existing = findSheetTable_(ss, sheet, FINANCING_TABLE_NAME);
    if (existing) {
      Sheets.Spreadsheets.batchUpdate({
        requests: [{
          updateTable: {
            table: { tableId: existing.tableId, range: range },
            fields: "range"
          }
        }]
      }, ss.getId());
      return;
    }
    Sheets.Spreadsheets.batchUpdate({
      requests: [{
        addTable: {
          table: {
            name: FINANCING_TABLE_NAME,
            range: range
          }
        }
      }]
    }, ss.getId());
  } catch (err) {
    Logger.log("Financing table skipped: " + err);
  }
}

function listSheetTables_(ss, sheet) {
  const data = Sheets.Spreadsheets.get(ss.getId(), {
    fields: "sheets(properties(sheetId,title),tables)"
  });
  const entry = (data.sheets || []).filter(s => s.properties.sheetId === sheet.getSheetId())[0];
  return (entry && entry.tables) ? entry.tables : [];
}

function findSheetTable_(ss, sheet, name) {
  return listSheetTables_(ss, sheet).filter(t => t.name === name)[0] || null;
}

function findSheetTableStartingAt_(ss, sheet, startRow, startCol) {
  return listSheetTables_(ss, sheet).filter(t => {
    const r = t.range || {};
    return r.startRowIndex === startRow && r.startColumnIndex === startCol;
  })[0] || null;
}

function ensureFinancingChart_(sheet) {
  const title = "Financing progress";
  const already = sheet.getCharts().some(chart => {
    try {
      return chart.getOptions().get("title") === title;
    } catch (err) {
      return false;
    }
  });
  if (already) return;

  const snapPaidRow = debtsLastRow_() + 4;
  const start = financingStartCol_(sheet);
  const range = sheet.getRange(snapPaidRow, start, 2, 2);
  try {
    const chart = sheet.newChart()
      .setChartType(Charts.ChartType.PIE)
      .addRange(range)
      .setOption("title", title)
      .setOption("pieHole", 0.55)
      .setOption("legend", { position: "bottom" })
      .setOption("pieSliceText", "percentage")
      .setOption("colors", [WEEKLY_THEME.ll, "#C4B8A8"])
      .setOption("backgroundColor", WEEKLY_THEME.paper)
      .setOption("titleTextStyle", { color: WEEKLY_THEME.ink, fontName: WEEKLY_THEME.font, fontSize: 12 })
      .setPosition(snapPaidRow, start + 4, 0, 0)
      .build();
    sheet.insertChart(chart);
  } catch (err) {
    Logger.log("Financing chart skipped: " + err);
  }
}

function ensureWeeklyFinancingSnippet_(sheet) {
  if (!isCurrentWeeklySheet_(sheet.getName())) return false;

  const start = WEEKLY_FINANCING_ROW;
  const labelCell = sheet.getRange(start, 1);
  const label = String(labelCell.getValue() || "").trim();
  if (label && label !== DEBTS_HEADER) return false;

  const firstInstall = label !== DEBTS_HEADER;
  const t = WEEKLY_THEME;
  const r = start;

  sheet.getRange(r, 1).setValue(DEBTS_HEADER);
  sheet.getRange(r, 2).setValue("still owed");
  sheet.getRange(r, 3).setValue("/mo");
  sheet.getRange(r + 1, 1).setFormula(
    "=IFERROR(INDEX(FILTER(Debts_Item,Debts_Status=\"Active\"),1),\"None\")"
  );
  sheet.getRange(r + 1, 2).setFormula(
    "=IF(OR(A" + (r + 1) + "=\"\",A" + (r + 1) + "=\"None\"),\"\"," +
    "IFERROR(INDEX(FILTER(Debts_Remaining,Debts_Status=\"Active\"),1),\"\"))"
  );
  sheet.getRange(r + 1, 3).setFormula(
    "=IF(OR(A" + (r + 1) + "=\"\",A" + (r + 1) + "=\"None\"),\"\"," +
    "IFERROR(INDEX(FILTER(Debts_Monthly,Debts_Status=\"Active\"),1),\"\"))"
  );
  sheet.getRange(r + 2, 1).setValue("% done");
  sheet.getRange(r + 2, 2).setFormula(
    "=IF(OR(A" + (r + 1) + "=\"\",A" + (r + 1) + "=\"None\"),\"\"," +
    "IFERROR(INDEX(FILTER(Debts_Pct,Debts_Status=\"Active\"),1),\"\"))"
  );
  sheet.getRange(r + 2, 3).setFormula(
    "=IF(N(B" + (r + 2) + ")=0,\"\",SPARKLINE(B" + (r + 2) +
    ",{\"charttype\",\"bar\";\"max\",1;\"color1\",\"" + t.savingsCat + "\"}))"
  );
  sheet.getRange(r + 3, 1).setValue("Monthly hit");
  sheet.getRange(r + 3, 2).setFormula(
    "=IFERROR(LET(total,SUMIF(Debts_Status,\"Active\",Debts_Monthly),IF(total=0,\"\",total)),\"\")"
  );
  sheet.getRange(r + 3, 3).clearContent();

  sheet.getRange(r + 1, 2, 1, 2).setNumberFormat("$#,##0.00");
  sheet.getRange(r + 2, 2).setNumberFormat("0%");
  sheet.getRange(r + 3, 2).setNumberFormat("$#,##0.00");

  if (firstInstall) {
    sheet.getRange(r, 1, 1, 3)
      .setBackground(t.ess)
      .setFontFamily(t.font)
      .setFontColor(t.ink)
      .setFontWeight("bold");
    sheet.getRange(r + 1, 1, 3, 3)
      .setBackground(t.paper)
      .setFontFamily(t.font)
      .setFontColor(t.ink)
      .setFontWeight("normal");
    sheet.getRange(r + 2, 1).setFontColor(t.mute).setFontWeight("normal");
    sheet.getRange(r + 3, 1).setFontColor(t.mute).setFontWeight("normal");
    sheet.getRange(r, 2, 1, 2).setFontWeight("normal").setFontColor(t.mute);
  }
  return true;
}

function rewriteOldCdSheetName_(ss) {
  ss.getSheets().forEach(sheet => {
    const cell = sheet.getRange("B8");
    const formula = cell.getFormula();
    if (!formula || formula.indexOf(OLD_CD_SHEET) === -1) return;
    cell.setFormula(formula.split(OLD_CD_SHEET).join(INVESTMENTS_SHEET));
  });
}
