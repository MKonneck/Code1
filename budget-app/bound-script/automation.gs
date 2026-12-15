function importTxEmails() {
  Logger.log("===== STARTING IMPORT RUN =====");

  const ss = SpreadsheetApp.getActive();
  const weeksSheet = ss.getSheetByName(WEEKS_SHEET);

  const importLogSheet = getOrCreateImportLogSheet_(ss);
  const processedMsgIds = loadProcessedMsgIdSet_(importLogSheet);


  if (!weeksSheet) {
    Logger.log("ERROR: Weeks sheet not found.");
    return;
  }

  const lastRow = weeksSheet.getLastRow();
  if (lastRow < 2) {
    Logger.log("No week rows in Weeks sheet.");
    return;
  }

  const weekData = weeksSheet.getRange(2, 1, lastRow - 1, 3).getValues();
  Logger.log("Loaded " + weekData.length + " week rows.");

  const inboxLabel = GmailApp.getUserLabelByName(INBOX_LABEL);
  let processedLabel = GmailApp.getUserLabelByName(PROCESSED_LABEL);
  let errorLabel = GmailApp.getUserLabelByName(ERROR_LABEL);

  if (!processedLabel) processedLabel = GmailApp.createLabel(PROCESSED_LABEL);
  if (!errorLabel) errorLabel = GmailApp.createLabel(ERROR_LABEL);

  // 🔍 Only threads that still need processing:
  const threads = GmailApp.search(
    'label:"' + INBOX_LABEL + '" -label:"' + PROCESSED_LABEL + '" -label:"' + ERROR_LABEL + '"'
  );

  Logger.log("Found " + threads.length + " threads needing processing.");

  threads.forEach(thread => {
    Logger.log("---- Processing thread ----");
    const messages = thread.getMessages();

    let hadError = false;

    messages.forEach(msg => {
      Logger.log("Processing message: " + msg.getSubject());

      const msgId = msg.getId();
      if (processedMsgIds.has(String(msgId))) {
        Logger.log("Skipping already-processed message id: " + msgId);
        return;
      }


      const htmlBody = safeGetBody(msg);
      const plainBody = safeGetPlainBody(msg);
      const msgDate = msg.getDate();

      let tx = null;
      let txKind = null;

      tx = parseDiscover(htmlBody) || parseDiscover(plainBody);
      if (tx) txKind = "card";

      if (!tx) {
        tx = parseCheckingBalanceAlert(plainBody, htmlBody, msg.getSubject(), msgDate);
        if (tx) txKind = tx.kind;
      }
      if (!tx) {
        tx = parseLmcuDepositPosted(plainBody, msgDate);
        if (tx) txKind = tx.kind;
      }
      if (!tx) {
        tx = parseLmcuWithdrawal(plainBody, msgDate);
        if (tx) txKind = tx.kind;
      }
      if (!tx) {
        tx = parseLmcuCardPending(plainBody, msgDate);
        if (tx) txKind = tx.kind;
      }
      if (!tx) {
        tx = parseLmcuDepositPending(plainBody, msgDate);
        if (tx) txKind = tx.kind;
      }

      if (tx) Logger.log("Parsed as " + txKind + ".");


      if (!tx) {
        Logger.log("Could not parse this message. Marking thread as having errors.");
        logUnparsedMessage(msg, plainBody);   // <--- add this
        hadError = true;
        return;
      }

      // If it's any *pending* transaction (deposit or withdrawal), don't write
      if (txKind === "depositPending" || txKind === "withdrawalPending") {
        Logger.log("Pending transaction: no sheet write.");
        return;
      }


      // Find which weekly sheet it belongs to
      const sheetName = findSheetForDate(weekData, tx.date);
      if (!sheetName) {
        Logger.log("No matching weekly sheet for date: " + tx.date);
        hadError = true;
        return;
      }

      const sheet = ss.getSheetByName(sheetName);
      if (!sheet) {
        Logger.log("Sheet not found: " + sheetName);
        hadError = true;
        return;
      }

      const amountNum = parseFloat(tx.amount);

      if (txKind === "checkingBalance") {
        const wrote = withBudgetLock_(() => {
          if (importMsgAlreadyLogged_(importLogSheet, msgId)) return false;
          writeCheckingSnapshot_(sheet, amountNum);
          appendImportLog_(importLogSheet, msgId, txKind, sheetName, amountNum, msg.getSubject());
          invalidateBudgetReadCache_();
          return true;
        });
        processedMsgIds.add(String(msgId));
        if (wrote) Logger.log("Updated checking snapshot on " + sheetName + " " + SNAPSHOT_CHECKING_CELL);
        else Logger.log("Skipping duplicate checking snapshot for " + msgId);
      } else if (txKind === "depositPosted") {
        // Full paycheck on C21 of both weeks in the pair; F21–F25 split it for display.
        const pairNames = getPayPairSheetNames_(sheetName);
        const written = withBudgetLock_(() => {
          if (importMsgAlreadyLogged_(importLogSheet, msgId)) return { duplicate: true, names: [] };
          const names = addActualIncomeToSheets_(ss, pairNames, amountNum);
          if (names.length) {
            appendImportLog_(importLogSheet, msgId, txKind, names.join(" | "), amountNum, msg.getSubject());
            invalidateBudgetReadCache_();
          }
          return { duplicate: false, names: names };
        });
        if (written.duplicate) {
          processedMsgIds.add(String(msgId));
          Logger.log("Skipping duplicate deposit for " + msgId);
          return;
        }
        if (written.names.length === 0) {
          Logger.log("Deposit matched " + sheetName + " but neither pair sheet exists.");
          hadError = true;
          return;
        }
        Logger.log("Updated actual income by +" + amountNum + " in " + written.names.join(" | "));
        processedMsgIds.add(String(msgId));
      } else {
        // Real date, not an MM/dd string, so the web app and the week formulas can read it.
        const destRow = withBudgetLock_(() => {
          if (importMsgAlreadyLogged_(importLogSheet, msgId)) return "duplicate";
          const row = getNextLogRow(sheet);
          if (!row) return null;
          sheet
            .getRange(row, LOG_START_COL, 1, LOG_NUM_COLS)
            .setValues([[
              tx.date,
              tx.merchant,
              amountNum,
              "Uncategorized",
              msgId,
              originFromTxKind_(txKind)
            ]]);
          sheet.getRange(row, LOG_START_COL).setNumberFormat("MM/dd");
          appendImportLog_(importLogSheet, msgId, txKind, sheetName, amountNum, msg.getSubject());
          invalidateBudgetReadCache_();
          return row;
        });

        if (destRow === "duplicate") {
          processedMsgIds.add(String(msgId));
          Logger.log("Skipping duplicate purchase for " + msgId);
          return;
        }
        if (!destRow) {
          Logger.log("Log is full on " + sheetName + " (rows " + LOG_FIRST_ROW + "–" + LOG_LAST_ROW + ").");
          hadError = true;
          return;
        }
        Logger.log("Logged transaction on " + sheetName + " row " + destRow);
        processedMsgIds.add(String(msgId));
      }
    });

    // After all messages in the thread
    thread.removeLabel(inboxLabel);

    if (hadError) {
      thread.addLabel(errorLabel);
      Logger.log("Thread marked with ERROR label.");
    } else {
      thread.addLabel(processedLabel);
      Logger.log("Thread marked as PROCESSED.");
    }

    // Get it out of Inbox
    thread.moveToArchive();
    Logger.log("Thread archived.");
  });

  refreshCardReconcilePanels_(ss);
  ensureBudgetAutomationTriggers_();
  Logger.log("===== IMPORT RUN FINISHED =====");
}

/**
 * One-time recovery for Discover alerts labeled Transactions-Error since 2026-12-11.
 * Run from the Apps Script editor. Does not delete rows and does not touch B11:B13.
 * Skips a message when its id is already in ImportLog or the weekly log, and when
 * the same date + amount + merchant is already on a weekly tab.
 */
function reimportFailedDiscover() {
  const ss = SpreadsheetApp.getActive();
  const weeksSheet = ss.getSheetByName(WEEKS_SHEET);
  if (!weeksSheet || weeksSheet.getLastRow() < 2) {
    throw new Error("Weeks sheet is missing.");
  }
  const weekData = weeksSheet.getRange(2, 1, weeksSheet.getLastRow() - 1, 3).getValues();
  const importLogSheet = getOrCreateImportLogSheet_(ss);
  const known = collectLoggedPurchaseKeys_(ss);
  const errorLabel = GmailApp.getUserLabelByName(ERROR_LABEL);
  const processedLabel = GmailApp.getUserLabelByName(PROCESSED_LABEL) || GmailApp.createLabel(PROCESSED_LABEL);
  if (!errorLabel) {
    Logger.log("No " + ERROR_LABEL + " label.");
    return { imported: 0, already: 0, failed: 0 };
  }

  const cutoff = new Date(2026, 11, 11, 0, 0, 0);
  const threads = GmailApp.search(
    'label:"' + ERROR_LABEL + '" from:capitalone@notification.capitalone.com after:2026/12/10'
  );
  let imported = 0;
  let already = 0;
  let failed = 0;

  threads.forEach(thread => {
    let targeted = 0;
    let unresolved = 0;
    thread.getMessages().forEach(msg => {
      if (!isCapitalOneDiscoverAlert_(msg)) return;
      const when = msg.getDate();
      if (!(when instanceof Date) || when < cutoff) return;
      targeted++;
      const outcome = reimportOneDiscover_(ss, weekData, importLogSheet, known, msg);
      if (outcome === "imported") imported++;
      else if (outcome === "already") already++;
      else {
        failed++;
        unresolved++;
      }
    });
    if (targeted && unresolved === 0) {
      thread.removeLabel(errorLabel);
      thread.addLabel(processedLabel);
    }
  });

  const summary = "Discover reimport: " + imported + " added, " + already + " already logged, " + failed + " still failed.";
  Logger.log(summary);
  try { SpreadsheetApp.getUi().alert(summary); } catch (err) {}
  return { imported: imported, already: already, failed: failed };
}

function isCapitalOneDiscoverAlert_(msg) {
  return String(msg.getFrom() || "").toLowerCase().indexOf("capitalone@notification.capitalone.com") !== -1;
}

function reimportOneDiscover_(ss, weekData, importLogSheet, known, msg) {
  const msgId = String(msg.getId() || "");
  const tx = parseDiscover(safeGetBody(msg)) || parseDiscover(safeGetPlainBody(msg));
  if (!tx || !msgId) return "failed";
  if (known.ids.has(msgId)) return "already";

  const amountNum = parseFloat(tx.amount);
  if (!isFinite(amountNum)) return "failed";
  if (purchaseAlreadyOnLog_(known.charges, tx.date, amountNum, tx.merchant)) {
    noteDiscoverAlreadyLogged_(importLogSheet, known, msg, amountNum);
    return "already";
  }

  const sheetName = findSheetForDate(weekData, tx.date);
  const sheet = sheetName ? ss.getSheetByName(sheetName) : null;
  if (!sheet) return "failed";

  const wrote = withBudgetLock_(() => {
    if (importMsgAlreadyLogged_(importLogSheet, msgId)) return "already";
    const row = getNextLogRow(sheet);
    if (!row) return "full";
    sheet.getRange(row, LOG_START_COL, 1, LOG_NUM_COLS).setValues([[
      tx.date,
      tx.merchant,
      amountNum,
      "Uncategorized",
      msgId,
      originFromTxKind_("card")
    ]]);
    sheet.getRange(row, LOG_START_COL).setNumberFormat("MM/dd");
    appendImportLog_(importLogSheet, msgId, "card", sheetName, amountNum, msg.getSubject());
    invalidateBudgetReadCache_();
    return "imported";
  });
  if (wrote === "imported") {
    known.ids.add(msgId);
    purchaseKeysForLogRow_(tx.date, amountNum, tx.merchant).forEach(key => known.charges.add(key));
  } else if (wrote === "already") {
    known.ids.add(msgId);
  }
  return wrote === "imported" || wrote === "already" ? wrote : "failed";
}

function noteDiscoverAlreadyLogged_(importLogSheet, known, msg, amountNum) {
  const msgId = String(msg.getId() || "");
  withBudgetLock_(() => {
    if (importMsgAlreadyLogged_(importLogSheet, msgId)) return;
    appendImportLog_(importLogSheet, msgId, "card", "", amountNum, msg.getSubject());
  });
  known.ids.add(msgId);
}

function collectLoggedPurchaseKeys_(ss) {
  const ids = new Set();
  const charges = new Set();
  const logSheet = ss.getSheetByName(IMPORT_LOG_SHEET);
  if (logSheet && logSheet.getLastRow() >= 2) {
    logSheet.getRange(2, 1, logSheet.getLastRow() - 1, 1).getValues().forEach(row => {
      const id = String(row[0] || "").trim();
      if (id) ids.add(id);
    });
  }
  getExistingWeekSheetNames_(ss).forEach(name => {
    const sheet = ss.getSheetByName(name);
    if (!sheet) return;
    const values = sheet.getRange(
      LOG_FIRST_ROW,
      LOG_START_COL,
      LOG_LAST_ROW - LOG_FIRST_ROW + 1,
      LOG_NUM_COLS
    ).getValues();
    values.forEach(row => {
      const msgId = String(row[4] || "").trim();
      if (msgId) ids.add(msgId);
      purchaseKeysForLogRow_(row[0], row[2], row[1]).forEach(key => charges.add(key));
    });
  });
  return { ids: ids, charges: charges };
}

function purchaseKeysForLogRow_(date, amount, merchant) {
  const parts = logDateParts_(date);
  if (!parts) return [];
  const cents = Math.round((Number(String(amount == null ? "" : amount).replace(/[$,]/g, "")) || 0) * 100);
  const name = String(merchant || "").trim().toLowerCase();
  const md = (parts.m < 10 ? "0" : "") + parts.m + "-" + (parts.d < 10 ? "0" : "") + parts.d;
  const keys = [];
  if (parts.y) keys.push(parts.y + "-" + md + "|" + cents + "|" + name);
  else keys.push(md + "|" + cents + "|" + name);
  return keys;
}

function purchaseAlreadyOnLog_(charges, date, amount, merchant) {
  const parts = logDateParts_(date);
  if (!parts) return false;
  const cents = Math.round((Number(amount) || 0) * 100);
  const name = String(merchant || "").trim().toLowerCase();
  const md = (parts.m < 10 ? "0" : "") + parts.m + "-" + (parts.d < 10 ? "0" : "") + parts.d;
  if (parts.y && charges.has(parts.y + "-" + md + "|" + cents + "|" + name)) return true;
  return charges.has(md + "|" + cents + "|" + name);
}

function logDateParts_(value) {
  if (value instanceof Date && !isNaN(value.getTime())) {
    return { y: value.getFullYear(), m: value.getMonth() + 1, d: value.getDate() };
  }
  const text = String(value || "").trim();
  let match = text.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (match) return { y: Number(match[1]), m: Number(match[2]), d: Number(match[3]) };
  match = text.match(/^(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?$/);
  if (!match) return null;
  let year = match[3] == null ? null : Number(match[3]);
  if (year != null && year < 100) year += 2000;
  return { y: year, m: Number(match[1]), d: Number(match[2]) };
}