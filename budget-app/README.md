# Budget web app

A private page for the Weekly Budgets sheet. It lives in the same Apps Script project as the email import.

## Replace these files

Open the Weekly Budgets sheet. Choose **Extensions → Apps Script**. Paste over the file with the same name. Do not delete files that are not in this list. `savings.gs` is not here; leave it as it is.

Bound script (the importer and the sheet menu). These are full files, ready to paste:

- `bound-script/config.gs`
- `bound-script/core.gs`
- `bound-script/cardTracking.gs`
- `bound-script/automation.gs`
- `bound-script/interface.gs`
- `bound-script/summary.gs`
- `bound-script/investments.gs`
- `bound-script/snapshots.gs`
- `bound-script/Migrations.gs` — this one is new. Click **+**, choose **Script**, and name it `Migrations`.

Web app (replace the five that are already in the project):

- `WebApp.gs`
- `WebAppLogic.gs`
- `WebApp.html`
- `WebAppStyles.html`
- `WebAppClient.html`

If the web app files are not there yet, add them with **+**. Use **Script** for `.gs` and **HTML** for `.html`. Name them exactly as above. Save.

## Run once

In the sheet, choose **Functions → Apply Ignore type to all weeks**.

That refreshes the Type dropdown (Account Transfer, Financing, Ignore) on every existing log tab, and adds `<>Ignore` to the spend and checking formulas. It does not delete rows, and it does not change B11:B13. Running it again does nothing further. New weekly tabs pick up the dropdown from `LOG_TYPE_CHOICES` when they are created, so this menu item is what updates the tabs you already have.

You do need to run it. Until you do, an Ignore row still counts in **Spent this week** (B15) and in the checking "Other" and Discover lines (B67 and B69). Run it again if Summary or a weekly helper still sums the log only through row 200. The same function extends those J and K ranges to row 212. It still does not delete rows or change B11:B13.

## Deploy

The first screen reads the current pay period, the savings totals, and the last few weeks' spent numbers. Older purchases load after that, on the Sort and All tabs. A saved copy of that screen is reused until you edit the sheet or save from the phone.

Editing the script does not update the phone page until you publish a new version.

1. **Deploy → Manage deployments**.
2. Edit the existing web app deployment (pencil).
3. **Version → New version**. Deploy.

If there is no web app deployment yet: **Deploy → New deployment**, gear, **Web app**. Execute as **Me**. Who has access: **Only myself**. The URL ends in `/exec`. Keep that URL when you publish later versions.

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

Gmail may be on the permission list because the importer is in the same project. This page only reads and writes the spreadsheet.

## On the iPhone

1. Open that URL in Safari, signed into the same Google account.
2. Tap **Share → Add to Home Screen**.
3. Open **Budget** from the home screen.

## What a save does

- A move adds a log row in columns H–N, between rows 4 and 212, the same place the importer writes. Rows are never deleted. A full log refuses the save.
- Income writes **C21** on both weeks of that pay period. The sheet keeps the full paycheck there (the label on the tab says C21, not C20). **Set paycheck** replaces the number. **Add other income** adds to it. The email import also adds every bank deposit into C21, so look at "On the sheet now" before you save.
- Sort changes column K (Type). A savings goal is written in column N (For). Any other type clears For. A blank For means Unassigned.
- **Ignore** removes the row from Unassigned and from every total: spending categories, savings goals, and the checking reconciliation (it is not in Other, not in Saved + transfers, and not added back as a Discover charge). Use it for a duplicate or a row that is not real money movement. If the money really left the bank, leave it in a category or Account Transfer so "Off by" can still see it. All purchases shows these rows as **Ignored**, and that chip filters to them.
- Moving between goals writes two Savings Transfer rows, one minus and one plus, so Total saved does not change.
- B11, B12, and B13 are never changed. Those cells are the envelope formulas.

## Paycheck math

$26.50 an hour, editable. Phone reimbursement ($11.54), LTO ($6.57), and GTL ($0.14) are fixed from the pay stub. The check adds a 10% second-shift premium and 15% on overtime hours, takes 6% 401(k) (and shows the 4% match), and taxes incentive and bonus as supplemental wages at 22%. One week uses 52 federal periods and halves phone, LTO, and GTL. Defaults are 80 regular hours and 8 overtime, with the phone reimbursement on. Two real stubs are the test: 76.18 regular + 8.03 OT + $292.62 incentive + $500 bonus nets $2,424.75, and 72.62 regular + 12 holiday + 12 PTO nets $2,042.51. Only the hourly rate is saved, in the script properties.

## Optional clasp

Do not `clasp push` this folder by itself. That would replace the whole script and delete the importer.

1. `clasp clone` the existing project into its own folder.
2. Copy the web app files and the `bound-script` files in next to the old ones, using the Apps Script file names (`Migrations.gs`, not a folder).
3. Then `clasp push`.

`.clasp.json.example` shows the shape. The script id is under Project Settings.

## Sheet assumptions

- The paycheck cell is C21 on both tabs of the pair. C20 is empty.
- The Weeks tab picks which tab a date belongs on.
- Purchases include the old July tabs (`2 - July`, `3 - July`). Savings totals follow the names on the Weeks tab, same as the sheet's goal formulas, so those old names are not in the goal total.
- Account transfers, savings, CD transfers, card payments, financing, and Ignore are not spending. That matches the "Spent this week" formula after the one-time update.
- Checking "Off by" is the same math as the money-flow block on the weekly tab (B61:B73). Ignore is excluded from that math on purpose. Financing still sits in Other, and Account Transfer still sits in Saved + transfers, because those amounts really leave checking.
