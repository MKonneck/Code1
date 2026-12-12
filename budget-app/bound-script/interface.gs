function onOpen(e) {
  SpreadsheetApp.getUi()
    .createMenu('Functions')
    .addItem('Run Spreadsheet', 'importTxEmails')
    .addItem('Generate Next Month Sheets', 'generateNextMonthSheets')
    .addItem('Install / refresh card tracking', 'installCardTracking')
    .addItem('Apply Ignore type to all weeks', 'applyIgnoreTypeMigration')
    .addItem('Build / rebuild Summary page', 'buildSummarySheet')
    .addItem('Set up / refresh investments & financing', 'installFinancingTracker')
    .addItem('Install snapshot reminders', 'installSnapshotAutomation')
    .addItem('Send reminders now', 'sendRemindersNow')
    .addSeparator()
    .addItem('Error Summary', 'sendErrorSummaryEmail')
    .addSeparator()
    .addItem('Show Import Log', 'showImportLog')
    .addItem('Hide Import Log', 'hideImportLog')
    .addItem('Reprocess Selected ImportLog Rows', 'reprocessSelectedImportLogRows')
    .addSeparator()
    .addItem('Preview Duplicate Removal', 'previewDedupeOnSheetPrompt')
    .addItem('Remove Duplicates (Final)', 'deleteDuplicatesOnSheetPrompt')
    .addToUi();
  try {
    maybeBuildSummaryOnOpen_();
  } catch (err) {
    Logger.log("Summary on open skipped: " + err);
  }
  // Financing setup rewrites the CD total once, and skips the rest when it is already installed.
  maybeSetupFinancingOnOpen_();
  try {
    ensureBudgetAutomationTriggers_();
  } catch (err) {
    Logger.log("Could not install noon job from onOpen: " + err);
  }
}

function onEdit(e) {
  handleCardTrackingEdit_(e);
  handleSummaryEdit_(e);
  noteBudgetCacheEdit_(e);
}

/** Drop the phone app's 15-second read cache when a log, balance, or goal cell changes. */
function noteBudgetCacheEdit_(e) {
  try {
    if (typeof webappCacheBump_ !== "function" || !e || !e.range) return;
    const col = e.range.getColumn();
    const row = e.range.getRow();
    const name = e.range.getSheet().getName();
    const log = row >= LOG_FIRST_ROW && row <= LOG_LAST_ROW && col >= LOG_START_COL && col <= LOG_START_COL + 6;
    const snapshot = col <= 3 && row <= 73;
    if (!log && !snapshot && name !== "Savings Goals" && name !== "Logged Subscriptions") return;
    webappCacheBump_();
  } catch (err) {}
}

/**
 * Duplicates the weekly tab you are on for matching names in Weeks.
 * Transaction log and this period's actual income (C21) are cleared.
 * Layout, charts, and savings from B33 down are kept (goals + all-time progress).
 */
function generateNextMonthSheets() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const ui = SpreadsheetApp.getUi();
  const templateSheet = ss.getActiveSheet();

  if (!isCurrentWeeklySheet_(templateSheet.getName())) {
    ui.alert("Open the weekly tab you want to copy (for example 'Aug 21 - 2'), then run this again.");
    return;
  }

  const weeksSheet = ss.getSheetByName(WEEKS_SHEET);
  if (!weeksSheet) {
    ui.alert("No sheet named \"" + WEEKS_SHEET + "\" found.");
    return;
  }

  const weekNames = getWeekSheetNames_(weeksSheet);
  if (weekNames.length === 0) {
    ui.alert("The Weeks sheet has no week names yet.");
    return;
  }

  const suggestion = guessNextWeeksQuery_(ss, weekNames, templateSheet.getName());
  const promptLines = [
    "This duplicates the tab you are on: same layout, charts, savings, and financing reminder.",
    "Transactions and C21 are cleared. Gun / Kitchen / all-time savings stay.",
    "",
    "Type a Weeks name, like Sept 18 for that pair, or Sept for every September week."
  ];
  if (suggestion) {
    promptLines.push("", "Next unused pair looks like: " + suggestion);
  }

  const response = ui.prompt(
    "Generate week sheets",
    promptLines.join("\n"),
    ui.ButtonSet.OK_CANCEL
  );
  if (response.getSelectedButton() !== ui.Button.OK) return;
  const query = response.getResponseText().trim();
  if (!query) {
    ui.alert("Enter a Weeks name (for example Sept 18).");
    return;
  }

  const q = query.toLowerCase();
  const newSheetNames = weekNames.filter(n => n.toLowerCase().includes(q));

  if (newSheetNames.length === 0) {
    ui.alert("No Weeks rows matched \"" + query + "\". Check column C on the Weeks sheet.");
    return;
  }

  let createdCount = 0;
  let skipped = [];
  let firstCreated = "";
  let insertAt = templateSheet.getIndex() + 1;

  newSheetNames.forEach(name => {
    if (ss.getSheetByName(name)) {
      skipped.push(name);
      return;
    }
    const copy = templateSheet.copyTo(ss);
    prepareClonedWeeklySheet_(copy, name);
    ss.setActiveSheet(copy);
    ss.moveActiveSheet(insertAt);
    insertAt++;
    if (!firstCreated) firstCreated = name;
    createdCount++;
  });

  if (firstCreated) {
    ss.setActiveSheet(ss.getSheetByName(firstCreated));
  }
  refreshCardReconcilePanels_(ss);

  let msg = "Created " + createdCount + " sheet(s) from " + templateSheet.getName() + ".";
  if (skipped.length) {
    msg += "\n\nAlready existed (left alone): " + skipped.join(", ");
  }
  ui.alert(msg);
}

function isCurrentWeeklySheet_(name) {
  return / - [12]$/.test(String(name || ""));
}

function getWeekSheetNames_(weeksSheet) {
  const lastRow = weeksSheet.getLastRow();
  if (lastRow < 2) return [];
  return weeksSheet
    .getRange("C2:C" + lastRow)
    .getValues()
    .flat()
    .map(n => String(n || "").trim())
    .filter(n => isCurrentWeeklySheet_(n));
}

function guessNextWeeksQuery_(ss, weekNames, currentName) {
  const idx = weekNames.indexOf(currentName);
  const start = idx >= 0 ? idx + 1 : 0;
  for (let i = start; i < weekNames.length; i++) {
    if (!ss.getSheetByName(weekNames[i])) {
      return weekNames[i].replace(/\s-\s[12]$/, "");
    }
  }
  return "";
}

function prepareClonedWeeklySheet_(copy, newName) {
  copy.setName(newName);
  copy.setTabColor(newName.endsWith(" - 2") ? "#5B7C99" : "#3D6B4F");
  copy.getRange("X1").setFormula('=CELL("sheet", A1)');
  updatePayPeriodBanner_(copy);
  clearWeeklyTransactions_(copy);
  clearAccountSnapshots_(copy);
  copy.getRange(ACTUAL_INCOME_ROW, ACTUAL_INCOME_COL).clearContent();
  // B33+ goals and labels copy as-is. B35/D37 were month-filtered; make them
  // all-time savings transfers through this week's start date.
  copy.getRange("B35").setFormula(allTimeSavingsTransfersFormula_());
  if (copy.getRange("D37").getFormula()) {
    copy.getRange("D37").setFormula(allTimeSavingsTransfersFormula_());
  }
  SpreadsheetApp.flush();
  retargetChartsIfNeeded_(copy);
  ensureCardTrackingOnSheet_(copy);
  ensureWeeklyFinancingSnippet_(copy);
}

function updatePayPeriodBanner_(sheet) {
  const name = sheet.getName();
  const pair = name.replace(/\s-\s[12]$/, "");
  const weekNum = name.slice(-1);
  sheet.getRange("A2").setValue(
    "Pay period " + pair + " · week " + weekNum + " of 2 · spend from the last deposit, not the next one"
  );
}

function clearWeeklyTransactions_(sheet) {
  const lastRow = Math.max(sheet.getLastRow(), 4);
  // H–N. LOG_NUM_COLS stops at M; column N is the savings-goal For tag.
  const log = sheet.getRange(4, LOG_START_COL, lastRow - 3, LOG_NUM_COLS + 1);
  log.clearContent();
  log.setBackground(null);
}

function clearAccountSnapshots_(sheet) {
  const range = sheet.getRange("B4:B7");
  range.clearContent();
  range.setNumberFormat("$#,##0.00");
  // B62 is a typed start-balance override. A cloned week must not keep the template's.
  const override = sheet.getRange("B62");
  override.clearContent();
  override.setNumberFormat("$#,##0.00");
}

function allTimeSavingsTransfersFormula_() {
  return (
    "=IFERROR(LET(" +
    "_cutoff,$B$1," +
    "_raw,FILTER(Weeks!$C$2:$C$200,(Weeks!$A$2:$A$200<>\"\")*(Weeks!$A$2:$A$200<=_cutoff))," +
    "_sheets,TOCOL(_raw,1)," +
    "SUM(BYROW(_sheets,LAMBDA(s,IFERROR(SUMIF(" +
    "INDIRECT(\"'\"&s&\"'!$K$4:$K$212\"),\"Savings Transfer\"," +
    "INDIRECT(\"'\"&s&\"'!$J$4:$J$212\")),0))))),0)"
  );
}

function retargetChartsIfNeeded_(sheet) {
  sheet.getCharts().forEach(chart => {
    const ranges = chart.getRanges();
    if (!ranges.some(r => r.getSheet().getName() !== sheet.getName())) return;
    let builder = chart.modify().clearRanges();
    ranges.forEach(r => {
      builder = builder.addRange(sheet.getRange(r.getA1Notation()));
    });
    sheet.updateChart(builder.build());
  });
}

/**
 * Preview duplicate removal on a sheet.
 * Highlights duplicate rows but does NOT delete anything.
 */
function previewDedupeOnSheetPrompt() {
  const ui = SpreadsheetApp.getUi();

  // List all sheets so user knows options
  const sheets = SpreadsheetApp.getActive().getSheets();
  const names = sheets.map(s => s.getName()).join(", ");

  const response = ui.prompt(
    "Preview Duplicate Detection",
    "Which weekly sheet do you want to preview?\n\nAvailable sheets:\n" + names,
    ui.ButtonSet.OK_CANCEL
  );

  if (response.getSelectedButton() !== ui.Button.OK) {
    ui.alert("Preview cancelled.");
    return;
  }

  const sheetName = response.getResponseText().trim();
  previewDedupeOnSheet(sheetName);
}

/**
 * Highlights duplicates in the sheet without deleting them.
 */
function previewDedupeOnSheet(sheetName) {
  const ss = SpreadsheetApp.getActive();
  const sheet = ss.getSheetByName(sheetName);

  if (!sheet) {
    SpreadsheetApp.getUi().alert("Sheet not found: " + sheetName);
    return;
  }

  const startRow = 4;
  const dateCol = LOG_START_COL;
  const merchantCol = LOG_START_COL + 1;
  const amountCol = LOG_START_COL + 2;

  const lastRow = sheet.getLastRow();
  if (lastRow < startRow) {
    SpreadsheetApp.getUi().alert("No data rows on " + sheetName);
    return;
  }

  const numRows = lastRow - startRow + 1;
  const block = sheet.getRange(startRow, dateCol, numRows, LOG_NUM_COLS);
  block.setBackground(null);
  const values = sheet.getRange(startRow, dateCol, numRows, 3).getValues();

  const seen = {};
  let duplicates = [];

  for (let i = 0; i < values.length; i++) {
    const [date, merchant, amount] = values[i];

    // Skip blank or protected merchants
    if (
      (!date && !merchant && !amount) ||
      DUPLICATE_PROTECTION_MERCHANTS.includes(String(merchant).trim())
    ) {
      continue;
    }

    const dateStr =
      date instanceof Date
        ? Utilities.formatDate(date, Session.getScriptTimeZone(), "yyyy-MM-dd")
        : String(date).trim();

    const merchantStr = String(merchant).trim();
    const amountNum = Number(amount) || 0;

    const key = `${dateStr}||${merchantStr}||${amountNum.toFixed(2)}`;

    if (seen[key]) {
      duplicates.push(startRow + i);
    } else {
      seen[key] = true;
    }
  }

  if (duplicates.length) {
    const backgrounds = values.map(() => Array(LOG_NUM_COLS).fill(null));
    duplicates.forEach(row => {
      const line = backgrounds[row - startRow];
      if (!line) return;
      for (let c = 0; c < LOG_NUM_COLS; c++) line[c] = "#ffe599";
    });
    block.setBackgrounds(backgrounds);
  }

  SpreadsheetApp.getUi().alert(
    `Preview complete!\n${duplicates.length} duplicates highlighted on ${sheetName}.`
  );
}

/**
 * Ask the user which sheet to dedupe, then remove duplicate transactions.
 * Duplicates = same (Date, Merchant, Amount), EXCEPT merchants protected by rules.
 */
function deleteDuplicatesOnSheetPrompt() {
  const ui = SpreadsheetApp.getUi();

  const sheets = SpreadsheetApp.getActive().getSheets();
  const names = sheets.map(s => s.getName()).join(", ");

  const response = ui.prompt(
    "Final Duplicate Removal",
    "Which weekly sheet should be cleaned?\n\nDuplicate log cells are cleared. The rows stay put so the rest of the log does not shift.\n\nAvailable sheets:\n" + names,
    ui.ButtonSet.OK_CANCEL
  );

  if (response.getSelectedButton() !== ui.Button.OK) {
    ui.alert("Operation cancelled.");
    return;
  }

  deleteDuplicatesOnSheet(response.getResponseText().trim());
}

/**
 * Remove duplicates from the specified sheet.
 */
function deleteDuplicatesOnSheet(sheetName) {
  const ss = SpreadsheetApp.getActive();
  const sheet = ss.getSheetByName(sheetName);

  if (!sheet) {
    SpreadsheetApp.getUi().alert("Sheet not found: " + sheetName);
    return;
  }

  const startRow = 4;
  const dateCol = LOG_START_COL;
  const merchantCol = LOG_START_COL + 1;
  const amountCol = LOG_START_COL + 2;

  const lastRow = sheet.getLastRow();
  if (lastRow < startRow) {
    SpreadsheetApp.getUi().alert("No data rows to process.");
    return;
  }

  const numRows = lastRow - startRow + 1;
  // Through column N so a cleared duplicate does not keep a savings For tag.
  const width = LOG_NUM_COLS + 1;
  const block = sheet.getRange(startRow, dateCol, numRows, width);
  block.setBackground(null);
  const values = sheet.getRange(startRow, dateCol, numRows, 3).getValues();

  const seen = {};
  let rowsToDelete = [];

  for (let i = 0; i < values.length; i++) {
    const [date, merchant, amount] = values[i];

    if (
      (!date && !merchant && !amount) ||
      DUPLICATE_PROTECTION_MERCHANTS.includes(String(merchant).trim())
    ) {
      continue;
    }

    const dateStr =
      date instanceof Date
        ? Utilities.formatDate(date, Session.getScriptTimeZone(), "yyyy-MM-dd")
        : String(date).trim();

    const merchantStr = String(merchant).trim();
    const amountNum = Number(amount) || 0;

    const key = `${dateStr}||${merchantStr}||${amountNum.toFixed(2)}`;

    if (seen[key]) {
      rowsToDelete.push(startRow + i);
    } else {
      seen[key] = true;
    }
  }

  if (rowsToDelete.length === 0) {
    SpreadsheetApp.getUi().alert("No duplicates to clear.");
    return;
  }

  // Clear the log cells. Deleting the row would shift later transactions
  // and the fixed H4:N212 window the weekly formulas and the web app use.
  const grid = block.getValues();
  rowsToDelete.forEach(r => {
    const line = grid[r - startRow];
    if (!line) return;
    for (let c = 0; c < line.length; c++) line[c] = "";
  });
  block.setValues(grid);

  SpreadsheetApp.getUi().alert(
    `Cleared ${rowsToDelete.length} duplicate log row(s) on ${sheetName}. The rows stayed in place.`
  );
}

function showImportLog() {
  const ss = SpreadsheetApp.getActive();
  const sh = getOrCreateImportLogSheet_(ss);
  sh.showSheet();
  ss.setActiveSheet(sh);
}

function hideImportLog() {
  const ss = SpreadsheetApp.getActive();
  const sh = ss.getSheetByName(IMPORT_LOG_SHEET);
  if (sh) sh.hideSheet();
}

function reprocessSelectedImportLogRows() {
  const ui = SpreadsheetApp.getUi();
  const ss = SpreadsheetApp.getActive();

  const logSheet = ss.getSheetByName(IMPORT_LOG_SHEET);
  if (!logSheet) {
    ui.alert(`No sheet named "${IMPORT_LOG_SHEET}" found.`);
    return;
  }

  if (ss.getActiveSheet().getName() !== IMPORT_LOG_SHEET) {
    ui.alert(`Go to the "${IMPORT_LOG_SHEET}" sheet and select the row(s) you want to reprocess.`);
    return;
  }

  const range = ss.getActiveRange();
  if (!range) {
    ui.alert("Select at least one row in ImportLog first.");
    return;
  }

  const startRow = range.getRow();
  const numRows = range.getNumRows();

  // Don't allow selecting the header row
  if (startRow === 1) {
    ui.alert("Don’t select the header row. Select row 2 or below.");
    return;
  }

  // Read msgIds from column A for the selected rows
  const msgIds = logSheet.getRange(startRow, 1, numRows, 1).getValues()
    .flat()
    .filter(Boolean)
    .map(String);

  if (msgIds.length === 0) {
    ui.alert("No msgId values found in column A for your selection.");
    return;
  }

  const inboxLabel = GmailApp.getUserLabelByName(INBOX_LABEL) || GmailApp.createLabel(INBOX_LABEL);
  const processedLabel = GmailApp.getUserLabelByName(PROCESSED_LABEL);
  const errorLabel = GmailApp.getUserLabelByName(ERROR_LABEL);

  let relabeled = 0;
  let notFound = 0;

  // Re-label threads so importTxEmails() will see them again
  msgIds.forEach(id => {
    try {
      const msg = GmailApp.getMessageById(id);
      if (!msg) {
        notFound++;
        return;
      }

      const thread = msg.getThread();

      // Make it eligible for your search query again
      if (processedLabel) thread.removeLabel(processedLabel);
      if (errorLabel) thread.removeLabel(errorLabel);

      // Put it back in the "to process" bucket
      thread.addLabel(inboxLabel);

      // Optional: make it visible again
      thread.moveToInbox();

      relabeled++;
    } catch (e) {
      notFound++;
      Logger.log("Failed to relabel msgId " + id + ": " + e);
    }
  });

  // Delete the selected ImportLog rows bottom -> top (so indices don't shift)
  const rowsToDelete = [];
  for (let r = startRow; r < startRow + numRows; r++) rowsToDelete.push(r);
  rowsToDelete.sort((a, b) => b - a).forEach(r => logSheet.deleteRow(r));

  ui.alert(
    `Reprocess setup complete.\n\n` +
    `Relabeled for re-import: ${relabeled}\n` +
    `Not found / failed: ${notFound}\n\n` +
    `Now run: Functions → Run Spreadsheet`
  );
}