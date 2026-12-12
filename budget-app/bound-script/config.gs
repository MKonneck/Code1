// ===================== CONFIG =====================
// Design rules:
// - Bi-weekly pay, weekly tabs. Spend from the last deposit already in the bank.
// - C21 holds the FULL paycheck on BOTH weeks of a pair. F22:F26 only visualize the split.
// - Living Life / Stuff I Want = weekly envelopes (30% / 30% of leftover after essentials).
// - Essentials = monthly subscription bucket (charges can land any day). Donut = month progress.
// - Log origin (Discover vs Bank) is separate from type, because Discover charges and the
//   later bank payoff would otherwise look like two spends. Tag the payoff as Credit Card Payment.

const WEEKS_SHEET = "Weeks";

const INBOX_LABEL = "Transactions";
const PROCESSED_LABEL = "Transactions-Logged";
const ERROR_LABEL = "Transactions-Error";

const USER_EMAIL = "KONNECK.MATTHEW@GMAIL.COM";

const LOG_START_COL = 8;  // H
const LOG_NUM_COLS = 6;   // H–M (date, merchant, amount, type, msgId, origin)
const LOG_TYPE_COL = 11;  // K
const LOG_MSGID_COL = 12; // L
const LOG_ORIGIN_COL = 13; // M
const LOG_FIRST_ROW = 4;
const LOG_LAST_ROW = 212;

const ORIGIN_DISCOVER = "Discover";
const ORIGIN_BANK = "Bank";
const CAT_CREDIT_CARD_PAYMENT = "Credit Card Payment";
const CAT_ACCOUNT_TRANSFER = "Account Transfer";
const CAT_FINANCING = "Financing";
const CAT_IGNORE = "Ignore";
// Keep Financing. The live Type dropdown already has it; the copy of this
// file that was exported earlier did not. Dropping it here would strip it
// the next time dropdowns are refreshed.
const LOG_TYPE_CHOICES = [
  "Living Life",
  "Stuff I Want",
  "Essentials",
  "CD Transfer",
  "Savings Transfer",
  CAT_ACCOUNT_TRANSFER,
  CAT_FINANCING,
  CAT_CREDIT_CARD_PAYMENT,
  CAT_IGNORE,
  "Uncategorized"
];
const LOG_ORIGIN_CHOICES = [ORIGIN_DISCOVER, ORIGIN_BANK];

const CARD_PANEL_RANGE = "T1:W33";
const CARD_PANEL_TITLE = "Card payment check";

const ACTUAL_INCOME_ROW = 21; // C21
const ACTUAL_INCOME_COL = 3;

const SNAPSHOT_CHECKING_CELL = "B4";
const SNAPSHOT_MANUAL = [
  { cell: "B5", label: "Savings" },
  { cell: "B6", label: "Discover" },
  { cell: "B7", label: "Apple Card" }
];
const SNAPSHOT_REMINDER_TITLE = "Budget: fill Savings / Discover / Apple snapshots";
const UNCATEGORIZED_REMINDER_TITLE = "Budget: uncategorized transactions";
const DAILY_NOON_JOB = "dailyNoonBudgetJob";

const IMPORT_LOG_SHEET = "ImportLog";
const SUMMARY_SHEET = "Summary";
const INVESTMENTS_SHEET = "Investments and Debts";
const OLD_CD_SHEET = "CD Information";
const CD_TABLE_NAME = "Certificates_of_Deposits";
const CD_INTEREST_TABLE = "CD_Interest";
const CD_INTEREST_HEADER = "CD INTEREST LOG";
const CD_INTEREST_COL_NAME = "Interest posted";
const CD_CURRENT_COL_NAME = "Current value";
const CD_INTEREST_LOG_ROWS = 24;
const FINANCING_TABLE_NAME = "Financing";
const DEBTS_HEADER = "FINANCING";
// Financing sits to the right of the CD table. After Current value is added,
// it starts at M (spacer in L). Detect "Item" in row 1 instead of assuming K.
const DEBTS_START_COL = 11; // K before interest columns; M after
const DEBTS_NUM_COLS = 12;  // twelve financing columns
const DEBTS_HEADER_ROW = 1;
const DEBTS_FIRST_ROW = 2;
const DEBTS_NUM_ROWS = 10;
const WEEKLY_FINANCING_ROW = 40;

// Live weekly formatting, snapshotted 2026-08-27 from Aug 21 - 2.
// Use this for Summary (and any new chrome). Do not restyle existing weekly tabs from memory.
const WEEKLY_THEME = {
  banner: "#1F3D2B",
  bannerText: "#F4F1EA",
  bannerSub: "#D7E3D8",
  spacer: "#23233F",
  week: "#E7F0E9",
  pay: "#E4EDF6",
  ess: "#F6E6D9",
  essBudget: "#F9CB9C",
  save: "#EEEAF3",
  ll: "#38761D",
  siw: "#0B5394",
  savingsCat: "#351C75",
  ink: "#1C1C1C",
  mute: "#5E5E5E",
  white: "#FFFFFF",
  paper: "#F7F6F3",
  font: "Arial"
};

// Merchants that should NEVER be considered duplicates, even if
// Date + Merchant + Amount match.
const DUPLICATE_PROTECTION_MERCHANTS = [
  "Nyx*CANTEEN 16"
];

