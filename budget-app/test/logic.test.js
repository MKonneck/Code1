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

test("stub A matches the overtime, incentive, and bonus check to the cent", () => {
  const ctx = loadContext({ sheets: {} });
  const pay = ctx.webappPredictPaycheck({
    reg: 76.18,
    ot: 8.03,
    inc: 292.62,
    bonus: 500,
    phone: true,
    otRate: 42.7882
  }, ctx.webappDefaultPaySettings());
  assert.equal(pay.gross, 3406.89);
  assert.equal(pay.fit, 375.06);
  assert.equal(pay.ss, 211.24);
  assert.equal(pay.med, 49.4);
  assert.equal(pay.mi, 136.15);
  assert.equal(pay.k401, 203.72);
  assert.equal(pay.net, 2424.75);
});

test("stub B matches the holiday and PTO check to the cent", () => {
  const ctx = loadContext({ sheets: {} });
  const pay = ctx.webappPredictPaycheck({
    reg: 72.62,
    hol: 12,
    pto: 12,
    phone: true
  }, ctx.webappDefaultPaySettings());
  assert.equal(pay.gross, 2770.98);
  assert.equal(pay.fit, 233.61);
  assert.equal(pay.ss, 171.81);
  assert.equal(pay.med, 40.18);
  assert.equal(pay.mi, 110.74);
  assert.equal(pay.k401, 165.56);
  assert.equal(pay.net, 2042.51);
});

test("one week uses 52 periods and halves phone, LTO, and GTL", () => {
  const ctx = loadContext({ sheets: {} });
  const whole = ctx.webappPredictPaycheck({
    regularHours: 80,
    overtimeHours: 8,
    phone: true
  }, ctx.webappDefaultPaySettings());
  const half = ctx.webappPredictPaycheck({
    regularHours: 80,
    overtimeHours: 8,
    phone: true,
    mode: "half"
  }, ctx.webappDefaultPaySettings());
  assert.equal(whole.periods, 26);
  assert.equal(half.periods, 52);
  assert.equal(whole.earnings.phone, 11.54);
  assert.equal(half.earnings.phone, 5.77);
  assert.equal(whole.earnings.lto, 6.57);
  assert.equal(half.earnings.lto, 3.285);
  assert.ok(half.federal !== whole.federal);
  assert.equal(ctx.webappNormalizePaySettings({ hourlyRate: 26.5, phone: 99, lto: 1 }).phone, undefined);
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
  const home = ctx.webappGetHome({ full: true });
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

  const laterModel = ctx.webappReadModel_(ctx.__ss);
  const ignoreTarget = ctx.webappLogsFromTab(laterModel.tabs["Nov 27 - 2"], "Nov 27 - 2")
    .find((row) => !row.type || row.type === "Uncategorized");
  assert.ok(ignoreTarget);
  const ignored = ctx.webappAssign({ sheet: "Nov 27 - 2", row: ignoreTarget.row, type: "Ignore" });
  assert.equal(ignored.message, "Saved as Ignore");
  assert.equal(ignored.home.sort.some((row) => row.row === ignoreTarget.row && row.sheet === "Nov 27 - 2"), false);
  const shown = ignored.home.purchases.find((row) => row.sheet === "Nov 27 - 2" && row.row === ignoreTarget.row);
  assert.equal(shown.type, "Ignore");
  assert.equal(ctx.webappIsSpend(shown), false);
  const freshHome = ctx.webappGetHome();
  assert.equal(freshHome.sort.some((row) => row.sheet === "Nov 27 - 2" && row.row === ignoreTarget.row), false);
  assert.equal(freshHome.purchases.some((row) => row.type === "Ignore" && row.row === ignoreTarget.row), true);
});

test("dashboard load reads the current pair and leaves history for later", { skip: !fixture }, () => {
  const ctx = fresh();
  const home = ctx.webappGetHome();
  assert.equal(home.partial, true);
  assert.equal(home.historyPending, true);
  assert.equal(home.current.name, "Nov 27 - 2");
  assert.equal(home.period.paycheck, 2042.51);
  assert.ok(home.loadedSheets.indexOf("Nov 27 - 1") >= 0);
  assert.ok(home.loadedSheets.indexOf("Nov 27 - 2") >= 0);
  assert.equal(home.loadedSheets.indexOf("2 - July"), -1);
  assert.equal(home.purchases.some((row) => row.sheet === "2 - July"), false);
  assert.ok(home.weeks.some((week) => week.name === "Aug 7 - 1" && week.hasTab));
  assert.ok(home.sort.some((row) => row.sheet === "Nov 27 - 2"));
  assert.ok(home.trend.length >= 2);
  const history = ctx.webappGetHistory();
  assert.ok(history.purchases.some((row) => row.sheet === "2 - July"));
  assert.equal(history.purchases.some((row) => row.type === "Uncategorized"), false);
  assert.ok(history.sort.length >= home.sort.length);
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

test("Ignore is left out of spending, other money, and Discover", () => {
  const ctx = loadContext({ sheets: {} });
  const ignored = { amount: 12, type: "Ignore", from: "Discover" };
  assert.equal(ctx.webappIsSpend(ignored), false);
  assert.equal(ctx.webappOtherPositive([ignored]), 0);
  assert.equal(ctx.webappDiscoverNotYetChecking([ignored]), 0);
  assert.equal(ctx.webappSpendTotal([ignored, { amount: 4, type: "Living Life", from: "Bank" }]), 4);
  const discover = { amount: 9, type: "Living Life", from: "Discover" };
  assert.equal(ctx.webappDiscoverNotYetChecking([discover, ignored]), 9);
});

test("formula migration excludes Ignore and can run twice", () => {
  const vm = require("vm");
  const mig = {};
  vm.createContext(mig);
  vm.runInContext(fs.readFileSync(path.join(ROOT, "bound-script/Migrations.gs"), "utf8"), mig);
  const b15 = '=SUMIFS(J4:J212,J4:J212,">0",K4:K212,"<>CD Transfer",K4:K212,"<>Savings Transfer",K4:K212,"<>Credit Card Payment",K4:K212,"<>Financing",K4:K212,"<>Account Transfer")';
  const patched = mig.budgetPatchFormula_(b15);
  assert.match(patched, /K4:K212,"<>Account Transfer",K4:K212,"<>Ignore"/);
  assert.equal(mig.budgetPatchFormula_(patched), patched);
  const july = '=SUMIF(J4:J50, ">0", J4:J50)';
  const julyNext = mig.budgetPatchFormula_(july);
  assert.match(julyNext, /^=SUMIFS\(J4:J50/);
  assert.match(julyNext, /"<>Ignore"/);
  assert.equal(mig.budgetPatchFormula_(julyNext), julyNext);
  const b67 = '=SUMIFS($J$4:$J$212,$J$4:$J$212,">0",$K$4:$K$212,"<>Essentials",$K$4:$K$212,"<>Account Transfer")+IFERROR(SUMIFS(INDIRECT("\'"&$B$60&"\'!J4:J212"),INDIRECT("\'"&$B$60&"\'!J4:J212"),">0",INDIRECT("\'"&$B$60&"\'!K4:K212"),"<>Account Transfer"),0)';
  const flow = mig.budgetPatchFormula_(b67);
  assert.equal(flow.split('"<>Ignore"').length - 1, 2);
  assert.ok(flow.includes('INDIRECT("\'"&$B$60&"\'!K4:K212"),"<>Account Transfer",INDIRECT("\'"&$B$60&"\'!K4:K212"),"<>Ignore"'));
  const envelope = '= B27 - SUMIF($K$4:$K$212,"Living Life",$J$4:$J$212)';
  assert.equal(mig.budgetPatchFormula_(envelope), envelope);
  const saved = '=SUMIF($K$4:$K$212,"Account Transfer",$J$4:$J$212)';
  assert.equal(mig.budgetPatchFormula_(saved), saved);
  const summary = '=SUMIFS(INDIRECT("\'"&s&"\'!$J$4:$J$200"),INDIRECT("\'"&s&"\'!$J$4:$J$200"),">0",INDIRECT("\'"&s&"\'!$K$4:$K$200"),"<>Account Transfer",INDIRECT("\'"&s&"\'!$K$4:$K$200"),"<>Ignore")';
  const extended = mig.budgetPatchFormula_(summary);
  assert.ok(extended.includes("$J$4:$J$212"));
  assert.ok(extended.includes("$K$4:$K$212"));
  assert.equal(extended.includes("200"), false);
  assert.equal(mig.budgetPatchFormula_(extended), extended);
  const relative = '=SUMIF(INDIRECT("\'"&A15&"\'!K4:K200"),"Living Life",INDIRECT("\'"&A15&"\'!J4:J200"))';
  const relativeNext = mig.budgetPatchFormula_(relative);
  assert.ok(relativeNext.includes("K4:K212"));
  assert.ok(relativeNext.includes("J4:J212"));
  assert.equal(relativeNext.includes("200"), false);
  const weeks = '=FILTER(Weeks!$C$2:$C$200,Weeks!$A$2:$A$200<=TODAY())';
  assert.equal(mig.budgetPatchFormula_(weeks), weeks);
});

test("type list keeps Account Transfer, Financing, and Ignore", () => {
  const config = fs.readFileSync(path.join(ROOT, "bound-script/config.gs"), "utf8");
  const list = config.slice(config.indexOf("LOG_TYPE_CHOICES"), config.indexOf("LOG_ORIGIN_CHOICES"));
  assert.match(config, /CAT_ACCOUNT_TRANSFER = "Account Transfer"/);
  assert.match(config, /CAT_FINANCING = "Financing"/);
  assert.match(config, /CAT_IGNORE = "Ignore"/);
  assert.match(list, /CAT_ACCOUNT_TRANSFER/);
  assert.match(list, /CAT_FINANCING/);
  assert.match(list, /CAT_IGNORE/);
  assert.match(list, /"Uncategorized"/);
});

test("settings round-trip and a full log refuses another row", { skip: !fixture }, () => {
  const ctx = fresh();
  const saved = ctx.webappSaveSettings({ hourlyRate: 27, phone: 8, lto: 2, gtl: 1 });
  assert.equal(saved.settings.hourlyRate, 27);
  assert.equal(saved.settings.phone, undefined);
  assert.equal(ctx.webappLoadSettings_().hourlyRate, 27);
  const expected = ctx.webappPredictPaycheck({ regularHours: 80, overtimeHours: 8, phone: true }, { hourlyRate: 27 });
  assert.equal(saved.sample.gross, expected.gross);
  assert.equal(saved.sample.net, expected.net);

  const sheet = ctx.__ss.getSheetByName("Nov 27 - 2");
  for (let row = 4; row <= 212; row++) sheet.setCell(row, 8, "2026-12-08");
  assert.throws(() => ctx.webappSaveMove({
    kind: "cd",
    date: "2026-12-08",
    amount: 10
  }), /full/);
});

test("month spent counts weeks that start this month and leaves Ignore out", () => {
  const ctx = loadContext({ sheets: {} });
  const model = {
    weeks: [
      { name: "Nov 13 - 2", start: "2026-11-23", end: "2026-11-29" },
      { name: "Nov 27 - 1", start: "2026-11-30", end: "2026-12-06" },
      { name: "Nov 27 - 2", start: "2026-12-07", end: "2026-12-13" },
      { name: "Dec 11 - 1", start: "2026-12-14", end: "2026-12-20" }
    ],
    tabs: {
      "Dec 11 - 1": {
        cells: {
          H4: "2026-12-15", I4: "Coffee", J4: 5, K4: "Stuff I Want",
          H5: "2026-12-15", I5: "Dup", J5: 8, K5: "Ignore",
          H6: "2026-12-16", I6: "Mystery", J6: 3, K6: ""
        }
      }
    },
    spentBySheet: {
      "Nov 13 - 2": 10,
      "Nov 27 - 1": 70,
      "Nov 27 - 2": 40
    },
    goals: []
  };
  const snap = ctx.webappMonthSnapshot(model, "2026-12-16", "Dec 11 - 1");
  assert.equal(snap.key, "2026-12");
  assert.equal(snap.label, "December");
  assert.equal(snap.weeks, 2);
  assert.equal(snap.spent, 48);
  const november = ctx.webappMonthSnapshot(model, "2026-11-28", "Nov 13 - 2");
  assert.equal(november.label, "November");
  assert.equal(november.spent, 10);
  assert.equal(november.weeks, 1);
});

test("dashboard glance uses the current pair and recent week totals", () => {
  const ctx = loadContext({
    sheets: {
      Weeks: {
        A2: "2026-11-23", B2: "2026-11-29", C2: "Nov 13 - 2",
        A3: "2026-11-30", B3: "2026-12-06", C3: "Nov 27 - 1",
        A4: "2026-12-07", B4: "2026-12-13", C4: "Nov 27 - 2",
        A5: "2026-12-14", B5: "2026-12-20", C5: "Dec 11 - 1"
      },
      "Nov 13 - 2": { B15: 10 },
      "Nov 27 - 1": { B15: 70 },
      "Nov 27 - 2": { B15: 40 },
      "Dec 11 - 1": {
        B4: 1200,
        C21: 2000,
        H4: "2026-12-15", I4: "Coffee", J4: 5, K4: "Stuff I Want",
        H5: "2026-12-15", I5: "Dup", J5: 8, K5: "Ignore",
        H6: "2026-12-16", I6: "Mystery", J6: 3
      },
      "2 - July": {
        H4: "2026-07-02", I4: "Old", J4: 4, K4: "Living Life"
      },
      "Savings Goals": {
        B4: 90, D4: 90, F4: 0,
        A9: "Gun", D9: 100, F9: 40,
        A10: "Kitchen", D10: 50, F10: 50
      }
    }
  });
  ctx.WEBAPP_TODAY_OVERRIDE = "2026-12-16";
  const home = ctx.webappGetHome();
  assert.equal(home.partial, true);
  assert.equal(home.current.name, "Dec 11 - 1");
  assert.ok(home.loadedSheets.indexOf("Dec 11 - 1") >= 0);
  assert.equal(home.loadedSheets.indexOf("Nov 27 - 2"), -1);
  assert.equal(home.loadedSheets.indexOf("2 - July"), -1);
  assert.equal(home.purchases.some((row) => row.sheet === "2 - July"), false);
  assert.equal(home.month.spent, 48);
  assert.equal(home.month.weeks, 2);
  assert.equal(home.month.label, "December");
  assert.equal(home.trend[0].start, "2026-11-23");
  const glance = ctx.webappGlance(home);
  assert.equal(glance.checking, 1200);
  assert.equal(glance.weekSpent, 8);
  assert.equal(glance.monthSpent, 48);
  assert.equal(glance.paycheck, 2000);
  assert.equal(glance.toSort, 1);
  assert.equal(glance.saved, 90);
  assert.equal(glance.goalsTracked, 2);
  assert.equal(glance.goalsDone, 1);
  assert.equal(glance.goalsRatio, 0.6);
  assert.equal(glance.historyPending, true);
});

test("the page has a phone and laptop view switch", () => {
  const html = fs.readFileSync(path.join(ROOT, "WebAppClient.html"), "utf8");
  const css = fs.readFileSync(path.join(ROOT, "WebAppStyles.html"), "utf8");
  assert.match(html, /data-layout-choice="phone"/);
  assert.match(html, /data-layout-choice="laptop"/);
  assert.match(html, /budget-view/);
  assert.match(css, /data-layout="laptop"/);
  assert.match(css, /data-layout="phone"/);
});
