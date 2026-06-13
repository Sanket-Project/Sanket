from __future__ import annotations

import json
import os
import uuid
from collections.abc import Generator
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import structlog

log = structlog.get_logger(__name__)

# Phase 7: Postgres is the primary datastore. This module is kept for
# legacy callers (e.g. ad-hoc Firestore data dumps from earlier dev iterations).
# Imports of firebase_admin are deferred to FirebaseDB._initialize() so module
# import never crashes when the dependency is missing or credentials are absent.

# Mock database file path
MOCK_DB_PATH = Path(__file__).resolve().parents[2] / "firestore_mock.json"


class MockDocumentSnapshot:
    def __init__(self, doc_id: str, data: dict[str, Any] | None) -> None:
        self.id = doc_id
        self._data = data
        self.exists = data is not None

    def to_dict(self) -> dict[str, Any] | None:
        return self._data.copy() if self._data else None


class MockDocumentReference:
    def __init__(self, collection_name: str, doc_id: str, client: MockFirestoreClient) -> None:
        self.collection_name = collection_name
        self.id = doc_id
        self.client = client

    def get(self) -> MockDocumentSnapshot:
        data = self.client._get_data(self.collection_name, self.id)
        return MockDocumentSnapshot(self.id, data)

    def set(self, data: dict[str, Any], merge: bool = False) -> None:
        self.client._set_data(self.collection_name, self.id, data, merge)

    def update(self, data: dict[str, Any]) -> None:
        self.client._update_data(self.collection_name, self.id, data)

    def delete(self) -> None:
        self.client._delete_data(self.collection_name, self.id)


class MockQuery:
    def __init__(self, collection_name: str, client: MockFirestoreClient) -> None:
        self.collection_name = collection_name
        self.client = client
        self.filters: list[tuple[str, str, Any]] = []
        self._limit: int | None = None
        self._offset: int = 0
        self._order_by: tuple[str, str] | None = None

    def where(self, field: str, op: str, value: Any) -> MockQuery:
        self.filters.append((field, op, value))
        return self

    def limit(self, num: int) -> MockQuery:
        self._limit = num
        return self

    def offset(self, num: int) -> MockQuery:
        self._offset = num
        return self

    def order_by(self, field: str, direction: str = "ASCENDING") -> MockQuery:
        self._order_by = (field, direction)
        return self

    def stream(self) -> Generator[MockDocumentSnapshot, None, None]:
        docs = self.client._get_collection(self.collection_name)
        results = []

        for doc_id, data in docs.items():
            match = True
            for field, op, val in self.filters:
                item_val = data.get(field)
                if op == "==" and item_val != val:
                    match = False
                elif op == "!=" and item_val == val:
                    match = False
                elif op == ">" and not (item_val is not None and item_val > val):
                    match = False
                elif op == "<" and not (item_val is not None and item_val < val):
                    match = False
                elif op == "array_contains" and not (
                    isinstance(item_val, list) and val in item_val
                ):
                    match = False
                elif op == "in" and not (isinstance(val, list) and item_val in val):
                    match = False

            if match:
                results.append(MockDocumentSnapshot(doc_id, data))

        # Order by
        if self._order_by:
            field, direction = self._order_by
            desc = direction.upper() in ("DESC", "DESCENDING")
            results.sort(key=lambda snap: (snap.to_dict() or {}).get(field) or "", reverse=desc)

        # Offset & Limit
        results = results[self._offset :]
        if self._limit is not None:
            results = results[: self._limit]

        yield from results

    def get(self) -> list[MockDocumentSnapshot]:
        return list(self.stream())


class MockCollectionReference:
    def __init__(self, name: str, client: MockFirestoreClient) -> None:
        self.name = name
        self.client = client

    def document(self, doc_id: str | None = None) -> MockDocumentReference:
        if not doc_id:
            doc_id = str(uuid.uuid4())
        return MockDocumentReference(self.name, doc_id, self.client)

    def add(
        self, data: dict[str, Any], document_id: str | None = None
    ) -> tuple[Any, MockDocumentReference]:
        ref = self.document(document_id)
        ref.set(data)
        return datetime.now(tz=UTC), ref

    def where(self, field: str, op: str, value: Any) -> MockQuery:
        return MockQuery(self.name, self.client).where(field, op, value)

    def limit(self, num: int) -> MockQuery:
        return MockQuery(self.name, self.client).limit(num)

    def offset(self, num: int) -> MockQuery:
        return MockQuery(self.name, self.client).offset(num)

    def order_by(self, field: str, direction: str = "ASCENDING") -> MockQuery:
        return MockQuery(self.name, self.client).order_by(field, direction)

    def stream(self) -> Generator[MockDocumentSnapshot, None, None]:
        return MockQuery(self.name, self.client).stream()

    def get(self) -> list[MockDocumentSnapshot]:
        return list(self.stream())


class MockFirestoreClient:
    def __init__(self) -> None:
        self._db_file = MOCK_DB_PATH
        self._data: dict[str, dict[str, dict[str, Any]]] = {}
        self._load()

    def _load(self) -> None:
        if self._db_file.exists():
            try:
                with open(self._db_file, encoding="utf-8") as f:
                    self._data = json.load(f)
            except Exception as e:
                log.error("mock_firestore.load.failed", error=str(e))
                self._data = {}
        else:
            self._data = {}

    def _save(self) -> None:
        try:
            with open(self._db_file, "w", encoding="utf-8") as f:
                json.dump(self._data, f, indent=2, default=str)
        except Exception as e:
            log.error("mock_firestore.save.failed", error=str(e))

    def _get_collection(self, name: str) -> dict[str, dict[str, Any]]:
        return self._data.setdefault(name, {})

    def _get_data(self, collection: str, doc_id: str) -> dict[str, Any] | None:
        return self._get_collection(collection).get(doc_id)

    def _set_data(
        self, collection: str, doc_id: str, data: dict[str, Any], merge: bool = False
    ) -> None:
        col = self._get_collection(collection)
        if merge and doc_id in col:
            col[doc_id].update(data)
        else:
            col[doc_id] = data
        self._save()

    def _update_data(self, collection: str, doc_id: str, data: dict[str, Any]) -> None:
        col = self._get_collection(collection)
        if doc_id in col:
            col[doc_id].update(data)
            self._save()
        else:
            raise KeyError(f"Document {doc_id} not found in {collection}")

    def _delete_data(self, collection: str, doc_id: str) -> None:
        col = self._get_collection(collection)
        if doc_id in col:
            del col[doc_id]
            self._save()

    def collection(self, name: str) -> MockCollectionReference:
        return MockCollectionReference(name, self)


class FirebaseDB:
    def __init__(self) -> None:
        self.client: Any = None
        self.is_mock = False
        self._initialize()

    def _initialize(self) -> None:
        # Deferred import — firebase_admin is no longer a runtime dependency
        # of the request path. Only callers who actually use firebase_db pay
        # the import cost.
        try:
            import firebase_admin
            from firebase_admin import credentials, firestore
        except ImportError:
            log.info("firebase.unavailable", reason="firebase_admin not installed")
            self.client = MockFirestoreClient()
            self.is_mock = True
            return

        cred_path = os.environ.get("FIREBASE_CREDENTIALS_PATH")
        project_id = os.environ.get("FIREBASE_PROJECT_ID")

        if not firebase_admin._apps:
            try:
                if cred_path and os.path.exists(cred_path):
                    cred = credentials.Certificate(cred_path)
                    firebase_admin.initialize_app(cred)
                    log.info("firebase.init.success", method="service_account", project=project_id)
                elif project_id:
                    os.environ["GOOGLE_CLOUD_PROJECT"] = project_id
                    firebase_admin.initialize_app(options={"projectId": project_id})
                    log.info(
                        "firebase.init.success", method="application_default", project=project_id
                    )
                else:
                    # Try default initialization
                    firebase_admin.initialize_app()
                    log.info("firebase.init.success", method="default")

                self.client = firestore.client()
                self.is_mock = False
            except Exception as e:
                log.warning(
                    "firebase.init.fallback",
                    error=str(e),
                    reason="No valid credentials, falling back to mock Firestore",
                )
                self.client = MockFirestoreClient()
                self.is_mock = True
        else:
            try:
                from firebase_admin import firestore as _fs

                self.client = _fs.client()
                self.is_mock = False
            except Exception:
                self.client = MockFirestoreClient()
                self.is_mock = True

    def collection(self, name: str) -> Any:
        return self.client.collection(name)

    def healthcheck(self) -> bool:
        try:
            if self.is_mock:
                return True
            # Light read check
            self.client.collection("healthcheck").limit(1).get()
            return True
        except Exception as e:
            log.error("firebase.healthcheck.failed", error=str(e))
            return False


# Global database singleton — lazily constructed on first attribute access so
# importing the module is free. Real callers use Postgres via app.core.database.
class _LazyFirebaseDB:
    _inst: FirebaseDB | None = None

    def __getattr__(self, name: str) -> Any:
        if _LazyFirebaseDB._inst is None:
            _LazyFirebaseDB._inst = FirebaseDB()
        return getattr(_LazyFirebaseDB._inst, name)


firebase_db = _LazyFirebaseDB()
