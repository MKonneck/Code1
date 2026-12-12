const { test } = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const { findXlsx, loadFixture, loadContext, ROOT } = require("./harness");

const xlsxPath = findXlsx();
const fixture = xlsxPath ? loadFixture(xlsxPath) : null;

function fresh() {
  const ctx = loadContext(fixture);
  ctx.WEBAPP_TODAY_OVERRIDE = "2026-12-12";
  return ctx;
}

test("80-hour paycheck matches the 2026 Pub 15-T worksheet", () => {
  const ctx = loadContext({ sheets: {} });
  const pay = ctx.webappPredictPaycheck(
    { mode: "whole", regularHours: 80, overtimeHours: 0, holidayHours: 0 },
    ctx.webappDefaultPaySettings()
  );
  assert.equal(pay.gross, 2120);
  assert.equal(pay.periods, 26);
  assert.equal(pay.adjustedAnnual, 46520);
  assert.equal(pay.annualFederal, 4434.4);
  assert.equal(pay.federal, 170.55);
  assert.equal(pay.socialSecurity, 131.44);
  assert.equal(pay.medicare, 30.74);
  assert.equal(pay.fica, 162.18);
  assert.equal(pay.michigan, 80.46);
  assert.equal(pay.phone, 0);
  assert.equal(pay.net, 1706.81);
});

test("half paycheck uses 52 periods and halves the fixed deductions", () => {
  const ctx = loadContext({ sheets: {} });
  const settings = Object.assign(ctx.webappDefaultPaySettings(), { phone: 10, lto: 4, gtl: 2 });
  const half = ctx.webappPredictPaycheck(
    { mode: "half", regularHours: 40, overtimeHours: 0, holidayHours: 0 },
    settings
  );
  const whole = ctx.webappPredictPaycheck(
    { mode: "whole", regularHours: 80, overtimeHours: 0, holidayHours: 0 },
    settings
  );
  assert.equal(half.periods, 52);
  assert.equal(half.gross, 1060);
  assert.equal(half.adjustedAnnual, whole.adjustedAnnual);
  assert.equal(half.federal, 85.28);
  assert.equal(half.phone, 5);
  assert.equal(half.lto, 2);
  assert.equal(half.gtl, 1);
  assert.equal(half.socialSecurity, 65.72);
  assert.equal(half.medicare, 15.37);
  assert.equal(half.michigan, 40.23);
  assert.equal(half.net, 845.4);
  assert.equal(whole.phone, 10);
  assert.equal(whole.federal, 170.55);
});

test("overtime is 1.5x, holiday defaults to straight time, step 2 uses the other table", () => {
  const ctx = loadContext({ sheets: {} });
  const settings = ctx.webappDefaultPaySettings();
  const ot = ctx.webappPredictPaycheck({ mode: "whole", regularHours: 80, overtimeHours: 2, holidayHours: 8 }, settings);
  assert.equal(ot.gross, 2120 + 2 * 26.5 * 1.5 + 8 * 26.5);
  const step2 = ctx.webappPredictPaycheck(
    { mode: "whole", regularHours: 80, overtimeHours: 0, holidayHours: 0 },
    Object.assign(settings, { step2Checked: true })
  );
  assert.equal(step2.adjustedAnnual, 55120);
  assert.equal(step2.annualFederal, 7711.4);
  assert.equal(step2.federal, 296.59);
});

test("social security stops at the wage base and extra Medicare starts over $200,000", () => {
  const ctx = loadContext({ sheets: {} });
  const settings = Object.assign(ctx.webappDefaultPaySettings(), {
    ytdSocialSecurityWages: 184000,
    ytdMedicareWages: 199000
  });
  const pay = ctx.webappPredictPaycheck({ mode: "whole", regularHours: 80, overtimeHours: 0, holidayHours: 0 }, settings);
  assert.equal(pay.socialSecurity, 31);
  assert.equal(pay.additionalMedicare, 10.08);
  assert.equal(pay.fica, ctx.webappRound2(31 + 30.74 + 10.08));
});

test("the phone page carries the same paycheck logic as the script", () => {
  const html = fs.readFileSync(path.join(ROOT, "WebAppClient.html"), "utf8");
  const start = html.indexOf("/* BEGIN SHARED LOGIC */");
  const end = html.indexOf("/* END SHARED LOGIC */");
  assert.ok(start >= 0 && end > start);
  const embedded = html.slice(start + "/* BEGIN SHARED LOGIC */".length, end).trim();
  const source = fs.readFileSync(path.join(ROOT, "WebAppLogic.gs"), "utf8").trim();
  assert.equal(embedded, source);
});

test("new files do not reuse function names from the bound script", () => {
  const uploadDir = "/home/ubuntu/.cursor/projects/agent-repos-Code1/uploads";
  if (!fs.existsSync(uploadDir)) return;
  const existing = new Set();
  for (const file of fs.readdirSync(uploadDir)) {
    if (!file.endsWith(".gs")) continue;
    const source = fs.readFileSync(path.join(uploadDir, file), "utf8");
    for (const match of source.matchAll(/function\s+([A-Za-z0-9_]+)\s*\(/g)) existing.add(match[1]);
  }
  const ours = fs.readFileSync(path.join(ROOT, "WebApp.gs"), "utf8") + fs.readFileSync(path.join(ROOT, "WebAppLogic.gs"), "utf8");
  const collisions = [];
  for (const match of ours.matchAll(/function\s+([A-Za-z0-9_]+)\s*\(/g)) {
    if (existing.has(match[1])) collisions.push(match[1]);
  }
  assert.deepEqual(collisions, []);
  assert.equal(existing.has("doGet"), false);
});

test("plans never touch B11:B13 and never delete rows", () => {
  const ctx = loadContext({ sheets: {} });
  assert.throws(() => ctx.webappAssertPlanSafe({
    sets: [{ sheet: "Nov 27 - 1", row: 11, col: 2, value: "nope" }]
  }), /B11:B13|outside the log/);
  assert.throws(() => ctx.webappAssertPlanSafe({
    sets: [{ sheet: "Nov 27 - 1", row: 12, col: 2, value: "nope" }]
  }), /B11:B13|outside the log/);
  assert.throws(() => ctx.webappAssertPlanSafe({
    sets: [{ sheet: "Nov 27 - 1", row: 13, col: 2, value: "nope" }]
  }), /B11:B13|outside the log/);
  assert.throws(() => ctx.webappAssertPlanSafe({ deletes: [{ sheet: "Nov 27 - 1", row: 4 }] }), /delete/i);
  assert.throws(() => ctx.webappAssertPlanSafe({
    sets: [{ sheet: "Nov 27 - 1", row: 213, col: 8, value: "x" }]
  }), /outside the log/);
});

test("sheet fixture: week lookup, C21, subscriptions, and spend rules", { skip: !fixture }, () => {
  const ctx = fresh();
  const home = ctx.webappGetHome();
  assert.equal(home.current.name, "Nov 27 - 2");
  assert.equal(home.current.start, "2026-12-07");
  assert.equal(home.current.end, "2026-12-13");
  assert.equal(home.current.weekNum, 2);
  assert.deepEqual(home.current.pair, ["Nov 27 - 1", "Nov 27 - 2"]);
  assert.equal(home.period.paycheck, 2042.51);
  assert.equal(home.period.paycheckHalf, 1021.26);
  assert.equal(ctx.__ss.getSheetByName("Nov 27 - 1").getCell(21, 3), 2042.51);
  assert.equal(ctx.__ss.getSheetByName("Nov 27 - 2").getCell(21, 3), 2042.51);

  const model = ctx.webappReadModel_(ctx.__ss);
  assert.equal(model.subscriptionsMonthly, 811.56);

  const week1 = ctx.webappLogsFromTab(model.tabs["Nov 27 - 1"], "Nov 27 - 1");
  const transfer = week1.find((row) => row.type === "Account Transfer" && row.amount === 7000);
  assert.ok(transfer, "expected the $7,000 account transfer");
  const spent = ctx.webappSpendTotal(week1);
  const positive = ctx.webappRound2(week1.reduce((sum, row) => sum + (row.amount > 0 ? row.amount : 0), 0));
  assert.ok(spent < positive);
  assert.equal(ctx.webappRound2(positive - spent) >= 7000, true);
  assert.equal(ctx.webappIsSpend(transfer), false);

  assert.equal(ctx.webappFindWeek(model.weeks, "2026-12-06").name, "Nov 27 - 1");
  assert.equal(ctx.webappFindWeek(model.weeks, "2026-12-07").name, "Nov 27 - 2");
  assert.equal(ctx.webappFindWeek(model.weeks, "2026-12-13").name, "Nov 27 - 2");
  assert.equal(ctx.webappFindWeek(model.weeks, "2026-12-14").name, "Dec 11 - 1");

  const gun = home.goals.items.find((goal) => goal.name === "Gun");
  const kitchen = home.goals.items.find((goal) => goal.name === "Kitchen Supplies");
  assert.ok(gun && gun.saved > 0);
  assert.ok(kitchen && kitchen.saved > 0);
  assert.ok(home.goals.total >= home.goals.earmarked);
  assert.equal(typeof home.goals.unassigned, "number");

  const sortOnCurrent = home.sort.filter((row) => row.sheet === "Nov 27 - 2");
  assert.ok(sortOnCurrent.length >= 4);
  assert.ok(sortOnCurrent.some((row) => String(row.merchant).indexOf("CTLP") === 0));
  assert.equal(home.purchases.some((row) => row.type === "Uncategorized"), false);
  assert.ok(home.purchases.some((row) => row.sheet === "2 - July"));
  assert.ok(home.purchases.every((row) => !ctx.webappIsHexId(row.note)));
});

test("sheet fixture: envelopes follow the weekly formulas", { skip: !fixture }, () => {
  const ctx = fresh();
  const model = ctx.webappReadModel_(ctx.__ss);
  const env = ctx.webappEnvelopes(model, "Nov 27 - 1");
  const logs = ctx.webappLogsFromTab(model.tabs["Nov 27 - 1"], "Nov 27 - 1");
  const ll = ctx.webappSumType(logs, "Living Life");
  const siw = ctx.webappSumType(logs, "Stuff I Want");
  // B21 is 904.10, monthly essentials 811.56, 30% of what's left after the weekly slice.
  const leftAfter = 904.1 - 811.56 / 4;
  assert.ok(Math.abs(env.livingLife - (leftAfter * 0.3 - ll)) < 0.02);
  assert.ok(Math.abs(env.stuff - (leftAfter * 0.3 - siw)) < 0.02);
  assert.ok(Math.abs(env.leftForWeek - (env.livingLife + env.stuff)) < 0.02);
  const essentialsSpent = ctx.webappEssentialsSpentThrough(model, model.weeks.find((week) => week.name === "Nov 27 - 1"));
  assert.ok(Math.abs(env.essentials - (811.56 - essentialsSpent)) < 0.02);
  // Cached sheet result from the export was about -$538.07. Allow a dollar of drift.
  assert.ok(Math.abs(env.essentials - (-538.07)) < 1, "essentials left was " + env.essentials);
});

test("sheet fixture: writes land in the log and C21, and B11 stays a formula", { skip: !fixture }, () => {
  const ctx = fresh();
  const sheet = ctx.__ss.getSheetByName("Nov 27 - 2");
  const b11 = sheet.getCell(11, 2);
  const b12 = sheet.getCell(12, 2);
  const b13 = sheet.getCell(13, 2);
  assert.match(String(b11), /^=/);
  const beforeRows = ctx.webappLogsFromTab(ctx.webappReadModel_(ctx.__ss).tabs["Nov 27 - 2"], "Nov 27 - 2").length;

  const saved = ctx.webappSaveMove({
    kind: "savings",
    date: "2026-12-08",
    amount: 40,
    goal: "Gun"
  });
  assert.match(saved.message, /Nov 27 - 2/);
  assert.equal(sheet.getCell(11, 2), b11);
  assert.equal(sheet.getCell(12, 2), b12);
  assert.equal(sheet.getCell(13, 2), b13);
  const after = ctx.webappLogsFromTab(ctx.webappReadModel_(ctx.__ss).tabs["Nov 27 - 2"], "Nov 27 - 2");
  assert.equal(after.length, beforeRows + 1);
  const added = after.find((row) => row.type === "Savings Transfer" && row.amount === 40 && row.goal === "Gun");
  assert.ok(added);
  assert.equal(added.date, "2026-12-08");
  assert.equal(sheet.getCell(added.row, 11), "Savings Transfer");

  const unassigned = ctx.webappSaveMove({
    kind: "savings",
    date: "2026-12-08",
    amount: 15,
    goal: "Unassigned"
  });
  assert.ok(unassigned.ok);
  const blank = ctx.webappLogsFromTab(ctx.webappReadModel_(ctx.__ss).tabs["Nov 27 - 2"], "Nov 27 - 2")
    .find((row) => row.amount === 15 && row.type === "Savings Transfer");
  assert.equal(blank.goal, "");

  const between = ctx.webappSaveMove({
    kind: "between",
    date: "2026-12-09",
    amount: 25,
    fromGoal: "Gun",
    toGoal: "Kitchen Supplies"
  });
  assert.ok(between.ok);
  const legs = ctx.webappLogsFromTab(ctx.webappReadModel_(ctx.__ss).tabs["Nov 27 - 2"], "Nov 27 - 2")
    .filter((row) => row.merchant.indexOf("Gun → Kitchen") === 0);
  assert.equal(legs.length, 2);
  assert.equal(ctx.webappRound2(legs[0].amount + legs[1].amount), 0);
  assert.deepEqual(legs.map((row) => row.goal).sort(), ["Gun", "Kitchen Supplies"]);

  const cd = ctx.webappSaveMove({ kind: "cd", date: "2026-12-10", amount: 100 });
  assert.ok(cd.ok);
  const account = ctx.webappSaveMove({
    kind: "account",
    date: "2026-12-10",
    amount: 50,
    fromAccount: "Checking",
    toAccount: "Savings account"
  });
  assert.ok(account.ok);
  const transfer = ctx.webappLogsFromTab(ctx.webappReadModel_(ctx.__ss).tabs["Nov 27 - 2"], "Nov 27 - 2")
    .find((row) => row.type === "Account Transfer" && row.amount === 50);
  assert.equal(transfer.from, "Bank");
  assert.equal(ctx.webappIsSpend(transfer), false);
  assert.equal(sheet.getCell(11, 2), b11);

  const income = ctx.webappSaveIncome({ date: "2026-12-11", amount: 1920, mode: "set" });
  assert.match(income.message, /C21/);
  assert.equal(ctx.__ss.getSheetByName("Nov 27 - 1").getCell(21, 3), 1920);
  assert.equal(ctx.__ss.getSheetByName("Nov 27 - 2").getCell(21, 3), 1920);
  assert.equal(sheet.getCell(11, 2), b11);
  assert.equal(sheet.getCell(20, 3), "");

  const addedIncome = ctx.webappSaveIncome({ date: "2026-12-11", amount: 20, mode: "add" });
  assert.ok(addedIncome.ok);
  assert.equal(ctx.__ss.getSheetByName("Nov 27 - 1").getCell(21, 3), 1940);
  assert.equal(ctx.__ss.getSheetByName("Nov 27 - 2").getCell(21, 3), 1940);

  const model = ctx.webappReadModel_(ctx.__ss);
  const open = model.tabs["Nov 27 - 2"];
  const target = ctx.webappLogsFromTab(open, "Nov 27 - 2").find((row) => row.type === "Uncategorized");
  assert.ok(target);
  const assigned = ctx.webappAssign({ sheet: "Nov 27 - 2", row: target.row, type: "Living Life" });
  assert.equal(assigned.message, "Saved as Living Life");
  assert.equal(sheet.getCell(target.row, 11), "Living Life");
  assert.equal(sheet.getCell(target.row, 8), target.date);
  assert.equal(sheet.getCell(target.row, 14), "");
  const stillThere = ctx.webappLogsFromTab(ctx.webappReadModel_(ctx.__ss).tabs["Nov 27 - 2"], "Nov 27 - 2")
    .some((row) => row.row === target.row);
  assert.equal(stillThere, true);

  const home = ctx.webappGetHome();
  assert.equal(home.sort.some((row) => row.sheet === "Nov 27 - 2" && row.row === target.row), false);
  assert.equal(home.period.paycheck, 1940);
});

test("sheet fixture: money flow uses the same weeks as the tab formulas", { skip: !fixture }, () => {
  const ctx = fresh();
  const model = ctx.webappReadModel_(ctx.__ss);
  const flow = ctx.webappMoneyFlow(model, "Nov 27 - 1");
  assert.equal(flow.sources.previous, "Nov 13 - 2");
  assert.equal(flow.sources.startBalanceFrom, "Nov 13 - 1");
  assert.equal(flow.sources.paycheckFrom, "Nov 27 - 2");
  const here = ctx.webappTabLogs(model, "Nov 27 - 1");
  const prev = ctx.webappTabLogs(model, "Nov 13 - 2");
  const living = ctx.webappRound2(ctx.webappSumType(here, "Living Life") + ctx.webappSumType(prev, "Living Life"));
  assert.equal(flow.livingLife, living);
  assert.equal(typeof flow.actual, "number");
});

test("settings round-trip and a full log refuses another row", { skip: !fixture }, () => {
  const ctx = fresh();
  const saved = ctx.webappSaveSettings({ hourlyRate: 27, phone: 8, lto: 2, gtl: 1, michiganExemptions: 1 });
  assert.equal(saved.settings.hourlyRate, 27);
  assert.equal(saved.settings.phone, 8);
  assert.equal(ctx.webappLoadSettings_().gtl, 1);
  assert.equal(saved.sample.gross, 2160);

  const sheet = ctx.__ss.getSheetByName("Nov 27 - 2");
  for (let row = 4; row <= 212; row++) sheet.setCell(row, 8, "2026-12-08");
  assert.throws(() => ctx.webappSaveMove({
    kind: "cd",
    date: "2026-12-08",
    amount: 10
  }), /full/);
});
