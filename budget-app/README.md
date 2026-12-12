# Budget web app

A private page for the Weekly Budgets sheet. It lives in the same Apps Script project as the email import. Do not edit or replace those files.

## Add the files

1. Open the Weekly Budgets sheet. Choose **Extensions → Apps Script**.
2. Leave every existing file as it is.
3. Click **+** and add these five files. Use **Script** for the `.gs` files and **HTML** for the `.html` files. Name them exactly:
   - `WebApp.gs`
   - `WebAppLogic.gs`
   - `WebApp.html`
   - `WebAppStyles.html`
   - `WebAppClient.html`
4. Paste the matching file from this folder into each one. Save.

## Manifest

1. Open the gear (**Project Settings**) and turn on **Show "appsscript.json" manifest file**.
2. Change only the `webapp` block to:

```json
"webapp": {
  "executeAs": "USER_DEPLOYING",
  "access": "MYSELF"
}
```

That is "run as me" and "only me." Leave the Gmail, Drive, and Calendar services in the file. If your live manifest has extra services, keep them. The `appsscript.json` in this folder is the export this app was built from, with that block already set.

## Deploy

1. **Deploy → New deployment**. Click the gear and choose **Web app**.
2. Execute as: **Me**.
3. Who has access: **Only myself**.
4. Click **Deploy** and approve the permissions. Gmail may be on that list because the importer is in the same project. This page only reads and writes the spreadsheet.
5. Copy the URL. It ends in `/exec`.

## On the iPhone

1. Open that URL in Safari, signed into the same Google account.
2. Tap **Share → Add to Home Screen**.
3. Open **Budget** from the home screen.

## What a save does

- A move adds a log row in columns H–N, between rows 4 and 212, the same place the importer writes. Rows are never deleted. A full log refuses the save.
- Income writes **C21** on both weeks of that pay period. The sheet keeps the full paycheck there (the label on the tab says C21, not C20). **Set paycheck** replaces the number. **Add other income** adds to it. The email import also adds every bank deposit into C21, so look at "On the sheet now" before you save.
- Sort changes column K (Type). A savings goal is written in column N (For). Any other type clears For. A blank For means Unassigned.
- Moving between goals writes two Savings Transfer rows, one minus and one plus, so Total saved does not change.
- B11, B12, and B13 are never changed. Those cells are the envelope formulas.

## Paycheck math

$26.50 an hour, editable. Phone reimbursement ($11.54), LTO ($6.57), and GTL ($0.14) are fixed from the pay stub. The check adds a 10% second-shift premium and 15% on overtime hours, takes 6% 401(k) (and shows the 4% match), and taxes incentive and bonus as supplemental wages at 22%. One week uses 52 federal periods and halves phone, LTO, and GTL. Defaults are 80 regular hours and 8 overtime, with the phone reimbursement on. Two real stubs are the test: 76.18 regular + 8.03 OT + $292.62 incentive + $500 bonus nets $2,424.75, and 72.62 regular + 12 holiday + 12 PTO nets $2,042.51. Only the hourly rate is saved, in the script properties.

## Optional clasp

Do not `clasp push` this folder by itself. That would replace the whole script and delete the importer.

1. `clasp clone` the existing project into its own folder.
2. Copy the five files above in next to the old ones.
3. Then `clasp push`.

`.clasp.json.example` shows the shape. The script id is under Project Settings.

## Sheet assumptions

- The paycheck cell is C21 on both tabs of the pair. C20 is empty.
- The Weeks tab picks which tab a date belongs on.
- Purchases include the old July tabs (`2 - July`, `3 - July`). Savings totals follow the names on the Weeks tab, same as the sheet's goal formulas, so those old names are not in the goal total.
- Account transfers, savings, CD transfers, card payments, and financing are not spending. That matches the "Spent this week" formula.
- Checking "Off by" is the same math as the money-flow block on the weekly tab (B61:B73).
