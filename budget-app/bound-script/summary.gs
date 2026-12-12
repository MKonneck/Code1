/**
 * Summary dashboard with clickable views.
 *
 * Google Sheets equivalent of Excel macro buttons: click Week / Month / Year /
 * Card / Savings / All in row 2. Apps Script hides the other sections so the
 * page stays tight. Formatting colors are from the 2026-08-27 snapshot of
 * Aug 21 - 2 (WEEKLY_THEME). This file does not restyle weekly tabs.
 */

const SUMMARY_TAB_ROW = 2;
const SUMMARY_LAST_ROW = 108;
const SUMMARY_TABS = {
  2: "week",
  3: "month",
  4: "year",
  5: "card",
  6: "savings",
  7: "all"
};
const SUMMARY_TAB_LABELS = ["Week", "Month", "Year", "Card", "Savings", "All"];
const SUMMARY_SECTIONS = {
  week: [5, 23],
  month: [25, 44],
  year: [46, 72],
  card: [74, 92],
  savings: [94, 108]
};

function buildSummarySheet() {
  buildSummarySheet_();
  SpreadsheetApp.getUi().alert(
    "Summary is ready and moved to the first tab.\n\n" +
    "Click Week, Month, Year, Card, Savings, or All in row 2. That hides the other blocks, same idea as Excel macro buttons."
  );
}

function maybeBuildSummaryOnOpen_() {
  const ss = SpreadsheetApp.getActive();
  const sheet = ss.getSheetByName(SUMMARY_SHEET);
  if (!sheet) return;
  if (!String(sheet.getRange("A1").getValue() || "").trim()) {
    buildSummarySheet_();
    return;
  }
  ensureSummaryNumberFormats_(sheet);
}

function buildSummarySheet_() {
  const ss = SpreadsheetApp.getActive();
  let sheet = ss.getSheetByName(SUMMARY_SHEET);
  if (!sheet) sheet = ss.insertSheet(SUMMARY_SHEET);

  sheet.showRows(1, Math.min(sheet.getMaxRows(), 200));
  sheet.showColumns(1, Math.min(sheet.getMaxColumns(), 40));
  sheet.getRange("A1:AE120").getMergedRanges().forEach(m => m.breakApart());
  sheet.clear();

  writeSummaryLayout_(sheet);
  styleSummarySheet_(sheet);
  ensureSummaryNumberFormats_(sheet);
  applySummaryView_(sheet, "week");

  ss.setActiveSheet(sheet);
  ss.moveActiveSheet(1);
}

function onSelectionChange(e) {
  if (!e || !e.range) return;
  const sheet = e.range.getSheet();
  if (sheet.getName() !== SUMMARY_SHEET) return;
  const view = summaryViewFromRange_(e.range);
  if (!view) return;
  applySummaryView_(sheet, view);
}

function handleSummaryEdit_(e) {
  if (!e || !e.range) return;
  const sheet = e.range.getSheet();
  if (sheet.getName() !== SUMMARY_SHEET) return;
  const view = summaryViewFromRange_(e.range);
  if (!view) return;
  applySummaryView_(sheet, view);
}

function summaryViewFromRange_(range) {
  if (range.getRow() !== SUMMARY_TAB_ROW) return null;
  if (range.getNumRows() !== 1 || range.getNumColumns() !== 1) return null;
  return SUMMARY_TABS[range.getColumn()] || null;
}

function applySummaryView_(sheet, view) {
  sheet.showRows(1, SUMMARY_LAST_ROW);
  sheet.getRange("AA4").setValue(view);
  styleSummaryTabs_(sheet, view);
  if (view === "all") return;
  sheet.hideRows(4, SUMMARY_LAST_ROW - 3);
  const bounds = SUMMARY_SECTIONS[view];
  sheet.showRows(bounds[0], bounds[1] - bounds[0] + 1);
}

function styleSummaryTabs_(sheet, view) {
  const t = WEEKLY_THEME;
  SUMMARY_TAB_LABELS.forEach((label, i) => {
    const cell = sheet.getRange(SUMMARY_TAB_ROW, 2 + i);
    const key = SUMMARY_TABS[2 + i];
    const on = key === view;
    cell.setValue(label);
    cell.setFontFamily(t.font);
    cell.setFontSize(10);
    cell.setFontWeight("bold");
    cell.setHorizontalAlignment("center");
    cell.setVerticalAlignment("middle");
    cell.setBackground(on ? t.banner : t.week);
    cell.setFontColor(on ? t.bannerText : t.ink);
    cell.setBorder(true, true, true, true, false, false, t.banner, SpreadsheetApp.BorderStyle.SOLID);
  });
}

function writeSummaryLayout_(sheet) {
  const ind = summaryInd_;
  const monthF = summaryMonthFilter_();
  const yearF = summaryYearFilter_();

  sheet.getRange("AA1").setFormula(summaryCurrentWeekFormula_());
  sheet.getRange("AA2").setFormula('=IFERROR(INDEX(FILTER(Weeks!$A$2:$A$200,Weeks!$C$2:$C$200=$AA$1),1),)');
  sheet.getRange("AA3").setFormula('=IFERROR(INDEX(FILTER(Weeks!$B$2:$B$200,Weeks!$C$2:$C$200=$AA$1),1),)');
  sheet.getRange("AA4").setValue("week");

  sheet.getRange("A1").setValue("Summary");
  sheet.getRange("B1").setFormula('=IF($AA$1="","No current week in Weeks",$AA$1&IF($AA$2="","", "  ·  "&TEXT($AA$2,"MMM d")&" – "&TEXT($AA$3,"MMM d")))');
  sheet.getRange("A2").setValue("View");
  sheet.getRange("A3").setValue("Click a view to hide the rest. All shows every block. Numbers come from the current weekly tab and from Weeks.");

  // Week
  sheet.getRange("A5").setValue("This week");
  sheet.getRange("A6").setFormula(ind("A1"));
  sheet.getRange("B6").setFormula(summaryDateInd_("B1"));
  sheet.getRange("C6").setFormula(summaryDateInd_("C1"));
  sheet.getRange("A7").setFormula(ind("A11"));
  sheet.getRange("B7").setFormula(ind("B11"));
  sheet.getRange("C7").setFormula(ind("C10"));
  sheet.getRange("D7").setFormula(ind("C11"));
  sheet.getRange("A8").setFormula(ind("A12"));
  sheet.getRange("B8").setFormula(ind("B12"));
  sheet.getRange("D8").setFormula(ind("C12"));
  sheet.getRange("A9").setFormula(ind("A13"));
  sheet.getRange("B9").setFormula(ind("B13"));
  sheet.getRange("D9").setFormula(ind("C13"));
  sheet.getRange("A10").setFormula(ind("A14"));
  sheet.getRange("B10").setFormula(ind("B14"));
  sheet.getRange("A11").setFormula(ind("A15"));
  sheet.getRange("B11").setFormula(ind("B15"));
  sheet.getRange("A12").setFormula(ind("A16"));
  sheet.getRange("B12").setFormula(ind("B16"));
  sheet.getRange("A14").setFormula(ind("A3"));
  sheet.getRange("A15").setFormula(ind("A4"));
  sheet.getRange("B15").setFormula(ind("B4"));
  sheet.getRange("A16").setFormula(ind("A5"));
  sheet.getRange("B16").setFormula(ind("B5"));
  sheet.getRange("A17").setFormula(ind("A6"));
  sheet.getRange("B17").setFormula(ind("B6"));
  sheet.getRange("A18").setFormula(ind("A7"));
  sheet.getRange("B18").setFormula(ind("B7"));
  sheet.getRange("A19").setFormula(ind("A8"));
  sheet.getRange("B19").setFormula(ind("B8"));
  sheet.getRange("A21").setFormula(ind("E21"));
  sheet.getRange("B21").setFormula(ind("C21"));
  sheet.getRange("C21").setFormula(ind("E22"));
  sheet.getRange("D21").setFormula(ind("F22"));
  sheet.getRange("A22").setFormula(ind("A27"));
  sheet.getRange("B22").setFormula(ind("B27"));
  sheet.getRange("C22").setFormula(ind("A28"));
  sheet.getRange("D22").setFormula(ind("B28"));
  sheet.getRange("E22").setFormula(ind("A29"));
  sheet.getRange("F22").setFormula(ind("B29"));
  sheet.getRange("A23").setValue("This is the week that contains today (or the latest week that has already started).");

  // Month
  sheet.getRange("A25").setValue("This month");
  sheet.getRange("A26").setFormula('=TEXT(TODAY(),"MMMM yyyy")');
  sheet.getRange("A27").setValue("Living Life left");
  sheet.getRange("B27").setFormula(ind("C11"));
  sheet.getRange("C27").setValue("Monthly target");
  sheet.getRange("D27").setFormula(ind("F28"));
  sheet.getRange("A28").setValue("Stuff I Want left");
  sheet.getRange("B28").setFormula(ind("C12"));
  sheet.getRange("C28").setValue("Monthly target");
  sheet.getRange("D28").setFormula(ind("F29"));
  sheet.getRange("A29").setValue("Essentials left");
  sheet.getRange("B29").setFormula(ind("B13"));
  sheet.getRange("C29").setValue("Spent");
  sheet.getRange("D29").setFormula(ind("C13"));
  sheet.getRange("E29").setValue("Budget");
  sheet.getRange("F29").setFormula(ind("B23"));
  sheet.getRange("A30").setValue("Savings transfers");
  sheet.getRange("B30").setFormula(ind("B35"));
  sheet.getRange("C30").setValue("Monthly savings target");
  sheet.getRange("D30").setFormula(ind("B34"));
  sheet.getRange("A31").setValue("Paychecks this month");
  sheet.getRange("B31").setFormula(summaryIncomeFormula_(monthF));
  sheet.getRange("C31").setValue("Spend this month");
  sheet.getRange("D31").setFormula(summaryAcrossFormula_(monthF, null));
  sheet.getRange("A33").setValue("Weeks in this month");
  sheet.getRange("A34").setValue("Week");
  sheet.getRange("B34").setValue("Spend");
  sheet.getRange("C34").setValue("Living Life");
  sheet.getRange("D34").setValue("Stuff I Want");
  sheet.getRange("E34").setValue("Essentials");
  for (let i = 0; i < 6; i++) {
    const row = 35 + i;
    sheet.getRange(row, 1).setFormula(summaryNthWeekThisMonthFormula_(i + 1));
    sheet.getRange(row, 2).setFormula(summaryWeekSpendFromA_(row));
    sheet.getRange(row, 3).setFormula(summaryWeekCatFromA_(row, "Living Life"));
    sheet.getRange(row, 4).setFormula(summaryWeekCatFromA_(row, "Stuff I Want"));
    sheet.getRange(row, 5).setFormula(summaryWeekCatFromA_(row, "Essentials"));
  }
  sheet.getRange("A42").setValue("Month left / spent uses the same formulas as the current weekly tab. Spend rows skip CD, savings, credit card payments, financing, account transfers, and Ignore.");

  // Year
  sheet.getRange("A46").setValue("This year");
  sheet.getRange("A47").setFormula('=YEAR(TODAY())');
  sheet.getRange("B47").setValue("Paychecks (week 1 of each pair, so the full deposit is counted once)");
  sheet.getRange("C47").setFormula(summaryIncomeFormula_(yearF));
  sheet.getRange("A48").setValue("Living Life spent");
  sheet.getRange("B48").setFormula(summaryAcrossFormula_(yearF, "Living Life"));
  sheet.getRange("A49").setValue("Stuff I Want spent");
  sheet.getRange("B49").setFormula(summaryAcrossFormula_(yearF, "Stuff I Want"));
  sheet.getRange("A50").setValue("Essentials spent");
  sheet.getRange("B50").setFormula(summaryAcrossFormula_(yearF, "Essentials"));
  sheet.getRange("A51").setValue("Savings transfers");
  sheet.getRange("B51").setFormula(summaryAcrossFormula_(yearF, "Savings Transfer"));
  sheet.getRange("A52").setValue("Spend (no transfers / card payments)");
  sheet.getRange("B52").setFormula(summaryAcrossFormula_(yearF, null));
  sheet.getRange("A54").setValue("By month");
  sheet.getRange("A55").setValue("Month");
  sheet.getRange("B55").setValue("Income");
  sheet.getRange("C55").setValue("Living Life");
  sheet.getRange("D55").setValue("Stuff I Want");
  sheet.getRange("E55").setValue("Essentials");
  sheet.getRange("F55").setValue("Savings");
  sheet.getRange("G55").setValue("Spend");
  for (let m = 1; m <= 12; m++) {
    const row = 55 + m;
    const mf = summaryYearMonthFilter_(m);
    sheet.getRange(row, 1).setFormula('=TEXT(DATE(YEAR(TODAY()),' + m + ',1),"MMM")');
    sheet.getRange(row, 2).setFormula(summaryIncomeFormula_(mf));
    sheet.getRange(row, 3).setFormula(summaryAcrossFormula_(mf, "Living Life"));
    sheet.getRange(row, 4).setFormula(summaryAcrossFormula_(mf, "Stuff I Want"));
    sheet.getRange(row, 5).setFormula(summaryAcrossFormula_(mf, "Essentials"));
    sheet.getRange(row, 6).setFormula(summaryAcrossFormula_(mf, "Savings Transfer"));
    sheet.getRange(row, 7).setFormula(summaryAcrossFormula_(mf, null));
  }
  sheet.getRange("A69").setValue("Future months stay at 0 until those weekly tabs exist and have transactions.");

  // Card
  sheet.getRange("A74").setValue("Card payment check");
  sheet.getRange("A75").setFormula(ind("T4"));
  sheet.getRange("A76").setFormula(ind("T5"));
  sheet.getRange("B76").setFormula(ind("U5"));
  sheet.getRange("A77").setFormula(ind("T6"));
  sheet.getRange("B77").setFormula(ind("U6"));
  sheet.getRange("A78").setFormula(ind("T7"));
  sheet.getRange("B78").setFormula(ind("U7"));
  sheet.getRange("A80").setFormula(ind("T9"));
  sheet.getRange("A81").setFormula(ind("T10"));
  sheet.getRange("B81").setFormula(ind("U10"));
  sheet.getRange("A82").setFormula(ind("T11"));
  sheet.getRange("B82").setFormula(ind("U11"));
  sheet.getRange("A83").setFormula(ind("T12"));
  sheet.getRange("B83").setFormula(ind("U12"));
  sheet.getRange("A84").setFormula(ind("T13"));
  sheet.getRange("B84").setFormula(ind("U13"));
  sheet.getRange("A85").setFormula(ind("T14"));
  sheet.getRange("B85").setFormula(ind("U14"));
  sheet.getRange("A86").setFormula(ind("T15"));
  sheet.getRange("B86").setFormula(ind("U15"));
  sheet.getRange("A87").setFormula(ind("T17"));
  sheet.getRange("A88").setFormula(ind("T18"));
  sheet.getRange("B88").setFormula(ind("U18"));
  sheet.getRange("C88").setFormula(ind("V18"));
  sheet.getRange("D88").setFormula(ind("W18"));
  for (let i = 0; i < 4; i++) {
    const src = 19 + i;
    const row = 89 + i;
    sheet.getRange(row, 1).setFormula(ind("T" + src));
    sheet.getRange(row, 2).setFormula(ind("U" + src));
    sheet.getRange(row, 3).setFormula(ind("V" + src));
    sheet.getRange(row, 4).setFormula(ind("W" + src));
  }

  // Savings
  sheet.getRange("A94").setValue("Savings");
  sheet.getRange("A95").setFormula(ind("A31"));
  sheet.getRange("A96").setFormula(ind("A33"));
  sheet.getRange("B96").setFormula(ind("B33"));
  sheet.getRange("A97").setFormula(ind("A34"));
  sheet.getRange("B97").setFormula(ind("B34"));
  sheet.getRange("A98").setFormula(ind("A35"));
  sheet.getRange("B98").setFormula(ind("B35"));
  sheet.getRange("A99").setFormula(ind("A36"));
  sheet.getRange("B99").setFormula(ind("B36"));
  sheet.getRange("C99").setFormula(ind("C36"));
  sheet.getRange("D99").setFormula(ind("D36"));
  for (let r = 37; r <= 44; r++) {
    const dest = 63 + r; // 37 -> 100
    sheet.getRange(dest, 1).setFormula(ind("A" + r));
    sheet.getRange(dest, 2).setFormula(ind("B" + r));
    sheet.getRange(dest, 3).setFormula(ind("C" + r));
    sheet.getRange(dest, 4).setFormula(ind("D" + r));
  }
}

function summaryInd_(a1) {
  return '=IFERROR(INDIRECT("\'"&$AA$1&"\'!' + a1 + '"),)';
}

function summaryDateInd_(a1) {
  return '=IFERROR(TEXT(INDIRECT("\'"&$AA$1&"\'!' + a1 + '"),"MMM d"),)';
}

function summaryCurrentWeekFormula_() {
  return (
    "=IFERROR(LET(" +
    "_cur,FILTER(Weeks!$C$2:$C$200,(Weeks!$A$2:$A$200<=TODAY())*(Weeks!$B$2:$B$200>=TODAY()))," +
    "_past,FILTER(Weeks!$C$2:$C$200,Weeks!$A$2:$A$200<=TODAY())," +
    "IF(ROWS(_cur),INDEX(_cur,1),INDEX(_past,ROWS(_past)))" +
    ")," + '""' + ")"
  );
}

function summaryMonthFilter_() {
  return "(YEAR(Weeks!$A$2:$A$200)=YEAR(TODAY()))*(MONTH(Weeks!$A$2:$A$200)=MONTH(TODAY()))";
}

function summaryYearFilter_() {
  return "YEAR(Weeks!$A$2:$A$200)=YEAR(TODAY())";
}

function summaryYearMonthFilter_(monthNum) {
  return "(YEAR(Weeks!$A$2:$A$200)=YEAR(TODAY()))*(MONTH(Weeks!$A$2:$A$200)=" + monthNum + ")";
}

function summaryNthWeekThisMonthFormula_(n) {
  return "=IFERROR(INDEX(FILTER(Weeks!$C$2:$C$200," + summaryMonthFilter_() + ")," + n + "),\"\")";
}

function summarySpendExclusions_(rangeExpr) {
  const types = [
    "CD Transfer",
    "Savings Transfer",
    CAT_CREDIT_CARD_PAYMENT,
    "Financing",
    "Account Transfer",
    "Ignore"
  ];
  return types.map(type => rangeExpr + ',"<>' + type + '"').join(",");
}

function summaryAcrossFormula_(dateFilter, category) {
  const typeRange = 'INDIRECT("\'"&s&"\'!$K$4:$K$212")';
  const amountRange = 'INDIRECT("\'"&s&"\'!$J$4:$J$212")';
  const inner = category
    ? 'SUMIF(' + typeRange + ',"' + category + '",' + amountRange + ')'
    : 'SUMIFS(' + amountRange + ',' + amountRange + ',">0",' + summarySpendExclusions_(typeRange) + ')';
  return (
    "=IFERROR(LET(_raw,FILTER(Weeks!$C$2:$C$200," +
    dateFilter +
    "),_sheets,TOCOL(_raw,1),SUM(BYROW(_sheets,LAMBDA(s,IFERROR(" +
    inner +
    ",0))))),0)"
  );
}

function summaryIncomeFormula_(dateFilter) {
  return (
    "=IFERROR(LET(_raw,FILTER(Weeks!$C$2:$C$200,(" +
    dateFilter +
    ')*REGEXMATCH(Weeks!$C$2:$C$200," - 1$")),_sheets,TOCOL(_raw,1),SUM(BYROW(_sheets,LAMBDA(s,IFERROR(INDIRECT("\'"&s&"\'!C21"),0))))),0)'
  );
}

function summaryWeekSpendFromA_(row) {
  const amount = 'INDIRECT("\'"&A' + row + '&"\'!J4:J212")';
  const type = 'INDIRECT("\'"&A' + row + '&"\'!K4:K212")';
  return (
    '=IF(A' + row + '="","",IFERROR(SUMIFS(' + amount + ',' + amount + ',">0",' +
    summarySpendExclusions_(type) + '),0))'
  );
}

function summaryWeekCatFromA_(row, category) {
  return (
    "=IF(A" + row + '="","",IFERROR(SUMIF(INDIRECT("\'"&A' + row +
    '&"\'!K4:K212"),"' + category + '",INDIRECT("\'"&A' + row + '&"\'!J4:J212")),0))'
  );
}

function styleSummarySheet_(sheet) {
  const t = WEEKLY_THEME;
  const all = sheet.getRange(1, 1, SUMMARY_LAST_ROW, 7);
  all.setFontFamily(t.font);
  all.setFontColor(t.ink);
  all.setVerticalAlignment("middle");
  all.setBackground(t.white);
  sheet.setHiddenGridlines(true);
  sheet.setTabColor(t.banner);
  sheet.setFrozenRows(3);

  sheet.getRange("A1:G1").setBackground(t.banner).setFontColor(t.bannerText).setFontWeight("bold");
  sheet.getRange("B1:G1").merge();
  sheet.getRange("A1").setFontSize(16).setFontColor(t.bannerText);
  sheet.getRange("B1").setFontSize(11).setFontWeight("normal").setFontColor(t.bannerSub);

  sheet.getRange("A2").setBackground(t.banner).setFontColor(t.bannerText).setFontWeight("bold").setHorizontalAlignment("center");
  sheet.getRange("A3:G3").merge();
  sheet.getRange("A3").setBackground(t.paper).setFontColor(t.mute).setFontSize(9).setWrap(true);
  sheet.setRowHeight(1, 32);
  sheet.setRowHeight(2, 34);
  sheet.setRowHeight(3, 36);

  summarySectionHeader_(sheet, "A5:G5", t.week, t.ink);
  sheet.getRange("A6:C6").setBackground(t.week);
  sheet.getRange("A7:D12").setBackground(t.week);
  sheet.getRange("A14:B19").setBackground(t.white);
  sheet.getRange("A21:D21").setBackground(t.pay);
  sheet.getRange("A22:F22").setBackground(t.week);
  sheet.getRange("B22").setBackground(t.ll).setFontColor(t.white);
  sheet.getRange("D22").setBackground(t.siw).setFontColor(t.white);
  sheet.getRange("F22").setBackground(t.savingsCat).setFontColor(t.white);
  sheet.getRange("A9:D9").setBackground(t.ess);
  sheet.getRange("A23:G23").setFontColor(t.mute).setFontSize(9);

  summarySectionHeader_(sheet, "A25:G25", t.essBudget, t.ink);
  sheet.getRange("A27").setBackground(t.ll).setFontColor(t.white);
  sheet.getRange("B27").setBackground(t.ll).setFontColor(t.white);
  sheet.getRange("A28").setBackground(t.siw).setFontColor(t.white);
  sheet.getRange("B28").setBackground(t.siw).setFontColor(t.white);
  sheet.getRange("A29:F29").setBackground(t.ess);
  sheet.getRange("A30:D30").setBackground(t.save);
  sheet.getRange("A31:D31").setBackground(t.pay);
  sheet.getRange("A33:G33").setFontWeight("bold");
  sheet.getRange("A34:E34").setBackground(t.paper).setFontWeight("bold").setFontColor(t.mute);
  sheet.getRange("A42:G42").setFontColor(t.mute).setFontSize(9).setWrap(true);

  summarySectionHeader_(sheet, "A46:G46", t.pay, t.ink);
  sheet.getRange("A48").setBackground(t.ll).setFontColor(t.white);
  sheet.getRange("B48").setBackground(t.ll).setFontColor(t.white);
  sheet.getRange("A49").setBackground(t.siw).setFontColor(t.white);
  sheet.getRange("B49").setBackground(t.siw).setFontColor(t.white);
  sheet.getRange("A50:B50").setBackground(t.ess);
  sheet.getRange("A51:B51").setBackground(t.save);
  sheet.getRange("A52:B52").setBackground(t.week);
  sheet.getRange("A54:G54").setFontWeight("bold");
  sheet.getRange("A55:G55").setBackground(t.paper).setFontWeight("bold").setFontColor(t.mute);
  sheet.getRange("A56:A67").setNumberFormat("@");
  sheet.getRange("A69:G69").setFontColor(t.mute).setFontSize(9);

  summarySectionHeader_(sheet, "A74:G74", t.paper, t.ink);
  sheet.getRange("A74:G92").setBackground(t.paper);
  sheet.getRange("A74:G74").setBackground(t.banner).setFontColor(t.bannerText);

  summarySectionHeader_(sheet, "A94:G94", t.save, t.ink);
  sheet.getRange("A94:D108").setBackground(t.save);

  sheet.getRange("B7:D12").setNumberFormat("$#,##0.00");
  sheet.getRange("B15:B19").setNumberFormat("$#,##0.00");
  sheet.getRange("B21:D21").setNumberFormat("$#,##0.00");
  sheet.getRange("B22").setNumberFormat("$#,##0.00");
  sheet.getRange("D22").setNumberFormat("$#,##0.00");
  sheet.getRange("F22").setNumberFormat("$#,##0.00");
  sheet.getRange("B27:F31").setNumberFormat("$#,##0.00");
  sheet.getRange("B35:E40").setNumberFormat("$#,##0.00");
  sheet.getRange("B47").setNumberFormat("@");
  sheet.getRange("C47").setNumberFormat("$#,##0.00");
  sheet.getRange("B48:B52").setNumberFormat("$#,##0.00");
  sheet.getRange("B56:G67").setNumberFormat("$#,##0.00");
  sheet.getRange("B77").setNumberFormat("$#,##0.00");
  sheet.getRange("B82:B84").setNumberFormat("$#,##0.00");
  sheet.getRange("B89:D92").setNumberFormat("$#,##0.00");
  sheet.getRange("B96:D108").setNumberFormat("$#,##0.00");

  sheet.setColumnWidth(1, 230);
  sheet.setColumnWidth(2, 150);
  sheet.setColumnWidth(3, 170);
  sheet.setColumnWidth(4, 140);
  sheet.setColumnWidth(5, 140);
  sheet.setColumnWidth(6, 120);
  sheet.setColumnWidth(7, 110);
  sheet.hideColumns(8, 19);
  sheet.hideColumns(27, 5);
}

function summarySectionHeader_(sheet, a1, bg, fg) {
  const range = sheet.getRange(a1);
  range.merge();
  range.setBackground(bg);
  range.setFontColor(fg);
  range.setFontWeight("bold");
  range.setFontSize(12);
}

function ensureSummaryNumberFormats_(sheet) {
  const expectedB6 = summaryDateInd_("B1");
  if (sheet.getRange("B6").getFormula() !== expectedB6) {
    sheet.getRange("B6").setFormula(expectedB6);
    sheet.getRange("C6").setFormula(summaryDateInd_("C1"));
  }
  sheet.getRange("B6:C6").setNumberFormat("@");
  sheet.getRange("AA2:AA3").setNumberFormat("MMM d");
  sheet.getRange("A47").setNumberFormat("0");
  const monthFormula = '=TEXT(DATE(YEAR(TODAY()),1,1),"MMM")';
  if (sheet.getRange("A56").getFormula() !== monthFormula) {
    for (let m = 1; m <= 12; m++) {
      sheet.getRange(55 + m, 1).setFormula('=TEXT(DATE(YEAR(TODAY()),' + m + ',1),"MMM")');
    }
  }
  sheet.getRange("A56:A67").setNumberFormat("@");

  const props = PropertiesService.getScriptProperties();
  if (props.getProperty("SUMMARY_WEEK_DATE_FMT") === "1") return;
  const ss = sheet.getParent();
  const byName = {};
  ss.getSheets().forEach(weekly => { byName[weekly.getName()] = weekly; });
  getExistingWeekSheetNames_(ss).forEach(name => {
    if (!isCurrentWeeklySheet_(name)) return;
    const weekly = byName[name];
    if (!weekly) return;
    weekly.getRange("B1:C1").setNumberFormat("MMM d");
  });
  props.setProperty("SUMMARY_WEEK_DATE_FMT", "1");
}
