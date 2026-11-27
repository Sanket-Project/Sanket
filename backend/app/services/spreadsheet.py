"""Keep untrusted spreadsheet text literal without changing numeric values."""

from typing import Any


def _spreadsheet_cell(value: Any) -> Any:
    """Spreadsheet parsers can skip leading whitespace/control characters."""
    if isinstance(value, str):
        significant = value.lstrip("".join(chr(i) for i in range(33)))
        if significant.startswith(("=", "+", "-", "@")):
            return "'" + value
    return value
