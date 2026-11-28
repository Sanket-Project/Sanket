"""The AI mapping contracts must accept every field the importers offer.

Both AI tasks validate their input against a fixed field list. When an importer
gains a field the list lacks, building the task input raises, and the upload
analysis (or Smart Import plan) fails for every file of that kind.
"""
from __future__ import annotations

import pytest

from app.services.integrations import import_layout, import_plan
from app.services.llm.contracts import TaskInput
from app.services.llm.import_plan_task import PlanInput

COLUMNS = [{"id": "c1", "label": "SKU", "kind": "text"}]


@pytest.mark.parametrize("kind", ["sales", "inventory", "products"])
def test_upload_mapping_task_accepts_every_field_the_layout_offers(kind):
    TaskInput.model_validate({"columns": COLUMNS, "allowed_fields": list(import_layout.fields_for(kind))})


def test_smart_import_plan_task_accepts_every_planner_field():
    PlanInput.model_validate({"columns": COLUMNS, "allowed_fields": list(import_plan.PLAN_FIELDS), "row_count": 1})
