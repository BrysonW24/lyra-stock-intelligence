"""Reads what one valuation needs and prints it: accounts from SEC company facts, one dated close, a beta worked out
from closes, and the US Treasury's 10 year yield. It stores nothing, touches no database and needs no key.

Runs on GitHub only (.github/workflows/valuation-read.yml, on its own branch). Every line it prints is public: SEC
filings, a published yield, one closing price a company. scripts/valuation/keep-facts.mjs keeps the lines the workbook
uses in lyra-modelling/valuation/, and the workbook is built from that file, so anyone can build it again.

Nothing filed after VALUATION_DATE is printed. Where a period was reported more than once by then, the newest report wins.

    VALUATION_DATE=2026-12-24 python -m workers.valuation.read_accounts
"""
from __future__ import annotations

import csv
import io
import json
import math
import os
import re
import sys
import time
import urllib.request
from datetime import date, datetime, timedelta
from typing import Any, Iterable

SUBJECT = "VRT"
#: Read for the comparison. Which are used, and why, is decided in the workbook's own inputs, not here.
OTHERS = ("ETN", "NVT", "HUBB", "MOD", "TT", "JCI", "CARR", "POWL", "GEV", "ANET")

TICKERS_URL = "https://www.sec.gov/files/company_tickers.json"
FACTS_URL = "https://data.sec.gov/api/xbrl/companyfacts/CIK{cik:010d}.json"
FILER_URL = "https://data.sec.gov/submissions/CIK{cik:010d}.json"
DEFAULT_UA = "Lyra research audit (contact: research@vivacityai.com.au)"
SPACING_SECONDS = 1.0
FIRST_YEAR_END = "2020-11-30"
FIRST_PART_YEAR = "2024-01-01"
MARKET = "^GSPC"

FLOWS = (
    "Revenues", "RevenueFromContractWithCustomerExcludingAssessedTax", "RevenueFromContractWithCustomerIncludingAssessedTax", "SalesRevenueNet",
    "CostOfRevenue", "CostOfGoodsAndServicesSold", "GrossProfit", "OperatingIncomeLoss", "SellingGeneralAndAdministrativeExpense", "ResearchAndDevelopmentExpense",
    "DepreciationDepletionAndAmortization", "DepreciationAmortizationAndAccretionNet", "DepreciationAndAmortization", "Depreciation", "AmortizationOfIntangibleAssets",
    "AssetImpairmentCharges", "GoodwillImpairmentLoss", "GoodwillAndIntangibleAssetImpairment", "RestructuringCharges", "ShareBasedCompensation",
    "InterestExpense", "InterestExpenseNonoperating", "InterestExpenseDebt", "InterestIncomeExpenseNet", "InterestIncomeExpenseNonoperatingNet", "InterestPaidNet", "InterestPaid",
    "IncomeTaxExpenseBenefit", "IncomeTaxesPaidNet", "IncomeTaxesPaid",
    "IncomeLossFromContinuingOperationsBeforeIncomeTaxesExtraordinaryItemsNoncontrollingInterest",
    "IncomeLossFromContinuingOperationsBeforeIncomeTaxesMinorityInterestAndIncomeLossFromEquityMethodInvestments",
    "NetIncomeLoss", "ProfitLoss", "NetIncomeLossAvailableToCommonStockholdersBasic",
    "NetCashProvidedByUsedInOperatingActivities", "NetCashProvidedByUsedInOperatingActivitiesContinuingOperations",
    "PaymentsToAcquirePropertyPlantAndEquipment", "PaymentsToAcquireProductiveAssets", "PaymentsToDevelopSoftware", "PaymentsForSoftware", "PaymentsToAcquireSoftware",
    "PaymentsToAcquireOtherProductiveAssets", "PaymentsToAcquireBusinessesNetOfCashAcquired",
    "IncreaseDecreaseInOperatingCapital", "IncreaseDecreaseInAccountsReceivable", "IncreaseDecreaseInInventories", "IncreaseDecreaseInAccountsPayable",
    "IncreaseDecreaseInAccountsPayableTrade", "IncreaseDecreaseInContractWithCustomerLiability", "IncreaseDecreaseInAccruedLiabilities", "IncreaseDecreaseInOtherOperatingCapitalNet",
    "PaymentsOfDividendsCommonStock", "PaymentsOfDividends", "PaymentsForRepurchaseOfCommonStock",
)
BALANCES = (
    "CashAndCashEquivalentsAtCarryingValue", "CashCashEquivalentsRestrictedCashAndRestrictedCashEquivalents", "RestrictedCashAndCashEquivalentsAtCarryingValue", "RestrictedCashCurrent",
    "CashCashEquivalentsRestrictedCashAndRestrictedCashEquivalentsIncludingDisposalGroupAndDiscontinuedOperations",
    "DebtSecuritiesHeldToMaturityAmortizedCostAfterAllowanceForCreditLossCurrent", "ShortTermInvestments", "MarketableSecuritiesCurrent", "AvailableForSaleSecuritiesDebtSecuritiesCurrent",
    "LongTermDebtNoncurrent", "LongTermDebtCurrent", "LongTermDebt", "DebtCurrent", "ShortTermBorrowings", "CommercialPaper", "DebtInstrumentCarryingAmount",
    "LongTermDebtAndCapitalLeaseObligations", "LongTermDebtAndCapitalLeaseObligationsCurrent", "LongTermDebtAndCapitalLeaseObligationsIncludingCurrentMaturities",
    "OperatingLeaseLiability", "OperatingLeaseLiabilityCurrent", "OperatingLeaseLiabilityNoncurrent", "FinanceLeaseLiability", "FinanceLeaseLiabilityCurrent", "FinanceLeaseLiabilityNoncurrent",
    "PreferredStockValue", "PreferredStockValueOutstanding", "TemporaryEquityCarryingAmountAttributableToParent", "MinorityInterest", "RedeemableNoncontrollingInterestEquityCarryingAmount",
    "PensionAndOtherPostretirementDefinedBenefitPlansLiabilitiesNoncurrent", "DefinedBenefitPensionPlanLiabilitiesNoncurrent",
    "DefinedBenefitPlanAmountsRecognizedInBalanceSheet", "BusinessCombinationContingentConsiderationLiability",
    "AssetsCurrent", "LiabilitiesCurrent", "Assets", "Liabilities", "StockholdersEquity",
    "AccountsReceivableNetCurrent", "ReceivablesNetCurrent", "InventoryNet", "AccountsPayableCurrent", "ContractWithCustomerLiabilityCurrent",
)
SHARE_FLOWS = ("WeightedAverageNumberOfDilutedSharesOutstanding", "WeightedAverageNumberOfSharesOutstandingBasic")
SHARE_COUNTS = (("us-gaap", "CommonStockSharesOutstanding"), ("dei", "EntityCommonStockSharesOutstanding"))


#: Accounts come from annual and quarterly reports only. A proxy statement repeats net profit in its pay table, sometimes in
#: thousands or millions marked as dollars, and it is filed after the annual report, so it would replace the right figure.
REPORTS = ("10-K", "10-Q", "10-K/A", "10-Q/A", "10-KT")


def get(url: str) -> bytes:
    request = urllib.request.Request(url, headers={"User-Agent": os.environ.get("SEC_USER_AGENT") or DEFAULT_UA})
    with urllib.request.urlopen(request, timeout=30) as response:  # noqa: S310 - fixed https hosts below
        return response.read()


def days(start: str, end: str) -> int:
    return (date.fromisoformat(end) - date.fromisoformat(start)).days


def newest_reports(rows: Iterable[dict[str, Any]], as_of: str) -> list[dict[str, Any]]:
    """One row a period: the newest report of it filed by `as_of`. Amounts first reported later are not known yet."""
    kept: dict[tuple[str, str], dict[str, Any]] = {}
    for row in rows:
        end, filed, value = row.get("end"), row.get("filed"), row.get("val")
        if row.get("form") not in REPORTS or not end or not filed or filed > as_of or isinstance(value, bool) or not isinstance(value, (int, float)):
            continue
        key = (row.get("start") or "", end)
        if key not in kept or (filed, row.get("accn", "")) > (kept[key]["filed"], kept[key].get("accn", "")):
            kept[key] = row
    return [kept[key] for key in sorted(kept)]


def wanted_flow(row: dict[str, Any]) -> bool:
    """A whole year since FIRST_YEAR_END, or a part of one lately: a year to date, or a single quarter."""
    start, end = row.get("start"), row["end"]
    if not start:
        return False
    length = days(start, end)
    return (330 <= length <= 400 and end >= FIRST_YEAR_END) or (75 <= length < 330 and end >= FIRST_PART_YEAR)


def fact_lines(symbol: str, facts: dict[str, Any], as_of: str) -> list[str]:
    lines = []

    def add(taxonomy: str, tag: str, unit: str, keep: Any) -> None:
        for row in newest_reports(facts.get(taxonomy, {}).get(tag, {}).get("units", {}).get(unit, []), as_of):
            if keep(row):
                lines.append("|".join(["FACT", symbol, taxonomy, tag, unit, row.get("start") or "", row["end"], repr(row["val"]), row["filed"], row.get("form") or "", row.get("accn") or ""]))

    for tag in FLOWS:
        add("us-gaap", tag, "USD", wanted_flow)
    for tag in SHARE_FLOWS:
        add("us-gaap", tag, "shares", wanted_flow)
    for tag in BALANCES:
        add("us-gaap", tag, "USD", lambda row: not row.get("start") and row["end"] >= FIRST_YEAR_END)
    for taxonomy, tag in SHARE_COUNTS:
        add(taxonomy, tag, "shares", lambda row: row["end"] >= FIRST_PART_YEAR)
    return lines


#: The items companies name differently: what they owe and hold, and their profit before interest and tax.
OFTEN_RENAMED = re.compile(r"Cash|Debt|Borrow|Notes|Lease|CommercialPaper|Minority|Noncontrolling|OperatingIncome|BeforeIncomeTax|Interest|Impairment")


def tag_lines(symbol: str, facts: dict[str, Any], as_of: str, only: re.Pattern[str] | None = None) -> list[str]:
    """The US-dollar items the company reports, with the newest amount of each: what a list of names chosen here could miss."""
    lines = []
    for tag, node in sorted(facts.get("us-gaap", {}).items()):
        if only and not only.search(tag):
            continue
        reports = newest_reports(node.get("units", {}).get("USD", []), as_of)
        if reports:
            newest = max(reports, key=lambda row: (row["end"], row.get("start") or ""))
            if newest["end"] >= "2025-12-01":
                lines.append("|".join(["TAG", symbol, tag, newest.get("start") or "", newest["end"], repr(newest["val"])]))
    return lines


def beta(company: list[tuple[str, float]], market: list[tuple[str, float]]) -> dict[str, Any] | None:
    """How far the share moved for each 1% the market did, from weekly closes on the same days."""
    held = dict(market)
    both = [(close, held[day]) for day, close in company if day in held]
    moves = [(now[0] / before[0] - 1, now[1] / before[1] - 1) for before, now in zip(both, both[1:])]
    if len(moves) < 50:
        return None
    mean_x = sum(x for _, x in moves) / len(moves)
    mean_y = sum(y for y, _ in moves) / len(moves)
    together = sum((y - mean_y) * (x - mean_x) for y, x in moves)
    spread_x, spread_y = sum((x - mean_x) ** 2 for _, x in moves), sum((y - mean_y) ** 2 for y, _ in moves)
    slope = together / spread_x
    error = math.sqrt(max(0.0, (spread_y - slope * together) / (len(moves) - 2)) / spread_x)
    return {"beta": round(slope, 4), "standardError": round(error, 4), "fit": round(together**2 / (spread_x * spread_y), 4), "weeks": len(moves)}


def weekly(closes: list[tuple[str, float]]) -> list[tuple[str, float]]:
    """The last close of each calendar week."""
    last: dict[tuple[int, int], tuple[str, float]] = {}
    for day, close in closes:
        last[date.fromisoformat(day).isocalendar()[:2]] = (day, close)
    return sorted(last.values())


def price_history(symbol: str, as_of: str) -> tuple[list[tuple[str, float]], list[tuple[str, float]], str | None]:
    """Daily closes up to `as_of`, restated for splits but not for dividends; the splits; and the currency."""
    import yfinance as yf

    listing = yf.Ticker(symbol)
    end = (date.fromisoformat(as_of) + timedelta(days=1)).isoformat()
    start = (date.fromisoformat(as_of) - timedelta(days=2 * 365 + 10)).isoformat()
    frame = listing.history(start=start, end=end, interval="1d", auto_adjust=False, actions=True)
    closes = [(stamp.date().isoformat(), float(close)) for stamp, close in frame["Close"].items() if math.isfinite(close)]
    splits = [(stamp.date().isoformat(), float(ratio)) for stamp, ratio in frame.get("Stock Splits", {}).items() if ratio]
    return closes, splits, (listing.history_metadata or {}).get("currency")


def treasury_ten_year(as_of: str) -> tuple[str, float]:
    """The last 10 year par yield the US Treasury published by that day, in percent."""
    url = (
        "https://home.treasury.gov/resource-center/data-chart-center/interest-rates/daily-treasury-rates.csv/"
        f"{as_of[:4]}/all?type=daily_treasury_yield_curve&field_tdr_date_value={as_of[:4]}&_format=csv"
    )
    found = []
    for row in csv.DictReader(io.StringIO(get(url).decode("utf-8-sig"))):
        day = datetime.strptime(row["Date"], "%m/%d/%Y").date().isoformat()
        if day <= as_of and (row.get("10 Yr") or "").strip():
            found.append((day, float(row["10 Yr"])))
    return max(found)


def main() -> int:
    as_of = date.fromisoformat(os.environ["VALUATION_DATE"]).isoformat()
    read_on = datetime.utcnow().date().isoformat()
    print(f"META|asOf|{as_of}|readOn|{read_on}")
    trouble = []

    numbers = {str(row["ticker"]).upper(): int(row["cik_str"]) for row in json.loads(get(TICKERS_URL)).values()}
    for symbol in (SUBJECT, *OTHERS):
        try:
            cik = numbers[symbol]
            time.sleep(SPACING_SECONDS)
            filer = json.loads(get(FILER_URL.format(cik=cik)))
            time.sleep(SPACING_SECONDS)
            facts = json.loads(get(FACTS_URL.format(cik=cik)))
            print("|".join(["COMPANY", symbol, str(cik), str(facts.get("entityName", "")), str(filer.get("sic", "")), str(filer.get("sicDescription", "")), str(filer.get("fiscalYearEnd", ""))]))
            print("\n".join(fact_lines(symbol, facts["facts"], as_of)))
            print("\n".join(tag_lines(symbol, facts["facts"], as_of, None if symbol == SUBJECT else OFTEN_RENAMED)))
        except Exception as exc:  # noqa: BLE001 - one company that cannot be read is named, and the rest are still read
            trouble.append(f"{symbol} accounts: {type(exc).__name__}")

    try:
        market = weekly(price_history(MARKET, as_of)[0])
    except Exception as exc:  # noqa: BLE001
        market = []
        trouble.append(f"{MARKET} closes: {type(exc).__name__}")
    for symbol in (SUBJECT, *OTHERS):
        try:
            closes, splits, currency = price_history(symbol, as_of)
            day, close = closes[-1]
            print("|".join(["PRICE", symbol, day, repr(round(close, 4)), currency or ""]))
            for when, ratio in splits:
                print("|".join(["SPLIT", symbol, when, repr(ratio)]))
            print("|".join(["BETA", symbol, closes[0][0], day, json.dumps(beta(weekly(closes), market))]))
        except Exception as exc:  # noqa: BLE001
            trouble.append(f"{symbol} closes: {type(exc).__name__}")

    try:
        day, rate = treasury_ten_year(as_of)
        print(f"RATE|US Treasury 10 year|{day}|{rate}")
    except Exception as exc:  # noqa: BLE001
        trouble.append(f"Treasury yield: {type(exc).__name__}")

    for line in trouble:
        print(f"MISSING|{line}")
    print(f"DONE|{len(trouble)} not read")
    return 1 if any(line.startswith(SUBJECT) for line in trouble) else 0


if __name__ == "__main__":
    sys.exit(main())
