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

      tx = parseDiscover(htmlBody);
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