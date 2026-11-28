"""The style rule every import door and the Organize screen share."""
from __future__ import annotations

import pytest

from app.services.catalog_styles import (
    StyleIdentity,
    most_common,
    strip_variant,
    style_identity,
    style_preview,
)


@pytest.mark.parametrize(
    ("name", "tokens", "expected"),
    [
        ("Kora Draped Linen Blazer - Olive - M", ("Olive", "M"), "Kora Draped Linen Blazer"),
        ("Kora Tee Black (L)", ("Black", "L"), "Kora Tee"),
        ("Black Tee", ("Black", "M"), "Black Tee"),
        ("Free Flow Kaftan FREE", ("Ivory", "FREE"), "Free Flow Kaftan"),
        ("Kora Tee (Olive, M)", ("olive", "m"), "Kora Tee"),
        ("Kora Tee / Olive / M", ("Olive", "M"), "Kora Tee"),
        ("Kora Tee | XL", ("XL",), "Kora Tee"),
        ("Kora Tee - XM", ("M",), "Kora Tee - XM"),
        ("Kora Tee (Organic)", ("Black", "M"), "Kora Tee (Organic)"),
        ("Olive", ("Olive",), "Olive"),
        ("  Kora   Tee   Olive ", ("Olive", None, ""), "Kora Tee"),
        ("Kora Tee", (), "Kora Tee"),
    ],
)
def test_strip_variant_removes_only_this_rows_trailing_variant(name, tokens, expected):
    assert strip_variant(name, tokens) == expected


def test_style_column_wins_and_names_the_style_from_the_stripped_name():
    ident = style_identity(style=" AK-BLZ-01 ", name="Kora Linen Blazer - Olive - M",
                           variant_values=("Olive", "M"))
    assert ident == StyleIdentity(key="ak-blz-01", name="Kora Linen Blazer", style_code="AK-BLZ-01")


def test_style_column_without_a_name_uses_the_style_value():
    assert style_identity(style="AK-BLZ-01", name=None) == StyleIdentity(
        key="ak-blz-01", name="AK-BLZ-01", style_code="AK-BLZ-01")


def test_name_only_rows_group_by_the_stripped_name_case_insensitively():
    a = style_identity(style=None, name="Kora Tee Black M", variant_values=("Black", "M"))
    b = style_identity(style=None, name="KORA TEE white l", variant_values=("White", "L"))
    assert a is not None and b is not None
    assert a.key == b.key == "kora tee"
    assert a.name == "Kora Tee"
    assert a.style_code is None


def test_a_row_with_neither_style_nor_name_has_no_style():
    assert style_identity(style=None, name=None) is None
    assert style_identity(style="  ", name="") is None


def test_most_common_ignores_blanks_and_first_seen_wins_a_tie():
    assert most_common(["Tops", None, "", "Dresses", "Tops"]) == ("Tops", 2)
    assert most_common(["Dresses", "Tops"]) == ("Dresses", 2)
    assert most_common([None, ""]) == (None, 0)


def test_style_preview_counts_styles_variants_and_ungrouped_rows():
    rows = [
        {"style": None, "_style_name": "Kora Tee Black M", "color": "Black", "size": "M"},
        {"style": None, "_style_name": "Kora Tee Black L", "color": "Black", "size": "L"},
        {"style": "AK-BLZ", "_style_name": "Kora Blazer Olive M", "color": "Olive", "size": "M"},
        {"style": None, "_style_name": None, "color": None, "size": None},
    ]
    preview = style_preview(rows)
    assert preview == {
        "styles": 2,
        "variants": 4,
        "ungrouped": 1,
        "sample": [{"name": "Kora Tee", "variants": 2}, {"name": "Kora Blazer", "variants": 1}],
    }
