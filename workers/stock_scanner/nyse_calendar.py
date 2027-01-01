"""The days New York does not trade, or closes early, and how many sessions have ended since a day. It reads nothing
else of ours, so any job can use it."""

from __future__ import annotations

from datetime import date, datetime, time, timedelta
from zoneinfo import ZoneInfo

NEW_YORK = ZoneInfo("America/New_York")
SESSION_CLOSE = time(16, 0)
SETTLES = timedelta(hours=2)  # the session's last bar is stored about 50 minutes after the close

# NYSE full closures and 1:00pm early closes, as nyse.com lists them (read 2026-10-13). Extend
# the table each year; a date past its end is treated as an ordinary weekday.
NYSE_HOLIDAYS: dict[date, str] = {
    date(2026, 1, 1): "New Year's Day", date(2026, 1, 19): "Martin Luther King Jr. Day", date(2026, 2, 16): "Washington's Birthday",
    date(2026, 4, 3): "Good Friday", date(2026, 5, 25): "Memorial Day", date(2026, 6, 19): "Juneteenth", date(2026, 7, 3): "Independence Day",
    date(2026, 9, 7): "Labor Day", date(2026, 11, 26): "Thanksgiving", date(2026, 12, 25): "Christmas Day",
    date(2027, 1, 1): "New Year's Day", date(2027, 1, 18): "Martin Luther King Jr. Day", date(2027, 2, 15): "Washington's Birthday",
    date(2027, 3, 26): "Good Friday", date(2027, 5, 31): "Memorial Day", date(2027, 6, 18): "Juneteenth", date(2027, 7, 5): "Independence Day",
    date(2027, 9, 6): "Labor Day", date(2027, 11, 25): "Thanksgiving", date(2027, 12, 24): "Christmas Day",
    date(2028, 1, 17): "Martin Luther King Jr. Day", date(2028, 2, 21): "Washington's Birthday", date(2028, 4, 14): "Good Friday",
    date(2028, 5, 29): "Memorial Day", date(2028, 6, 19): "Juneteenth", date(2028, 7, 4): "Independence Day", date(2028, 9, 4): "Labor Day",
    date(2028, 11, 23): "Thanksgiving", date(2028, 12, 25): "Christmas Day",
}
NYSE_EARLY_CLOSES: set[date] = {date(2026, 11, 27), date(2026, 12, 24), date(2027, 11, 26), date(2028, 7, 3), date(2028, 11, 24)}


def sessions_since(last: date, now: datetime) -> int:
    """US sessions that have ended, with time for their bars to be stored, after the day of `last`."""
    newest = now.astimezone(NEW_YORK) - SETTLES
    end = newest.date() if newest.time() >= SESSION_CLOSE else newest.date() - timedelta(days=1)
    days = (last + timedelta(days=n) for n in range(1, (end - last).days + 1))
    return sum(day.weekday() < 5 and day not in NYSE_HOLIDAYS for day in days)
