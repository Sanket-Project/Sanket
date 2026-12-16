"""Resource bounds enforced before workbook materialization or CSV mapping."""

from __future__ import annotations

import io
import re
import zipfile
from collections.abc import Iterable, Iterator
from xml.etree.ElementTree import ParseError

from defusedxml.common import DefusedXmlException
from defusedxml.ElementTree import iterparse

MAX_BYTES = 20 * 1024 * 1024
MAX_EXPANDED_BYTES = 100 * 1024 * 1024
MAX_COLUMNS = 200
MAX_ROWS = 200_001  # includes a header
MAX_CELLS = 3_000_000


def validate_size(content: bytes) -> None:
    if not content:
        raise ValueError("File is empty")
    if len(content) > MAX_BYTES:
        raise ValueError("File exceeds the 20 MiB limit")


def bounded_rows(rows: Iterable) -> Iterator:
    cells = 0
    for number, row in enumerate(rows, 1):
        if number > MAX_ROWS:
            raise ValueError("Table exceeds 200,000 data rows")
        if len(row) > MAX_COLUMNS:
            raise ValueError("Table exceeds 200 columns")
        cells += len(row)
        if cells > MAX_CELLS:
            raise ValueError("Table exceeds 3,000,000 examined cells")
        yield row


def validate_workbook(content: bytes) -> None:
    """Reject compressed bombs and sparse-dimension bombs before openpyxl."""
    validate_size(content)
    from openpyxl.utils.cell import range_boundaries

    try:
        with zipfile.ZipFile(io.BytesIO(content)) as archive:
            infos = archive.infolist()
            if len(infos) > 1_000:
                raise ValueError("Workbook exceeds 1,000 archive entries")
            if sum(info.file_size for info in infos) > MAX_EXPANDED_BYTES:
                raise ValueError("Expanded workbook exceeds 100 MiB")
            if any(
                info.file_size > 100_000 and info.file_size > 100 * max(info.compress_size, 1)
                for info in infos
            ):
                raise ValueError("Workbook expansion ratio exceeds 100:1")
            if any(info.flag_bits & 1 for info in infos):
                raise ValueError("Encrypted workbooks are not supported")
            if "[Content_Types].xml" not in archive.namelist():
                raise ValueError("Invalid Excel workbook")
            sheets = [
                info.filename
                for info in infos
                if re.fullmatch(r"xl/worksheets/(?!_rels/).+\.xml", info.filename)
            ]
            if not sheets:
                raise ValueError("Invalid Excel workbook")
            if len(sheets) > 20:
                raise ValueError("Workbook exceeds 20 sheets")
            cells = 0
            examined_grid_cells = 0
            # Worksheet relationships can point at custom part names. Inspect
            # every XML part, including relationships outside the usual sheet
            # directory, rather than trusting a sheetN.xml naming convention.
            for name in (info.filename for info in infos if info.filename.lower().endswith(".xml")):
                rows = 0
                max_row = max_column = 1
                has_grid = False
                with archive.open(name) as source:
                    for _, element in iterparse(source, events=("end",)):
                        tag = element.tag.rsplit("}", 1)[-1]
                        if tag == "dimension" and element.get("ref"):
                            has_grid = True
                            _, _, columns, height = range_boundaries(element.get("ref"))
                            if columns is None or height is None or columns > MAX_COLUMNS:
                                raise ValueError("Table exceeds 200 columns")
                            if height > MAX_ROWS or height * columns > MAX_CELLS:
                                raise ValueError("Workbook exceeds bounded rows or cells")
                            max_row, max_column = max(max_row, height), max(max_column, columns)
                        elif tag == "row":
                            has_grid = True
                            rows += 1
                            max_row = max(max_row, int(element.get("r", rows)))
                            if rows > MAX_ROWS or max_row > MAX_ROWS:
                                raise ValueError("Table exceeds 200,000 data rows")
                        elif tag == "c":
                            has_grid = True
                            cells += 1
                            if element.get("r"):
                                _, _, column, row = range_boundaries(element.get("r"))
                                if column is None or row is None or column < 1 or row < 1:
                                    raise ValueError("Invalid workbook cell coordinates")
                                max_column, max_row = max(max_column, column), max(max_row, row)
                                if max_column > MAX_COLUMNS:
                                    raise ValueError("Table exceeds 200 columns")
                                if max_row > MAX_ROWS:
                                    raise ValueError("Table exceeds 200,000 data rows")
                            if cells > MAX_CELLS:
                                raise ValueError("Workbook exceeds 3,000,000 examined cells")
                        if max_row * max_column > MAX_CELLS:
                            raise ValueError("Workbook exceeds bounded rows or cells")
                        element.clear()
                if has_grid:
                    examined_grid_cells += max_row * max_column
                    if examined_grid_cells > MAX_CELLS:
                        raise ValueError("Workbook exceeds 3,000,000 examined cells across sheets")
    except (
        zipfile.BadZipFile,
        KeyError,
        OSError,
        ParseError,
        RuntimeError,
        DefusedXmlException,
    ) as exc:
        raise ValueError("Invalid Excel workbook") from exc
