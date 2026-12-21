from types import SimpleNamespace

from app.services.locations import display_name, location_noun


def loc(kind, active=True):
    return SimpleNamespace(kind=kind, is_active=active)


def test_display_name_tidies_a_raw_code():
    assert display_name("delhi-saket", "delhi-saket") == "Delhi Saket"
    assert display_name("main_store", None) == "Main Store"


def test_display_name_keeps_a_real_name():
    assert display_name("hyd central", "HYD Central") == "HYD Central"


def test_noun_is_warehouse_unless_stores_are_confirmed():
    assert location_noun([loc("unconfirmed"), loc("unconfirmed")]) == "warehouse"
    assert location_noun([loc("warehouse"), loc("unconfirmed")]) == "warehouse"
    assert location_noun([loc("store"), loc("store")]) == "store"
    assert location_noun([loc("store"), loc("warehouse")]) == "location"
    assert location_noun([loc("store"), loc("warehouse", active=False)]) == "store"
