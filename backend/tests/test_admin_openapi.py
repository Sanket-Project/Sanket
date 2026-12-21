"""Console schemas keep readable OpenAPI names: no clash with another module's model."""

from app.main import create_app


def test_no_openapi_schema_name_is_module_qualified():
    names = create_app().openapi()["components"]["schemas"]
    assert [n for n in names if "__" in n] == []
