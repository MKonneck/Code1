#!/usr/bin/env python3
"""Print a JSON workbook fixture for the budget web app tests.

Reads the Weekly Budgets xlsx. Omits certificate numbers, photo URLs, and
hex message ids. Does not write a file.
"""

import datetime
import json
import sys

import openpyxl
from openpyxl.utils import get_column_letter


def cell_out(value):
    if value is None:
        return None
    if hasattr(value, "text"):
        return str(value.text)
    if isinstance(value, datetime.datetime):
        return value.strftime("%Y-%m-%d")
    if isinstance(value, datetime.date):
        return value.strftime("%Y-%m-%d")
    if isinstance(value, str):
        text = value.strip()
        if len(text) >= 8 and all(ch in "0123456789abcdefABCDEF" for ch in text):
            return None
        return value
    if isinstance(value, (int, float)):
        return value
    return str(value)


def put(cells, row, col, value):
    out = cell_out(value)
    if out is None or out == "":
        return
    cells[f"{get_column_letter(col)}{row}"] = out


def main():
    path = sys.argv[1]
    wb = openpyxl.load_workbook(path, data_only=False)
    sheets = {}

    weeks = wb["Weeks"]
    week_cells = {}
    for row in range(2, weeks.max_row + 1):
        for col in range(1, 4):
            put(week_cells, row, col, weeks.cell(row, col).value)
    sheets["Weeks"] = week_cells

    goals = wb["Savings Goals"]
    goal_cells = {}
    for col, letter in ((2, "B"), (4, "D"), (6, "F")):
        put(goal_cells, 4, col, goals.cell(4, col).value)
    for row in range(9, 21):
        put(goal_cells, row, 1, goals.cell(row, 1).value)
        put(goal_cells, row, 4, goals.cell(row, 4).value)
        put(goal_cells, row, 6, goals.cell(row, 6).value)
    sheets["Savings Goals"] = goal_cells

    subs = wb["Logged Subscriptions"]
    sub_cells = {}
    for row in range(2, 26):
        put(sub_cells, row, 2, subs.cell(row, 2).value)
    sheets["Logged Subscriptions"] = sub_cells

    for name in wb.sheetnames:
        ws = wb[name]
        if ws["H3"].value != "Date":
            continue
        cells = {"H3": "Date"}
        for row in range(4, 74):
            put(cells, row, 2, ws.cell(row, 2).value)
            put(cells, row, 3, ws.cell(row, 3).value)
        for row in range(4, 213):
            for col in range(8, 15):
                put(cells, row, col, ws.cell(row, col).value)
        sheets[name] = cells

    json.dump({"sheets": sheets}, sys.stdout)


if __name__ == "__main__":
    main()
