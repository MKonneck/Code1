const { test } = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const context = { console };
vm.createContext(context);
vm.runInContext(
  fs.readFileSync(path.join(__dirname, "../bound-script/core.gs"), "utf8"),
  context,
  { filename: "core.gs" }
);

const dec15 = [
  "A purchase was charged to your account. \r\n\r\n",
  "About your Discover it Card ending in 7495\r\n\r\n",
  "As requested, we're notifying you that on Dec. 15, 2026, at VISIBLE, ",
  "a pending authorization or purchase in the amount of $35.00 was placed or charged on your Discover it Card.\r\n\r\n",
  "Note: You'll receive this notification for both purchases"
].join("");

function assertCharge(tx, merchant, amount, year, month, day) {
  assert.ok(tx, "expected a parsed charge");
  assert.equal(tx.merchant, merchant);
  assert.equal(tx.amount, amount);
  assert.equal(tx.date.getFullYear(), year);
  assert.equal(tx.date.getMonth(), month);
  assert.equal(tx.date.getDate(), day);
}

test("Dec 15 Discover alert parses merchant, date, and amount", () => {
  assertCharge(context.parseDiscover(dec15), "VISIBLE", "35.00", 2026, 11, 15);
});

test("Dec 8 Discover alert of the same shape parses", () => {
  const body = dec15
    .replace("7495", "9789")
    .replace("Dec. 15, 2026", "Dec. 8, 2026")
    .replace("VISIBLE", "Amazon")
    .replace("$35.00", "$45.55");
  assertCharge(context.parseDiscover(body), "Amazon", "45.55", 2026, 11, 8);
});

test("the same sentence still parses when Capital One wraps it in HTML", () => {
  const html = "<html><body><p>on Dec. 12, 2026, at Biggby, a pending authorization or purchase in the amount of $10.95 was placed.</p></body></html>";
  assertCharge(context.parseDiscover(html), "Biggby", "10.95", 2026, 11, 12);
});

test("the older Merchant / Date / Amount HTML alert still parses", () => {
  const html = "<div>Merchant: STORE NAME</div><div>Date: Dec. 5, 2026</div><div>Amount: $12.34</div>";
  assertCharge(context.parseDiscover(html), "STORE NAME", "12.34", 2026, 11, 5);
});

test("mail that is not a Discover charge is left alone", () => {
  assert.equal(context.parseDiscover("Your statement is ready."), null);
  assert.equal(context.parseDiscover(""), null);
});
