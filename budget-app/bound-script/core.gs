// ===================== MAIN ENTRY =====================



function logUnparsedMessage(msg, plainBody) {
    try {
    if (!msg) {
      Logger.log("----- UNPARSED MESSAGE DETAILS -----");
      Logger.log("Message object is undefined.");
      Logger.log("Body snippet: " + (plainBody || "(no plain text body)"));
      Logger.log("----- END UNPARSED MESSAGE -----");
      return;
    }

    Logger.log("----- UNPARSED MESSAGE DETAILS -----");
    Logger.log("From: " + msg.getFrom());
    Logger.log("Subject: " + msg.getSubject());
    Logger.log("Date: " + msg.getDate());

    if (plainBody) {
      const snippet = plainBody
        .split("\n")
        .slice(0, 10)           // first 10 lines
        .join(" \\n")
        .substring(0, 500);      // cap length
      Logger.log("Body snippet: " + snippet);
    } else {
      Logger.log("Body snippet: (no plain text body)");
    }
    Logger.log("----- END UNPARSED MESSAGE -----");
  } catch (e) {
    Logger.log("ERROR while logging unparsed message: " + e);
  }
}

// ===================== SAFE BODY HELPERS =====================

function safeGetBody(msg) {
  try { return msg.getBody() || ""; }
  catch (e) { return ""; }
}

function safeGetPlainBody(msg) {
  try { return msg.getPlainBody() || ""; }
  catch (e) { return ""; }
}

// ===================== PARSERS =====================

/**
 * Discover / Capital One card alert.
 * Older mail is HTML with Merchant / Date / Amount labels.
 * Current mail is a sentence: "on Dec. 15, 2026, at VISIBLE, a pending
 * authorization or purchase in the amount of $35.00". That wording is the
 * charge itself, not a skippable pending hold.
 */
function parseDiscover(body) {
  if (!body) return null;

  const merchantMatch = body.match(/Merchant:\s*([^<]+)</i);
  const dateMatch = body.match(/Date:\s*([^<]+)</i);
  const amountMatch = body.match(/Amount:\s*\$?([\d,]+\.\d{2})/i);
  if (merchantMatch && dateMatch && amountMatch) {
    const date = parseDiscoverDate_(dateMatch[1]);
    if (!date) return null;
    return {
      merchant: merchantMatch[1].trim(),
      date: date,
      amount: amountMatch[1].replace(/,/g, "").trim()
    };
  }

  const plain = stripHtml_(body);
  const modern = plain.match(/on\s+([A-Za-z]+\.?\s+\d{1,2},\s+\d{4})\s*,\s*at\s+([^,\n]+?)\s*,\s*a\s+(?:pending authorization or purchase|purchase|authorization)\s+in the amount of\s+\$?\s*([\d,]+\.\d{2})/i);
  if (!modern) return null;
  const date = parseDiscoverDate_(modern[1]);
  if (!date) return null;
  return {
    merchant: modern[2].trim(),
    date: date,
    amount: modern[3].replace(/,/g, "").trim()
  };
}

function parseDiscoverDate_(text) {
  const months = {
    jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5,
    jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11
  };
  const match = String(text || "").trim().match(/([A-Za-z]+)\.?\s+(\d{1,2}),?\s+(\d{4})/);
  if (!match) return null;
  const month = months[match[1].slice(0, 3).toLowerCase()];
  if (month == null) return null;
  const day = Number(match[2]);
  const year = Number(match[3]);
  if (!day || day > 31) return null;
  // Noon keeps the calendar day stable when the script host is on UTC.
  return new Date(year, month, day, 12, 0, 0);
}

function stripHtml_(html) {
  return String(html || "")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&#\d+;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ");
}

/**
 * Daily checking-balance eAlert (not a deposit/withdrawal).
 * Each noon email updates B4 on that week's tab.
 */
function parseCheckingBalanceAlert(plainBody, htmlBody, subject, msgDate) {
  const subj = String(subject || "");
  const plain = String(plainBody || "");
  const htmlText = stripHtml_(htmlBody);
  const text = [subj, plain, htmlText].join(" \n ");

  if (/Merchant:\s*/i.test(htmlBody || "")) return null;
  if (/A (?:WITHDRAWAL|DEPOSIT|ACH DEPOSIT|DEBIT\/CREDIT CARD) transaction/i.test(plain)) return null;

  const looksLikeBalance =
    /\bactual balance\b/i.test(text) ||
    /\bmax checking\b/i.test(text) ||
    /\b(available|current|checking)\s+balance\b/i.test(text) ||
    /\byour balance\b/i.test(text) ||
    (/thank you for choosing lmcu/i.test(text) && /\bbalance\b/i.test(text)) ||
    (/\bbalance\b/i.test(subj) && !/\b(transaction|purchase|payment)\b/i.test(subj)) ||
    /\be-?alerts?\b/i.test(subj);

  if (!looksLikeBalance) return null;

  const patterns = [
    /actual balance on account:[\s\S]{0,160}?today is \$?\s*([0-9,]+\.\d{2})/i,
    /max checking today is \$?\s*([0-9,]+\.\d{2})/i,
    /checking(?:\s+account)?[^$\d]{0,80}\$?\s*([0-9,]+\.\d{2})/i,
    /available balance[:\s]*\$?\s*([0-9,]+\.\d{2})/i,
    /current balance[:\s]*\$?\s*([0-9,]+\.\d{2})/i,
    /your (?:available )?balance(?: is)?[:\s]*\$?\s*([0-9,]+\.\d{2})/i,
    /balance as of[^$]{0,50}\$?\s*([0-9,]+\.\d{2})/i,
    /\bbalance[:\s]*\$\s*([0-9,]+\.\d{2})/i
  ];

  for (let i = 0; i < patterns.length; i++) {
    const match = text.match(patterns[i]);
    if (!match) continue;
    return {
      kind: "checkingBalance",
      merchant: "Checking snapshot",
      date: msgDate,
      amount: match[1].replace(/,/g, "")
    };
  }

  return null;
}

// LMCU Withdrawal (normal / CREDIT/DEBIT CARD / ACH / BILL PAYMENT)
function parseLmcuWithdrawal(body, msgDate) {
  if (!body) return null;

  // Matches:
  // WITHDRAWAL
  // WITHDRAWAL ACH
  // ACH WITHDRAWAL
  // WITHDRAWAL CREDIT/DEBIT CARD
  // WITHDRAWAL BILL PAYMENT
  const amountMatch = body.match(
    /A (?:WITHDRAWAL(?: (?:ACH|CREDIT\/DEBIT CARD|BILL PAYMENT|ATM))?|ACH WITHDRAWAL) transaction for the amount of \$([\d,]+\.\d{2})/i
  );
  if (!amountMatch) return null;

  const amountStr = amountMatch[1].replace(/,/g, "").trim();
  const isPending = /is pending/i.test(body);

  // Try to extract a merchant-ish string: "from APPLE COM BILL ... has posted"
  let merchant = "LMCU Withdrawal";
  const merchantMatch = body.match(/for the amount of \$[\d,]+\.\d{2}\s+from\s+(.+?)\s+has\s+(?:posted|post)\b/i);
  if (merchantMatch && merchantMatch[1]) {
    merchant = merchantMatch[1].trim();
  } else {
    // Some variants might not include the "for the amount..." part the same way
    const merchantMatch2 = body.match(/\bfrom\s+(.+?)\s+has\s+(?:posted|post)\b/i);
    if (merchantMatch2 && merchantMatch2[1]) merchant = merchantMatch2[1].trim();
  }

  return {
    kind: isPending ? "withdrawalPending" : "withdrawal",
    merchant: merchant,
    date: msgDate,
    amount: amountStr
  };
}


// LMCU DEBIT/CREDIT CARD PENDING (bank-side pending holds)
function parseLmcuCardPending(body, msgDate) {
  if (!body) return null;

  const amountMatch = body.match(
    /A DEBIT\/CREDIT CARD transaction for the amount of \$([\d,.,]+)/i
  );
  if (!amountMatch) return null;

  // Only care if it's explicitly pending
  if (!/is pending/i.test(body)) return null;

  const amountStr = amountMatch[1].replace(",", "").trim();

  return {
    kind: "withdrawalPending",
    merchant: "LMCU Card Pending",
    date: msgDate,
    amount: amountStr
  };
}

// LMCU Deposit Posted (ACH / ATM / DIVIDEND)
function parseLmcuDepositPosted(body, msgDate) {
  if (!body) return null;

  const amountMatch = body.match(
    /A DEPOSIT (?:ACH |ATM |DIVIDEND )?transaction for the amount of \$([\d,.,]+)/i
  );

  if (!amountMatch) return null;

  return {
    kind: "depositPosted",
    merchant: "LMCU Deposit",
    date: msgDate,
    amount: amountMatch[1].replace(",", "").trim()
  };
}

// LMCU Deposit Pending (ACH DEPOSIT ... is pending)
function parseLmcuDepositPending(body, msgDate) {
  if (!body) return null;

  const amountMatch = body.match(
    /A ACH DEPOSIT transaction for the amount of \$([\d,.,]+)/i
  );

  if (!amountMatch) return null;

  return {
    kind: "depositPending",
    merchant: "LMCU Deposit Pending",
    date: msgDate,
    amount: amountMatch[1].replace(",", "").trim()
  };
}

// ===================== SHEET HELPERS =====================

/**
 * First empty date cell in H4:H212, read in one batch.
 * Returns null when the log window is full. Callers must not write past row 212
 * and must not delete rows to make space.
 */
function getNextLogRow(sheet) {
  const numRows = LOG_LAST_ROW - LOG_FIRST_ROW + 1;
  const values = sheet.getRange(LOG_FIRST_ROW, LOG_START_COL, numRows, 1).getValues();
  for (let i = 0; i < values.length; i++) {
    const val = values[i][0];
    if (val === "" || val === null) return LOG_FIRST_ROW + i;
  }
  return null;
}

/** Same script lock the web app uses, so an import and a phone save cannot grab one row. */
function withBudgetLock_(fn) {
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(20000);
  } catch (err) {
    throw new Error("The sheet is busy. Wait a few seconds and try again.");
  }
  try {
    return fn();
  } finally {
    try { lock.releaseLock(); } catch (err) {}
  }
}

/** Drop the web app's short read cache. No-op until WebApp.gs is in the project. */
function invalidateBudgetReadCache_() {
  if (typeof webappCacheBump_ === "function") webappCacheBump_();
}

function findSheetForDate(weekData, txDate) {
  if (!(txDate instanceof Date)) return null;

  const txMid = new Date(txDate.getFullYear(), txDate.getMonth(), txDate.getDate());

  for (let i = 0; i < weekData.length; i++) {
    const [start, end, sheetName] = weekData[i];
    if (!(start instanceof Date) || !(end instanceof Date) || !sheetName) continue;

    const sMid = new Date(start.getFullYear(), start.getMonth(), start.getDate());
    const eMid = new Date(end.getFullYear(), end.getMonth(), end.getDate());

    if (txMid >= sMid && txMid <= eMid) {
      return sheetName;
    }
  }

  return null;
}

/** "Aug 7 - 2" -> ["Aug 7 - 1", "Aug 7 - 2"] */
function getPayPairSheetNames_(sheetName) {
  const name = String(sheetName || "").trim();
  const match = name.match(/^(.*)\s-\s([12])$/);
  if (!match) return [name];
  return [match[1] + " - 1", match[1] + " - 2"];
}

function addActualIncomeToSheets_(ss, sheetNames, amountNum) {
  const written = [];
  sheetNames.forEach(name => {
    const sheet = ss.getSheetByName(name);
    if (!sheet) return;
    const cell = sheet.getRange(ACTUAL_INCOME_ROW, ACTUAL_INCOME_COL);
    const currentVal = Number(cell.getValue()) || 0;
    cell.setValue(currentVal + amountNum);
    written.push(name);
  });
  return written;
}

function getOrCreateImportLogSheet_(ss) {
  let sh = ss.getSheetByName(IMPORT_LOG_SHEET);
  if (!sh) {
    sh = ss.insertSheet(IMPORT_LOG_SHEET);
    sh.getRange(1, 1, 1, 6).setValues([[
      "msgId", "processedAt", "txKind", "sheetName", "amount", "subject"
    ]]);
    sh.hideSheet();
  }
  return sh;
}

function loadProcessedMsgIdSet_(logSheet) {
  const lastRow = logSheet.getLastRow();
  if (lastRow < 2) return new Set();

  const ids = logSheet.getRange(2, 1, lastRow - 1, 1).getValues().flat();
  return new Set(ids.filter(Boolean).map(String));
}

/** Sheet check used inside the import lock. The in-memory set can be stale across runs. */
function importMsgAlreadyLogged_(logSheet, msgId) {
  const id = String(msgId || "");
  if (!id || !logSheet) return false;
  const lastRow = logSheet.getLastRow();
  if (lastRow < 2) return false;
  const ids = logSheet.getRange(2, 1, lastRow - 1, 1).getValues();
  for (let i = 0; i < ids.length; i++) {
    if (String(ids[i][0] || "") === id) return true;
  }
  return false;
}

function appendImportLog_(logSheet, msgId, txKind, sheetName, amountNum, subject) {
  logSheet.appendRow([
    String(msgId),
    new Date(),
    txKind || "",
    sheetName || "",
    amountNum || "",
    subject || ""
  ]);
}

function sendErrorSummaryEmail() {
  const errorLabel = GmailApp.getUserLabelByName(ERROR_LABEL);
  if (!errorLabel) {
    Logger.log("No error label found: " + ERROR_LABEL);
    return;
  }

  // Threads with error label in the last day
  const threads = GmailApp.search('label:"' + ERROR_LABEL + '" newer_than:1d');
  Logger.log("Found " + threads.length + " error threads in last day.");

  if (threads.length === 0) {
    Logger.log("No errors to report today.");
    return;
  }

  let lines = [];
  lines.push("The following transaction emails could not be auto-imported into your budget sheet:");
  lines.push("");

  threads.forEach(thread => {
    const messages = thread.getMessages();
    if (!messages || messages.length === 0) {
      logUnparsedMessage(null, null);
      return;
    }

    const msg = messages[messages.length - 1];
    const subject = msg.getSubject();
    const from = msg.getFrom();
    const date = msg.getDate();
    const body = safeGetPlainBody(msg);

    const snippet = body
      .split("\n")
      .slice(0, 10)          // first 10 lines
      .join("\n")
      .substring(0, 700);    // cap so email isn't insane

    lines.push("-----------------------------------------------------");
    lines.push("From: " + from);
    lines.push("Subject: " + subject);
    lines.push("Date: " + date);
    lines.push("");
    lines.push(snippet);
    lines.push("");
  });

  const todayStr = Utilities.formatDate(
    new Date(),
    Session.getScriptTimeZone(),
    "yyyy-MM-dd"
  );

  const subject = "Budget Import Issues for " + todayStr;
  const body = lines.join("\n");

  MailApp.sendEmail(USER_EMAIL, subject, body);
  Logger.log("Sent error summary email to " + USER_EMAIL);
}

