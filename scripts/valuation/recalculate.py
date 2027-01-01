"""Has LibreOffice work out every formula in a workbook for itself, and fails when one differs from the number saved in it.

    python scripts/valuation/recalculate.py lyra-modelling/valuation/vertiv-2026-12-24.xlsx

Needs LibreOffice and openpyxl. The workbook itself is not changed: a copy is stripped of its saved answers first, so
LibreOffice cannot simply hand them back.
"""
from __future__ import annotations

import subprocess
import sys
import tempfile
from pathlib import Path

from openpyxl import load_workbook


def main(name: str) -> int:
    saved = load_workbook(name, data_only=True)
    formulas = load_workbook(name)
    with tempfile.TemporaryDirectory() as folder:
        bare, answered = Path(folder, "bare"), Path(folder, "answered")
        bare.mkdir()
        copy = bare / "workbook.xlsx"
        formulas.save(copy)  # openpyxl writes formulas without their answers
        subprocess.run(["soffice", "--headless", "--convert-to", "xlsx", "--outdir", str(answered), str(copy)], check=True, stdout=subprocess.DEVNULL)
        found = load_workbook(answered / "workbook.xlsx", data_only=True)

    count, wrong = 0, []
    for sheet in formulas:
        for row in sheet.iter_rows():
            for cell in row:
                if cell.data_type != "f":
                    continue
                count += 1
                ours, theirs = saved[sheet.title][cell.coordinate].value, found[sheet.title][cell.coordinate].value
                if hasattr(ours, "isoformat"):
                    same = ours == theirs
                elif isinstance(ours, (int, float)) and isinstance(theirs, (int, float)):
                    same = abs(ours - theirs) <= 1e-9 * max(1.0, abs(ours))
                else:
                    same = ours == theirs
                if not same:
                    wrong.append(f"{sheet.title}!{cell.coordinate} {cell.value}: saved {ours!r}, LibreOffice {theirs!r}")
    print(f"{count} formulas, {len(wrong)} different")
    print("\n".join(wrong[:20]))
    return 1 if wrong or not count else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1]))
