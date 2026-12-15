/**
 * One-time, safe sheet update for the Ignore type.
 *
 * Run from the sheet: Functions → Apply Ignore type to all weeks.
 * Safe to run again. It does not delete rows, and it does not touch B11:B13.
 *
 * What it changes:
 * - Type dropdown on every weekly log (H3 = "Date"), including Account Transfer,
 *   Financing, and Ignore. New tabs already get that list from LOG_TYPE_CHOICES.
 * - Spent formulas (B15) and the checking "other" / Discover formulas (B67, B69)
 *   so an Ignore row is not counted. Summary spend formulas get the same exclusion.
 * - Old July tabs whose B15 is still SUMIF of every positive amount.
 * - Summary and per-week helpers that still sum the log only through row 200.
 *   Those ranges become row 212, matching the log. B11:B13 are left alone.
 *
 * Ignore is excluded from spending, from savings (those formulas only match
 * Savings Transfer), and from checking reconciliation. It is not added to
 * "Saved + account transfers". A row marked Ignore is treated as not real
 * money movement, so expected checking does not move.
 */

function applyIgnoreTypeMigration() {
  const report = applyIgnoreTypeMigration_();
  const message = report.lines.join("\n");
  try {
    SpreadsheetApp.getUi().alert(message);
  } catch (err) {
    Logger.log(message);
  }
  return report;
}

function applyIgnoreTypeMigration_() {
  const ss = SpreadsheetApp.getActive();
  let formulas = 0;
  let ranges = 0;
  let dropdowns = 0;
  let protectedSkipped = 0;
  ss.getSheets().forEach(sheet => {
    if (!budgetSheetNeedsFormulaPass_(sheet)) return;
    const lastRow = Math.min(Math.max(sheet.getLastRow(), 1), 220);
    const lastCol = Math.min(Math.max(sheet.getLastColumn(), 1), 16);
    const range = sheet.getRange(1, 1, lastRow, lastCol);
    const grid = range.getFormulas();
    grid.forEach((line, r) => {
      line.forEach((formula, c) => {
        if (!formula) return;
        const row = r + 1;
        const col = c + 1;
        const next = budgetPatchFormula_(formula);
        if (!next || next === formula) return;
        if (col === 2 && row >= 11 && row <= 13) {
          protectedSkipped++;
          return;
        }
        if (budgetExtendLogRanges_(formula) !== formula) ranges++;
        sheet.getRange(row, col).setFormula(next);
        formulas++;
      });
    });
    if (budgetIsLogSheet_(sheet)) {
      applyLogDropdowns_(sheet);
      dropdowns++;
    }
  });
  const lines = [
    formulas
      ? "Updated " + formulas + " formula(s)."
      : "Formulas were already up to date.",
    ranges
      ? "Extended " + ranges + " log sum(s) from row 200 to row 212."
      : "Log sums already run through row 212.",
    "Refreshed the Type dropdown on " + dropdowns + " log tab(s).",
    "Rows were not deleted. B11:B13 were not changed."
  ];
  if (protectedSkipped) {
    lines.push("Left " + protectedSkipped + " protected envelope formula(s) alone.");
  }
  return { formulas: formulas, ranges: ranges, dropdowns: dropdowns, protectedSkipped: protectedSkipped, lines: lines };
}

function budgetSheetNeedsFormulaPass_(sheet) {
  return sheet.getName() === SUMMARY_SHEET || budgetIsLogSheet_(sheet);
}

function budgetIsLogSheet_(sheet) {
  return String(sheet.getRange("H3").getValue() || "").trim() === "Date";
}

function budgetExtendLogRanges_(formula) {
  // $$ in the replacement is a literal $. $4 would otherwise look like a capture.
  return String(formula || "")
    .replace(/\$K\$4:\$K\$200(?!\d)/g, "$$K$$4:$$K$$212")
    .replace(/\$J\$4:\$J\$200(?!\d)/g, "$$J$$4:$$J$$212")
    .replace(/(^|[^$\d])K4:K200(?!\d)/g, "$1K4:K212")
    .replace(/(^|[^$\d])J4:J200(?!\d)/g, "$1J4:J212");
}

function budgetPatchFormula_(formula) {
  const text = budgetExtendLogRanges_(formula);
  if (!text || text.charAt(0) !== "=") return text;
  if (text.indexOf('"<>Ignore"') !== -1) return text;
  const legacy = budgetUpgradeLegacySpendFormula_(text);
  if (legacy) return legacy;
  return budgetAddIgnoreExclusion_(text);
}

/**
 * July tabs used =SUMIF(J4:J50, ">0", J4:J50), which would count Ignore.
 * Same rows, but skip the non-spend types the newer tabs already skip.
 */
function budgetUpgradeLegacySpendFormula_(formula) {
  const match = String(formula || "").match(/^=SUMIF\(\s*(\$?J\$?\d+:\$?J\$?(\d+))\s*,\s*">0"\s*,\s*\1\s*\)$/i);
  if (!match) return "";
  const last = match[2];
  const amount = "J4:J" + last;
  const type = "K4:K" + last;
  const types = ["CD Transfer", "Savings Transfer", "Credit Card Payment", "Financing", "Account Transfer", "Ignore"];
  const criteria = types.map(typeName => type + ',"<>' + typeName + '"').join(",");
  return "=SUMIFS(" + amount + "," + amount + ',">0",' + criteria + ")";
}

function budgetAddIgnoreExclusion_(formula) {
  if (!/SUMIFS/i.test(formula)) return formula;
  const token = formula.indexOf('"<>Account Transfer"') !== -1
    ? '"<>Account Transfer"'
    : (formula.indexOf('"<>Credit Card Payment"') !== -1 ? '"<>Credit Card Payment"' : "");
  if (!token) return formula;
  return budgetInsertExclusionAfter_(formula, token);
}

function budgetInsertExclusionAfter_(formula, token) {
  let out = "";
  let i = 0;
  while (i < formula.length) {
    const at = formula.indexOf(token, i);
    if (at === -1) {
      out += formula.slice(i);
      break;
    }
    const comma = formula.lastIndexOf(",", at);
    if (comma < 0) {
      out += formula.slice(i, at + token.length);
      i = at + token.length;
      continue;
    }
    const range = formula.slice(budgetRangeStart_(formula, comma), comma).trim();
    out += formula.slice(i, at + token.length);
    if (range) out += "," + range + ',"<>Ignore"';
    i = at + token.length;
  }
  return out;
}

function budgetRangeStart_(formula, rangeEnd) {
  let j = rangeEnd - 1;
  while (j >= 0 && formula.charAt(j) === " ") j--;
  if (j >= 0 && formula.charAt(j) === ")") {
    let depth = 0;
    for (; j >= 0; j--) {
      const ch = formula.charAt(j);
      if (ch === ")") depth++;
      else if (ch === "(") {
        depth--;
        if (depth === 0) {
          let k = j - 1;
          while (k >= 0 && /[A-Za-z]/.test(formula.charAt(k))) k--;
          return k + 1;
        }
      }
    }
  }
  while (j >= 0 && formula.charAt(j) !== "," && formula.charAt(j) !== "(") j--;
  return j + 1;
}
