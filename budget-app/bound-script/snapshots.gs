/**
 * Account snapshots: update checking from each noon bank email (live B4),
 * remind for Savings / Discover / Apple on Monday if those are still blank.
 * Daily noon also flags imported transactions still sitting on Uncategorized.
 *
 * Discover and Apple don't have a reliable balance email, so those stay manual.
 * Reminder is email + a calendar popup (covers phone notifications without Tasks).
 */

function installSnapshotAutomation() {
  ensureBudgetAutomationTriggers_();
  SpreadsheetApp.getUi().alert(
    "Daily noon job is on.\n\n" +
    "Around 12:30 it imports mail and refreshes checking (B4) from the latest noon email. " +
    "Every day it emails you and adds a calendar reminder if this week's log still has Uncategorized rows. " +
    "On Monday it also reminds you if Savings, Discover, or Apple Card is empty.\n\n" +
    "Gmail filter: label the noon checking email \"" + INBOX_LABEL + "\" (same as transactions)."
  );
}

function sendRemindersNow() {
  const snap = sendSnapshotReminders_();
  const uncat = sendUncategorizedReminders_();
  const parts = [];
  if (snap) parts.push("snapshot balances");
  if (uncat) parts.push("uncategorized transactions");
  SpreadsheetApp.getUi().alert(
    parts.length
      ? "Reminder sent for: " + parts.join(" and ") + "."
      : "Nothing to remind. This week's snapshots and transaction types are filled (or no current week was found)."
  );
}

function dailyNoonBudgetJob() {
  importTxEmails();
  sendUncategorizedReminders_();
  if (isMondayInScriptTz_()) sendSnapshotReminders_();
}

function ensureBudgetAutomationTriggers_() {
  const props = PropertiesService.getScriptProperties();
  const today = Utilities.formatDate(new Date(), "America/Detroit", "yyyy-MM-dd");
  // getProjectTriggers() is slow. Checking it on every spreadsheet open made the sheet lag.
  if (props.getProperty("NOON_TRIGGER_CHECKED") === today) return;
  const existing = ScriptApp.getProjectTriggers().filter(t => t.getHandlerFunction() === DAILY_NOON_JOB);
  if (existing.length !== 1) {
    existing.forEach(t => ScriptApp.deleteTrigger(t));
    ScriptApp.newTrigger(DAILY_NOON_JOB)
      .timeBased()
      .everyDays(1)
      .atHour(12)
      .nearMinute(30)
      .inTimezone("America/Detroit")
      .create();
  }
  props.setProperty("NOON_TRIGGER_CHECKED", today);
}

function writeCheckingSnapshot_(sheet, amountNum) {
  const cell = sheet.getRange(SNAPSHOT_CHECKING_CELL);
  cell.setValue(Number(amountNum));
  cell.setNumberFormat("$#,##0.00");
}

function isSnapshotBlank_(value) {
  if (value === 0 || value === "0") return false;
  if (typeof value === "number" && isFinite(value)) return false;
  if (value instanceof Date && !isNaN(value.getTime())) return false;
  return value === "" || value === null || value === undefined || !String(value).trim();
}

function isMondayInScriptTz_() {
  return Utilities.formatDate(new Date(), Session.getScriptTimeZone(), "u") === "1";
}

function getCurrentWeeklySheet_(ss) {
  const spreadsheet = ss || SpreadsheetApp.getActive();
  const weeksSheet = spreadsheet.getSheetByName(WEEKS_SHEET);
  if (!weeksSheet || weeksSheet.getLastRow() < 2) return null;
  const weekData = weeksSheet.getRange(2, 1, weeksSheet.getLastRow() - 1, 3).getValues();
  const name = findSheetForDate(weekData, new Date());
  return name ? spreadsheet.getSheetByName(name) : null;
}

function sendSnapshotReminders_() {
  const ss = SpreadsheetApp.getActive();
  const sheet = getCurrentWeeklySheet_(ss);
  if (!sheet) {
    Logger.log("Snapshot reminder: no weekly sheet for today.");
    return false;
  }

  const missing = [];
  if (isSnapshotBlank_(sheet.getRange(SNAPSHOT_CHECKING_CELL).getValue())) {
    missing.push("Checking (" + SNAPSHOT_CHECKING_CELL + ") — bank email has not filled this yet");
  }
  SNAPSHOT_MANUAL.forEach(item => {
    if (isSnapshotBlank_(sheet.getRange(item.cell).getValue())) {
      missing.push(item.label + " (" + item.cell + ")");
    }
  });

  const manualMissing = missing.filter(line => line.indexOf("Checking") !== 0);
  if (manualMissing.length === 0) {
    Logger.log("Snapshot reminder: manual cells are filled on " + sheet.getName());
    return false;
  }

  const body = [
    "This week's tab (" + sheet.getName() + ") is still missing snapshot balances as of Monday noon.",
    "",
    "Please fill:",
    missing.map(line => "- " + line).join("\n"),
    "",
    "Checking is updated automatically from each daily bank email.",
    "Savings, Discover, and Apple Card stay manual.",
    "",
    ss.getUrl()
  ].join("\n");

  MailApp.sendEmail(
    USER_EMAIL,
    "Fill weekly snapshots on " + sheet.getName(),
    body
  );
  createReminderCalendarEvent_(
    SNAPSHOT_REMINDER_TITLE,
    "Missing on " + sheet.getName() + ":\n" + missing.join("\n") + "\n\n" + ss.getUrl()
  );
  return true;
}

function sendUncategorizedReminders_() {
  const ss = SpreadsheetApp.getActive();
  const sheet = getCurrentWeeklySheet_(ss);
  if (!sheet) {
    Logger.log("Uncategorized reminder: no weekly sheet for today.");
    return false;
  }

  const rows = collectUncategorizedLogRows_(sheet);
  if (rows.length === 0) {
    Logger.log("Uncategorized reminder: all types are set on " + sheet.getName());
    return false;
  }

  const lines = rows.map(r => "- " + r.date + "  " + r.merchant + "  " + r.amount + (r.origin ? "  (" + r.origin + ")" : ""));
  const shown = lines.slice(0, 40);
  if (lines.length > shown.length) {
    shown.push("- … and " + (lines.length - shown.length) + " more");
  }

  const body = [
    rows.length + " imported transaction(s) on " + sheet.getName() + " still have no type (blank or Uncategorized).",
    "",
    shown.join("\n"),
    "",
    "Set the Type dropdown on those rows.",
    "",
    ss.getUrl()
  ].join("\n");

  MailApp.sendEmail(
    USER_EMAIL,
    rows.length + " uncategorized transaction" + (rows.length === 1 ? "" : "s") + " on " + sheet.getName(),
    body
  );
  createReminderCalendarEvent_(
    UNCATEGORIZED_REMINDER_TITLE,
    body
  );
  return true;
}

function collectUncategorizedLogRows_(sheet) {
  const lastRow = Math.max(sheet.getLastRow(), LOG_FIRST_ROW);
  const numRows = lastRow - LOG_FIRST_ROW + 1;
  const values = sheet.getRange(LOG_FIRST_ROW, LOG_START_COL, numRows, LOG_NUM_COLS).getValues();
  const tz = Session.getScriptTimeZone();
  const rows = [];

  for (let i = 0; i < values.length; i++) {
    const dateVal = values[i][0];
    const merchant = String(values[i][1] || "").trim();
    const amount = values[i][2];
    const typeVal = values[i][3];
    const origin = String(values[i][5] || "").trim();
    if (!dateVal && !merchant && (amount === "" || amount === null)) continue;
    if (!isTypeUnfilled_(typeVal)) continue;
    rows.push({
      date: formatReminderDate_(dateVal, tz),
      merchant: merchant || "(no merchant)",
      amount: formatReminderAmount_(amount),
      origin: origin
    });
  }
  return rows;
}

function isTypeUnfilled_(value) {
  const typeVal = String(value || "").trim();
  return !typeVal || typeVal === "Uncategorized";
}

function formatReminderDate_(value, tz) {
  if (value instanceof Date && !isNaN(value.getTime())) {
    return Utilities.formatDate(value, tz, "MMM d");
  }
  const text = String(value || "").trim();
  return text || "—";
}

function formatReminderAmount_(value) {
  const n = Number(value);
  if (!isFinite(n)) return String(value || "");
  const abs = Math.abs(n).toFixed(2);
  return (n < 0 ? "-$" : "$") + abs;
}

function createReminderCalendarEvent_(title, description) {
  const cal = CalendarApp.getDefaultCalendar();
  const already = cal.getEventsForDay(new Date()).some(ev => ev.getTitle() === title);
  if (already) return;

  const start = new Date();
  start.setHours(13, 0, 0, 0);
  const end = new Date(start.getTime() + 30 * 60 * 1000);
  const event = cal.createEvent(title, start, end, { description: description });
  event.addPopupReminder(0);
}
