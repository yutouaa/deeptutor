"""One private SQLite authority for immutable entitlements and physical attempts.

Point integers are JSON integers, rather than SQLite INTEGER or floating point,
so very large exact balances survive both storage and HTTP projections.
"""

from __future__ import annotations

from contextlib import contextmanager
from copy import deepcopy
from datetime import datetime, timezone
from decimal import Decimal
import hashlib
import json
from pathlib import Path
import sqlite3
import threading
import time
from uuid import uuid4

from deeptutor.utils.secret_files import ensure_private_directory, ensure_private_file

from . import pricing
from .access import BillingIdentity, PlanAccessError
from .contracts import PublicModelRate, PublicPlan, TemplateSave, validate_cash_price
from .points import POINT_SCALE, charge_units, parse_points, public_units

WEEK_SECONDS = 7 * 24 * 60 * 60
# 一次调用在「已预占」或「已发出」状态停留超过这么久，就认为发起它的进程已经没了。
STALE_ATTEMPT_SECONDS = 30 * 60


def iso(value: float) -> str:
    return datetime.fromtimestamp(value, timezone.utc).isoformat()


def digest(value) -> str:
    return hashlib.sha256(
        json.dumps(
            value, sort_keys=True, separators=(",", ":"), ensure_ascii=False, allow_nan=False
        ).encode()
    ).hexdigest()


def _pool(units: int) -> dict:
    return {
        "issued_units": units,
        "consumed_units": 0,
        "reserved_units": 0,
        "expired_units": 0,
        "pending_units": 0,
    }


def _available(pool: dict) -> int:
    if not isinstance(pool, dict) or any(
        type(pool.get(key)) is not int or pool[key] < 0
        for key in (
            "issued_units",
            "consumed_units",
            "reserved_units",
            "expired_units",
            "pending_units",
        )
    ):
        raise PlanAccessError("ledger_inconsistent", "The point ledger requires reconciliation")
    result = (
        pool["issued_units"]
        - pool["consumed_units"]
        - pool["reserved_units"]
        - pool["expired_units"]
    )
    if result < 0 or not 0 <= pool["pending_units"] <= pool["reserved_units"]:
        raise PlanAccessError("ledger_inconsistent", "The point ledger requires reconciliation")
    return result


def _week_remaining(week: dict) -> int:
    if any(
        type(week.get(key)) is not int or week[key] < 0
        for key in ("limit_units", "consumed_units", "reserved_units", "pending_units")
    ):
        raise PlanAccessError("ledger_inconsistent", "The week ledger requires reconciliation")
    remaining = week["limit_units"] - week["consumed_units"] - week["reserved_units"]
    if remaining < 0 or week["pending_units"] > week["reserved_units"]:
        raise PlanAccessError("ledger_inconsistent", "The week ledger requires reconciliation")
    return remaining


class PlanStore:
    def __init__(self, path: Path, *, clock=time.time):
        self.path = Path(path).resolve()
        self.clock = clock
        ensure_private_directory(self.path.parent)
        with self._transaction() as db:
            db.executescript("""
                CREATE TABLE IF NOT EXISTS templates (
                    id TEXT NOT NULL, version INTEGER NOT NULL, body TEXT NOT NULL,
                    PRIMARY KEY(id, version));
                CREATE TABLE IF NOT EXISTS periods (
                    id TEXT PRIMARY KEY, account_id TEXT NOT NULL, body TEXT NOT NULL);
                CREATE INDEX IF NOT EXISTS period_accounts ON periods(account_id);
                CREATE TABLE IF NOT EXISTS operations (
                    id TEXT PRIMARY KEY, actor TEXT NOT NULL, digest TEXT NOT NULL,
                    body TEXT NOT NULL, result TEXT NOT NULL);
                CREATE TABLE IF NOT EXISTS executions (
                    operation_id TEXT PRIMARY KEY, account_id TEXT NOT NULL,
                    digest TEXT NOT NULL, body TEXT NOT NULL, turn_id TEXT);
                CREATE TABLE IF NOT EXISTS attempts (
                    id TEXT PRIMARY KEY, account_id TEXT NOT NULL,
                    operation_id TEXT NOT NULL, body TEXT NOT NULL);
                CREATE INDEX IF NOT EXISTS attempt_operations ON attempts(operation_id);
                CREATE TABLE IF NOT EXISTS attempt_receipts (
                    attempt_id TEXT PRIMARY KEY, proof TEXT NOT NULL, body TEXT NOT NULL,
                    conflicted INTEGER NOT NULL DEFAULT 0);
                CREATE TRIGGER IF NOT EXISTS immutable_attempt_receipt
                    BEFORE UPDATE OF attempt_id, proof, body ON attempt_receipts
                    BEGIN SELECT RAISE(ABORT, 'immutable server receipt'); END;
                CREATE TABLE IF NOT EXISTS reconciliation_audit (
                    id TEXT PRIMARY KEY, operation_id TEXT NOT NULL, actor TEXT NOT NULL,
                    body TEXT NOT NULL);
                CREATE TABLE IF NOT EXISTS disabled_meters (
                    meter_id TEXT PRIMARY KEY, reason TEXT NOT NULL);
                CREATE TABLE IF NOT EXISTS price_versions (
                    id TEXT PRIMARY KEY, revision INTEGER NOT NULL UNIQUE, body TEXT NOT NULL);
                CREATE TABLE IF NOT EXISTS conversion_versions (
                    id TEXT PRIMARY KEY, revision INTEGER NOT NULL UNIQUE, body TEXT NOT NULL);
                CREATE TRIGGER IF NOT EXISTS immutable_price_version_update
                    BEFORE UPDATE ON price_versions BEGIN SELECT RAISE(ABORT, 'immutable price version'); END;
                CREATE TRIGGER IF NOT EXISTS immutable_price_version_delete
                    BEFORE DELETE ON price_versions BEGIN SELECT RAISE(ABORT, 'immutable price version'); END;
                CREATE TRIGGER IF NOT EXISTS immutable_conversion_version_update
                    BEFORE UPDATE ON conversion_versions BEGIN SELECT RAISE(ABORT, 'immutable conversion version'); END;
                CREATE TRIGGER IF NOT EXISTS immutable_conversion_version_delete
                    BEFORE DELETE ON conversion_versions BEGIN SELECT RAISE(ABORT, 'immutable conversion version'); END;
            """)
            self._migrate(db)
        ensure_private_file(self.path)

    @staticmethod
    def _migrate(db) -> None:
        """旧库的 executions 没有 turn_id 列：补列、回填，并建索引，避免按回合查找时全表扫描。"""
        columns = {row["name"] for row in db.execute("PRAGMA table_info(executions)")}
        if "turn_id" not in columns:
            db.execute("ALTER TABLE executions ADD COLUMN turn_id TEXT")
            for row in db.execute("SELECT operation_id, body FROM executions").fetchall():
                try:
                    turn_id = json.loads(row["body"]).get("turn_id")
                except (TypeError, ValueError):
                    continue
                if isinstance(turn_id, str) and turn_id:
                    db.execute(
                        "UPDATE executions SET turn_id=? WHERE operation_id=?",
                        (turn_id, row["operation_id"]),
                    )
        db.execute("CREATE INDEX IF NOT EXISTS execution_turns ON executions(turn_id)")

    @contextmanager
    def _transaction(self, *, write: bool = True):
        """``write=False`` 用延迟事务读取一致快照，不抢写锁，不会和写事务互相排队。"""
        try:
            db = sqlite3.connect(self.path, timeout=30, isolation_level=None)
        except sqlite3.Error as exc:
            raise PlanAccessError(
                "ledger_unavailable",
                "The authoritative ledger is unavailable; recover the original operation",
            ) from exc
        db.row_factory = sqlite3.Row
        try:
            db.execute("PRAGMA foreign_keys=ON")
            db.execute("BEGIN IMMEDIATE" if write else "BEGIN")
            yield db
            db.commit()
        except sqlite3.Error as exc:
            db.rollback()
            raise PlanAccessError(
                "ledger_unavailable",
                "The authoritative ledger is unavailable; recover the original operation",
            ) from exc
        except Exception:
            db.rollback()
            raise
        finally:
            db.close()

    @staticmethod
    def _body(row):
        try:
            return json.loads(row["body"]) if row is not None else None
        except (TypeError, ValueError) as exc:
            raise PlanAccessError(
                "ledger_inconsistent", "The saved ledger record requires reconciliation"
            ) from exc

    @staticmethod
    def _write(db, table: str, key: str, body: dict):
        # Table is an internal constant, never request data.
        db.execute(f"UPDATE {table} SET body=? WHERE id=?", (json.dumps(body), key))

    def _period(self, db, account_id: str) -> dict | None:
        periods = [
            self._body(r)
            for r in db.execute("SELECT body FROM periods WHERE account_id=?", (account_id,))
        ]
        active = [p for p in periods if p["started"] <= self.clock() < p["expires"]]
        if len(active) > 1:
            raise PlanAccessError("ledger_inconsistent", "Overlapping plan periods")
        return active[0] if active else max(periods, key=lambda p: p["started"], default=None)

    def _active(self, db, account_id: str) -> dict:
        period = self._period(db, account_id)
        if period is None:
            raise PlanAccessError("plan_missing", "No active plan has been opened")
        if not period["started"] <= self.clock() < period["expires"]:
            raise PlanAccessError("plan_expired", "The plan has expired")
        return period

    def _week(self, period: dict) -> dict:
        now = self.clock()
        if now < period["started"] or now >= period["expires"]:
            raise PlanAccessError("plan_expired", "There is no current plan week")
        index = int((now - period["started"]) // WEEK_SECONDS)
        key = str(index)
        if key not in period["weeks"]:
            start = period["started"] + index * WEEK_SECONDS
            period["weeks"][key] = {
                "index": index,
                "start": start,
                "end": min(start + WEEK_SECONDS, period["expires"]),
                "limit_units": period["plan"]["weekly_units"],
                "consumed_units": 0,
                "reserved_units": 0,
                "pending_units": 0,
            }
        return period["weeks"][key]

    def _snapshot(self, period: dict | None, account_id: str) -> dict:
        now = self.clock()
        period = deepcopy(period)
        active = period is not None and period["started"] <= now < period["expires"]
        base = period["base"] if period else _pool(0)
        addons = period["addons"] if period else []
        if period and not active:
            for pool in [base, *addons]:
                pool["expired_units"] = (
                    pool["issued_units"] - pool["consumed_units"] - pool["reserved_units"]
                )
        base["available_units"] = _available(base)
        for addon in addons:
            addon["available_units"] = _available(addon)
            for key in ("source_note", "actor", "operation_id"):
                addon.pop(key, None)
        week = self._week(period) if active else None
        if week:
            remaining = _week_remaining(week)
            week = {
                **week,
                "remaining_units": remaining,
                "started_at": iso(week["start"]),
                "expires_at": iso(week["end"]),
            }
            del week["start"], week["end"]
        normal = min(base["available_units"], week["remaining_units"]) if week else 0
        add_available = sum(a["available_units"] for a in addons) if active else 0
        next_boundary = period["started"] + (week["index"] + 1) * WEEK_SECONDS if week else None
        return public_units(
            {
                "account_id": account_id,
                "updated_at": iso(now),
                "status": "active" if active else "expired" if period else "none",
                "period_id": period["id"] if period else None,
                "entitlement_revision": period["revision"] if period else None,
                "plan": self._public_plan(period["plan"]) if period else None,
                "started_at": iso(period["started"]) if period else None,
                "expires_at": iso(period["expires"]) if period else None,
                "next_reset_at": iso(next_boundary)
                if next_boundary is not None and next_boundary < period["expires"]
                else None,
                "base": base,
                "week": week,
                "addons": addons,
                "totals": {
                    "addon_available_units": add_available,
                    "normal_available_units": normal,
                    "admission_available_units": normal + add_available,
                    "held_units": base["reserved_units"] + sum(a["reserved_units"] for a in addons),
                    "pending_units": base["pending_units"]
                    + sum(a["pending_units"] for a in addons),
                },
            }
        )

    def snapshot(self, account_id: str) -> dict:
        with self._transaction(write=False) as db:
            return self._snapshot(self._period(db, account_id), account_id)

    @staticmethod
    def _public_plan(plan: dict) -> dict:
        models = [
            PublicModelRate(
                profile_id=m["profile_id"],
                model_id=m["model_id"],
                label=m.get("label") or m["model_id"],
                rates_units={k: str(v) for k, v in m["rates"].items()},
            ).model_dump()
            for m in plan["models"]
        ]
        return PublicPlan(
            **{k: plan[k] for k in ("template_id", "version", "name", "level", "duration_days")},
            total_units=str(plan["total_units"]),
            weekly_units=str(plan["weekly_units"]),
            models=models,
        ).model_dump()

    @staticmethod
    def _public_execution_result(value):
        if not isinstance(value, dict):
            return None
        scalar = {
            "session_id",
            "turn_id",
            "status",
            "assistant_message_id",
            "edited_text",
            "unfinished",
            "content",
            "response",
            "language",
            "generated_at",
            "fingerprint",
        }
        result = {
            k: v
            for k, v in value.items()
            if k in scalar and (v is None or type(v) in (str, bool, int, float))
        }
        if isinstance(value.get("suggestions"), list):
            result["suggestions"] = [
                {k: item[k] for k in ("label", "prompt") if isinstance(item.get(k), str)}
                for item in value["suggestions"]
                if isinstance(item, dict)
            ]
        if isinstance(value.get("partial_text"), str):
            result["partial_text"] = value["partial_text"]
        if isinstance(value.get("events"), list):
            result["events"] = [
                {
                    key: item[key]
                    for key in (
                        "type",
                        "content",
                        "event",
                        "metadata",
                        "source",
                        "stage",
                        "activity_id",
                        "operation_id",
                    )
                    if key in item
                }
                for item in value["events"]
                if isinstance(item, dict)
            ]
        return result

    def _pricing_state(self, db):
        prices = [
            self._body(row)
            for row in db.execute("SELECT body FROM price_versions ORDER BY revision DESC")
        ]
        conversions = [
            self._body(row)
            for row in db.execute("SELECT body FROM conversion_versions ORDER BY revision DESC")
        ]
        ready = next((row for row in prices if row["status"] == "ready"), None)
        return {
            "price_versions": prices,
            "conversion_versions": conversions,
            "latest_price_version": prices[0]["version"] if prices else None,
            "current_price_version": ready["version"] if ready else None,
            "price_revision": prices[0]["revision"] if prices else 0,
            "current_conversion_version": conversions[0]["version"] if conversions else None,
            "conversion_revision": conversions[0]["revision"] if conversions else 0,
        }

    def pricing_state(self):
        with self._transaction(write=False) as db:
            return deepcopy(self._pricing_state(db))

    @staticmethod
    def _pricing_cas(state, payload, *, conversion=False):
        base = "base_conversion_version" if conversion else "base_price_version"
        head = "current_conversion_version" if conversion else "latest_price_version"
        revision = state["conversion_revision" if conversion else "price_revision"]
        expected = payload.get("expected_revision")
        if (
            payload.get(base) != state[head]
            or expected != revision
            and not (revision == 0 and expected is None)
        ):
            raise PlanAccessError("pricing_conflict", "Refresh the price or conversion revision")

    @staticmethod
    def _normalized_price(payload):
        try:
            if not isinstance(payload.get("document"), str):
                raise ValueError("The price document must be a JSON string")
            document, blockers = pricing.normalize_document(payload["document"])
            return document, blockers
        except (ValueError, TypeError) as exc:
            raise PlanAccessError("pricing_invalid", "The price document is invalid") from exc

    def _pricing_preview(self, db, payload, document, blockers):
        state = self._pricing_state(db)
        self._pricing_cas(state, payload)
        proofs, binding_blockers = pricing.bind_document(document)
        base = (
            state["price_versions"][0]["document"] if state["price_versions"] else {"entries": []}
        )
        old = {
            pricing.binding_key(e.get("profile_id", ""), e.get("model_id", "")): e
            for e in base["entries"]
        }
        new = {
            pricing.binding_key(e.get("profile_id", ""), e.get("model_id", "")): e
            for e in document["entries"]
        }
        previous_proofs = (
            state["price_versions"][0]["binding_proofs"] if state["price_versions"] else {}
        )
        difference_keys = {
            "added": sorted(new.keys() - old.keys()),
            "missing": sorted(old.keys() - new.keys()),
            "changed": sorted(k for k in new.keys() & old.keys() if new[k] != old[k]),
            "mapping_changed": sorted(
                k
                for k in new.keys() & old.keys()
                if proofs.get(k) != previous_proofs.get(k)
                or any(new[k].get(f) != old[k].get(f) for f in ("provider_name", "supplier_model"))
            ),
        }
        differences = {
            kind: [
                {f: (new.get(key) or old[key])[f] for f in ("profile_id", "model_id")}
                for key in keys
            ]
            for kind, keys in difference_keys.items()
        }
        result = {
            "document": document,
            "blockers": [*blockers, *binding_blockers],
            "differences": differences,
            "binding_proofs": proofs,
            "conversion_version": state["current_conversion_version"],
            "points_per_cny": state["conversion_versions"][0]["points_per_cny"]
            if state["conversion_versions"]
            else None,
        }
        result["preview_digest"] = digest(
            {
                "document": document,
                "proofs": proofs,
                "base": payload.get("base_price_version"),
                "revision": state["price_revision"],
            }
        )
        return result

    def pricing_preview(self, payload):
        document, blockers = self._normalized_price(payload)
        with self._transaction(write=False) as db:
            return self._pricing_preview(db, payload, document, blockers)

    def save_price_version(self, actor, payload):
        document, blockers = self._normalized_price(payload)
        request = {**payload, "document": document, "kind": "pricing_version"}
        with self._transaction() as db:
            repeat = self._repeat(db, payload["operation_id"], actor, request)
            if repeat is not None:
                return repeat
            preview = self._pricing_preview(db, payload, document, blockers)
            if payload.get("preview_digest") != preview["preview_digest"]:
                raise PlanAccessError(
                    "pricing_conflict", "The price preview or catalog binding changed"
                )
            if payload.get("save_as") not in {"draft", "ready"}:
                raise PlanAccessError("pricing_invalid", "Choose draft or ready explicitly")
            if payload["save_as"] == "ready" and preview["blockers"]:
                raise PlanAccessError(
                    "pricing_unavailable", "The price document has blocking conditions"
                )
            state = self._pricing_state(db)
            body = {
                "version": uuid4().hex,
                "revision": state["price_revision"] + 1,
                "status": payload["save_as"],
                "document": document,
                "blockers": preview["blockers"],
                "binding_proofs": preview["binding_proofs"],
                "actor": actor,
                "saved_at": iso(self.clock()),
                "digest": digest(document),
            }
            db.execute(
                "INSERT INTO price_versions VALUES (?,?,?)",
                (body["version"], body["revision"], json.dumps(body)),
            )
            return self._result(db, payload["operation_id"], actor, request, body)

    def save_conversion(self, actor, payload):
        try:
            value = pricing.parse_conversion(payload["points_per_cny"])
        except (KeyError, ValueError, TypeError) as exc:
            raise PlanAccessError(
                "pricing_invalid", "Set a positive integer conversion explicitly"
            ) from exc
        request = {**payload, "points_per_cny": str(value), "kind": "pricing_conversion"}
        with self._transaction() as db:
            repeat = self._repeat(db, payload["operation_id"], actor, request)
            if repeat is not None:
                return repeat
            state = self._pricing_state(db)
            self._pricing_cas(state, payload, conversion=True)
            body = {
                "version": uuid4().hex,
                "revision": state["conversion_revision"] + 1,
                "points_per_cny": str(value),
                "actor": actor,
                "saved_at": iso(self.clock()),
            }
            db.execute(
                "INSERT INTO conversion_versions VALUES (?,?,?)",
                (body["version"], body["revision"], json.dumps(body)),
            )
            return self._result(db, payload["operation_id"], actor, request, body)

    def _rates_preview(self, db, payload):
        from deeptutor.services.llm.metrics import (
            _catalog_binding,
            public_plan_meters,
            validate_plan_meter,
        )

        state = self._pricing_state(db)
        if (
            payload.get("price_version") != state["current_price_version"]
            or not state["current_price_version"]
            or payload.get("conversion_version") != state["current_conversion_version"]
            or not state["current_conversion_version"]
            or payload.get("expected_conversion_revision") != state["conversion_revision"]
        ):
            raise PlanAccessError(
                "pricing_conflict", "Select the current saved ready price and conversion versions"
            )
        source = next(
            p for p in state["price_versions"] if p["version"] == payload["price_version"]
        )
        # 只认已就绪的价格版本：版本号已经钉住了内容，之后存的草稿不改任何费率，
        # 所以不能让它把早先存好的模板挤掉。期望修订号只要落在「当前就绪版本」和「最新修订」之间
        # （即那一版或它之后存的草稿）就算有效；早于它或超前的值照旧拒绝。
        expected = payload.get("expected_price_revision")
        if (
            type(expected) is not int
            or not source["revision"] <= expected <= state["price_revision"]
        ):
            raise PlanAccessError(
                "pricing_conflict", "Select the current saved ready price and conversion versions"
            )
        conversion = state["conversion_versions"][0]
        entries = {
            pricing.binding_key(e["profile_id"], e["model_id"]): e
            for e in source["document"]["entries"]
        }
        models, blockers, seen = [], [], set()
        for index, identity in enumerate(payload.get("models", [])):
            try:
                if set(identity) != {"profile_id", "model_id"}:
                    raise ValueError("Models accept identities only")
                key = pricing.binding_key(identity["profile_id"], identity["model_id"])
                if key in seen:
                    raise ValueError("Duplicate model")
                seen.add(key)
                entry = entries[key]
                proof = source["binding_proofs"][key]
                if pricing.binding_for_model(identity["profile_id"], identity["model_id"]) != proof:
                    raise ValueError("The actual catalog binding changed")
                now = self.clock()
                if (
                    now
                    < datetime.fromisoformat(
                        entry["effective_from"].replace("Z", "+00:00")
                    ).timestamp()
                    or entry.get("effective_until")
                    and now
                    >= datetime.fromisoformat(
                        entry["effective_until"].replace("Z", "+00:00")
                    ).timestamp()
                ):
                    raise ValueError("The saved source is outside its effective period")
                derived = pricing.derive_model(entry, conversion["points_per_cny"])
                meter_id = None
                for meter in public_plan_meters():
                    try:
                        # 中转站计量器返回带绑定后缀的 id，停用时只影响这一个绑定。
                        meter_id = (
                            validate_plan_meter(
                                identity["profile_id"],
                                identity["model_id"],
                                meter["meter_id"],
                                rates=derived["rates"],
                            )
                            or meter["meter_id"]
                        )
                        break
                    except (PlanAccessError, ValueError):
                        continue
                if meter_id is None:
                    raise ValueError("No reliable meter for this rate")
                basis = deepcopy(derived["basis"])
                basis["maximum_micro_cny_per_million"] = {
                    k: str(v) for k, v in basis["maximum_micro_cny_per_million"].items()
                }
                config = _catalog_binding(identity["profile_id"], identity["model_id"])
                wire = (
                    "anthropic"
                    if config.provider_name == "anthropic"
                    else "responses"
                    if config.wire_api == "responses"
                    else "chat"
                )
                models.append(
                    {
                        **identity,
                        "label": identity["model_id"],
                        "meter_id": meter_id,
                        "rates": derived["rates"],
                        "binding_proof": {**proof, "wire_api": wire, "meter_id": meter_id},
                        "provenance": {
                            "price_version": source["version"],
                            "conversion_version": conversion["version"],
                            "points_per_cny": conversion["points_per_cny"],
                            "source": deepcopy(entry),
                            "basis": basis,
                        },
                    }
                )
            except (ValueError, KeyError, TypeError, PlanAccessError):
                blockers.append(
                    {
                        "path": f"models[{index}]",
                        "reason": "Saved price, binding or reliable meter is unavailable",
                    }
                )
        if not models and not blockers:
            blockers.append({"path": "models", "reason": "Select a metered model"})
        return {
            "models": models,
            "blockers": blockers,
            "rate_preview_digest": digest(
                {
                    "reference": {k: v for k, v in payload.items() if k != "rate_preview_digest"},
                    "models": models,
                }
            ),
            **{
                k: payload[k]
                for k in (
                    "price_version",
                    "conversion_version",
                    "expected_price_revision",
                    "expected_conversion_revision",
                )
            },
        }

    def rates_preview(self, payload):
        with self._transaction(write=False) as db:
            return public_units(self._rates_preview(db, payload))

    def _check_template_pricing(self, db, template):
        reference = template.get("pricing_ref")
        if not reference:
            raise PlanAccessError(
                "pricing_unavailable", "The saved template has no price provenance"
            )
        preview = self._rates_preview(
            db,
            {
                **reference,
                "models": [
                    {k: m[k] for k in ("profile_id", "model_id")} for m in template["models"]
                ],
            },
        )
        if preview["blockers"]:
            raise PlanAccessError(
                "pricing_unavailable", "The saved price or reliable meter is unavailable"
            )
        if reference["rate_preview_digest"] != preview["rate_preview_digest"]:
            raise PlanAccessError("pricing_conflict", "Refresh the model rate preview")
        return preview["models"]

    def cost_quote(self, config, *, wire_api, at, ended_at=None):
        stamp = at.timestamp() if isinstance(at, datetime) else float(at)
        try:
            with self._transaction(write=False) as db:
                state = self._pricing_state(db)
                key = pricing.binding_key(config.profile_id, config.model_id)
                for version in state["price_versions"]:
                    if (
                        version["status"] != "ready"
                        or datetime.fromisoformat(
                            version["saved_at"].replace("Z", "+00:00")
                        ).timestamp()
                        > stamp
                    ):
                        continue
                    entry = next(
                        (
                            e
                            for e in version["document"]["entries"]
                            if pricing.binding_key(e["profile_id"], e["model_id"]) == key
                        ),
                        None,
                    )
                    if entry is None:
                        return None
                    proof = version["binding_proofs"][key]
                    pricing.assert_binding(
                        proof, config, wire_api=wire_api, body_model=config.model
                    )
                    start = datetime.fromisoformat(
                        entry["effective_from"].replace("Z", "+00:00")
                    ).timestamp()
                    end = (
                        datetime.fromisoformat(
                            entry["effective_until"].replace("Z", "+00:00")
                        ).timestamp()
                        if entry.get("effective_until")
                        else None
                    )
                    if start <= stamp and (end is None or stamp < end):
                        return {
                            "entry": {**deepcopy(entry), "price_version": version["version"]},
                            "price_version": version["version"],
                            "binding_proof": deepcopy(proof),
                            "started_at": at,
                        }
        except (ValueError, KeyError, TypeError, PlanAccessError):
            return None
        return None

    def templates(self) -> list[dict]:
        with self._transaction(write=False) as db:
            return [
                public_units(self._body(r))
                for r in db.execute("SELECT body FROM templates ORDER BY id,version")
            ]

    def plan_offer(self, template_id: str) -> dict | None:
        """现在给一个新账号开这个套餐会用哪个版本，开不开得出来。没有这个模板就是 ``None``。

        邀请码和试用套餐记的是模板，不是某个版本：模板绑着保存那一刻的价格版本，改过价格后旧版本
        再也开不出来，重新保存出来的新版本才行。所以开通时一律用最新版本。``problem`` 是开不出来的
        原因码（和 ``apply_action`` 会抛的一样），``None`` 就是开得出来；只读，不碰账户。
        """
        with self._transaction(write=False) as db:
            row = db.execute(
                "SELECT body FROM templates WHERE id=? ORDER BY version DESC LIMIT 1",
                (template_id,),
            ).fetchone()
            if row is None:
                return None
            latest = self._body(row)
            problem = None
            try:
                template = self._template(db, template_id, latest["version"])
                if template["kind"] != "plan":
                    raise PlanAccessError("template_invalid", "Activation requires a plan template")
                self._check_template_pricing(db, template)
            except PlanAccessError as exc:
                problem = exc.code
        return {
            "template_id": template_id,
            "version": latest["version"],
            "name": str(latest.get("name") or ""),
            "problem": problem,
        }

    def _template(self, db, template_id: str, version: int) -> dict:
        template = self._body(
            db.execute(
                "SELECT body FROM templates WHERE id=? AND version=?", (template_id, version)
            ).fetchone()
        )
        latest = self._body(
            db.execute(
                "SELECT body FROM templates WHERE id=? ORDER BY version DESC LIMIT 1",
                (template_id,),
            ).fetchone()
        )
        if not template or not template["enabled"] or not latest["enabled"]:
            raise PlanAccessError("template_unavailable", "The saved template is not enabled")
        return template

    @staticmethod
    def _repeat(db, operation_id: str, actor: str, payload: dict):
        row = db.execute("SELECT * FROM operations WHERE id=?", (operation_id,)).fetchone()
        if row is None:
            if db.execute(
                "SELECT 1 FROM executions WHERE operation_id=?", (operation_id,)
            ).fetchone():
                raise PlanAccessError(
                    "operation_conflict", "The operation ID already identifies an execution"
                )
            return None
        if row["actor"] != actor or row["digest"] != digest(payload):
            raise PlanAccessError(
                "operation_conflict", "The operation ID has a different saved request"
            )
        return json.loads(row["result"])

    @staticmethod
    def _result(db, operation_id: str, actor: str, payload: dict, result: dict):
        result = public_units(result)
        db.execute(
            "INSERT INTO operations VALUES (?,?,?,?,?)",
            (operation_id, actor, digest(payload), json.dumps(payload), json.dumps(result)),
        )
        return result

    def operation(self, operation_id: str, account_id: str, *, is_admin=False) -> dict:
        with self._transaction(write=False) as db:
            row = db.execute("SELECT * FROM operations WHERE id=?", (operation_id,)).fetchone()
            if row and not is_admin:
                raise PlanAccessError(
                    "operation_forbidden", "This operation belongs to another account"
                )
            if row:
                return {
                    "operation_id": operation_id,
                    "status": "complete",
                    "result": json.loads(row["result"]),
                }
            execution = db.execute(
                "SELECT * FROM executions WHERE operation_id=?", (operation_id,)
            ).fetchone()
            if execution and not is_admin and execution["account_id"] != account_id:
                raise PlanAccessError(
                    "operation_forbidden", "This execution belongs to another account"
                )
            saved = self._body(execution) or {}
            return {
                "operation_id": operation_id,
                "status": "complete" if "result" in saved else "unknown",
                "result": saved.get("result")
                if is_admin
                else self._public_execution_result(saved.get("result")),
                "partial_result": saved.get("partial_result")
                if is_admin
                else self._public_execution_result(saved.get("partial_result")),
            }

    def save_template(self, actor: str, payload: dict) -> dict:
        try:
            payload = TemplateSave.model_validate(payload).model_dump()
            if payload.get("currency", "CNY") != "CNY":
                raise ValueError("A template price must use CNY")
            payload = {
                **payload,
                "currency": "CNY",
                "price": validate_cash_price(payload.get("price")),
            }
        except ValueError as exc:
            raise PlanAccessError(
                "template_invalid",
                "Check the template identities, price and saved pricing reference",
            ) from exc
        operation_id = payload["operation_id"]
        with self._transaction() as db:
            repeat = self._repeat(db, operation_id, actor, payload)
            if repeat is not None:
                return repeat
            template_id = payload.get("template_id")
            latest = self._body(
                db.execute(
                    "SELECT body FROM templates WHERE id=? ORDER BY version DESC LIMIT 1",
                    (template_id,),
                ).fetchone()
            )
            if template_id:
                if not latest or payload.get("expected_revision") != latest["revision"]:
                    raise PlanAccessError(
                        "revision_conflict", "Refresh the saved template revision"
                    )
                if latest["kind"] != payload["kind"]:
                    raise PlanAccessError("template_invalid", "A template cannot change its kind")
            elif payload.get("expected_revision") is not None:
                raise PlanAccessError("revision_conflict", "A new template has no source revision")
            template = deepcopy(payload)
            for key in ("operation_id", "expected_revision", "template_id"):
                template.pop(key, None)
            template.update(
                template_id=template_id or uuid4().hex,
                version=latest["version"] + 1 if latest else 1,
                revision=latest["revision"] + 1 if latest else 1,
            )
            if (
                not isinstance(template.get("name"), str)
                or not template["name"].strip()
                or type(template.get("enabled")) is not bool
            ):
                raise PlanAccessError(
                    "template_invalid", "A template needs a name and an explicit enabled state"
                )
            try:
                if template["kind"] == "plan":
                    if (
                        type(template.get("level")) is not int
                        or template["level"] <= 0
                        or type(template.get("duration_days")) is not int
                        or template["duration_days"] <= 0
                    ):
                        raise ValueError("Positive level and duration are required")
                    template["total_units"] = parse_points(template.pop("total_points"))
                    template["weekly_units"] = parse_points(template.pop("weekly_points"))
                    if (
                        template["total_units"] <= 0
                        or template["weekly_units"] <= 0
                        or template.get("grant_points") is not None
                    ):
                        raise ValueError("A plan needs positive T/W and cannot issue an add-on")
                    models = template["models"]
                    if not models or len({(m["profile_id"], m["model_id"]) for m in models}) != len(
                        models
                    ):
                        raise ValueError("A plan needs unique metered models")
                    template["models"] = models = self._check_template_pricing(db, template)
                    for model in models:
                        if not any(model["rates"].values()):
                            raise ValueError("A model needs a positive rate")
                elif template["kind"] == "addon":
                    if (
                        template.get("models")
                        or template.get("pricing_ref") is not None
                        or any(
                            template.get(k) is not None
                            for k in ("level", "total_points", "weekly_points", "duration_days")
                        )
                    ):
                        raise ValueError("An add-on has no models, weekly limit or new expiry")
                    template["grant_units"] = parse_points(template.pop("grant_points"))
                    if template["grant_units"] <= 0:
                        raise ValueError("An add-on needs a positive G")
                else:
                    raise ValueError("Unknown template kind")
            except (KeyError, TypeError, ValueError) as exc:
                raise PlanAccessError("template_invalid", str(exc)) from exc
            template["saved_at"] = iso(self.clock())
            db.execute(
                "INSERT INTO templates VALUES (?,?,?)",
                (template["template_id"], template["version"], json.dumps(template)),
            )
            return self._result(db, operation_id, actor, payload, template)

    def _preview(self, db, payload: dict) -> dict:
        template = self._template(db, payload["template_id"], payload["version"])
        period = self._period(db, payload["account_id"])
        action = payload["action"]
        delta = None
        if action == "activate":
            if template["kind"] != "plan":
                raise PlanAccessError("template_invalid", "Activation requires a plan template")
            if period and self.clock() < period["expires"]:
                raise PlanAccessError("plan_overlap", "The account already has an active plan")
            self._check_template_pricing(db, template)
            start = self.clock()
            end = start + template["duration_days"] * 86400
            source = None
        else:
            period = self._active(db, payload["account_id"])
            start, end = period["started"], period["expires"]
            source = period
            if action == "upgrade":
                self._check_template_pricing(db, template)
                current = period["plan"]
                if (
                    template["kind"] != "plan"
                    or template["level"] <= current["level"]
                    or template["weekly_units"] < current["weekly_units"]
                ):
                    raise PlanAccessError(
                        "upgrade_invalid", "An upgrade must raise the level without lowering W"
                    )
                delta = template["total_units"] - current["total_units"]
                if delta < 0:
                    raise PlanAccessError("upgrade_invalid", "An upgrade cannot lower T")
            elif action != "addon" or template["kind"] != "addon":
                raise PlanAccessError(
                    "template_invalid", "An add-on requires a saved add-on template"
                )
        return {
            "action": action,
            "account_id": payload["account_id"],
            "period_id": source["id"] if source else None,
            "entitlement_revision": source["revision"] if source else None,
            "template": template,
            "snapshot": self._snapshot(period, payload["account_id"]),
            "delta_units": delta,
            "new_week_remaining_units": (
                template["weekly_units"]
                - self._week(period)["consumed_units"]
                - self._week(period)["reserved_units"]
            )
            if action == "upgrade"
            else None,
            "started_at": iso(start),
            "expires_at": iso(end),
        }

    def preview(self, payload: dict) -> dict:
        with self._transaction(write=False) as db:
            return public_units(self._preview(db, payload))

    def apply_action(self, actor: str, payload: dict) -> dict:
        with self._transaction() as db:
            repeat = self._repeat(db, payload["operation_id"], actor, payload)
            if repeat is not None:
                return repeat
            if not str(payload.get("source_note") or "").strip():
                raise PlanAccessError(
                    "source_required", "Record the actual purchase or approval source"
                )
            if payload["action"] != "activate":
                source = self._active(db, payload["account_id"])
                if (
                    payload.get("period_id") != source["id"]
                    or payload.get("expected_revision") != source["revision"]
                ):
                    raise PlanAccessError(
                        "revision_conflict", "Refresh the source entitlement preview"
                    )
            preview = self._preview(db, payload)
            if (
                payload.get("period_id") != preview["period_id"]
                or payload.get("expected_revision") != preview["entitlement_revision"]
            ):
                raise PlanAccessError("revision_conflict", "Refresh the source entitlement preview")
            template = preview["template"]
            action = payload["action"]
            if action == "activate":
                now = self.clock()
                period = {
                    "id": uuid4().hex,
                    "account_id": payload["account_id"],
                    "started": now,
                    "expires": now + template["duration_days"] * 86400,
                    "revision": 1,
                    "plan": template,
                    "base": _pool(template["total_units"]),
                    "weeks": {},
                    "addons": [],
                }
                self._week(period)
                db.execute(
                    "INSERT INTO periods VALUES (?,?,?)",
                    (period["id"], payload["account_id"], json.dumps(period)),
                )
            else:
                period = self._active(db, payload["account_id"])
                if action == "upgrade":
                    self._week(period)["limit_units"] = template["weekly_units"]
                    period["base"]["issued_units"] += preview["delta_units"]
                    period["plan"] = template
                else:
                    period["addons"].append(
                        {
                            **_pool(template["grant_units"]),
                            "grant_id": uuid4().hex,
                            "template_id": template["template_id"],
                            "version": template["version"],
                            "name": template["name"],
                            "granted_at": iso(self.clock()),
                            "expires_at": iso(period["expires"]),
                            "source_note": payload["source_note"],
                            "actor": actor,
                            "operation_id": payload["operation_id"],
                        }
                    )
                    period["addons"].sort(key=lambda a: (a["granted_at"], a["grant_id"]))
                period["revision"] += 1
                self._write(db, "periods", period["id"], period)
            return self._result(
                db,
                payload["operation_id"],
                actor,
                payload,
                {**preview, "snapshot": self._snapshot(period, payload["account_id"])},
            )

    def _model_rate(self, db, account_id: str, profile_id: str, model_id: str) -> dict:
        period = self._active(db, account_id)
        week = self._week(period)
        model = next(
            (
                m
                for m in period["plan"]["models"]
                if m["profile_id"] == profile_id and m["model_id"] == model_id
            ),
            None,
        )
        if not model:
            raise PlanAccessError("model_forbidden", "Select a model included in the current plan")
        try:
            from deeptutor.services.llm.metrics import _catalog_binding

            config = _catalog_binding(profile_id, model_id)
            wire = (
                "anthropic"
                if config.provider_name == "anthropic"
                else "responses"
                if config.wire_api == "responses"
                else "chat"
            )
            pricing.assert_binding(
                model.get("binding_proof"), config, wire_api=wire, body_model=config.model
            )
        except (ValueError, KeyError, TypeError, PlanAccessError) as exc:
            raise PlanAccessError(
                "binding_changed", "The model price binding requires a new approved version"
            ) from exc
        if db.execute(
            "SELECT 1 FROM disabled_meters WHERE meter_id=?", (model["meter_id"],)
        ).fetchone():
            raise PlanAccessError("meter_disabled", "This meter requires reconciliation")
        return {
            **deepcopy(model),
            "period_id": period["id"],
            "week_index": week["index"],
            "entitlement_revision": period["revision"],
        }

    def model_rate(self, account_id: str, profile_id: str, model_id: str) -> dict:
        with self._transaction(write=False) as db:
            return self._model_rate(db, account_id, profile_id, model_id)

    def begin_execution(self, identity: BillingIdentity, payload: dict) -> dict:
        with self._transaction() as db:
            row = db.execute(
                "SELECT * FROM executions WHERE operation_id=?", (identity.operation_id,)
            ).fetchone()
            if row:
                if row["account_id"] != identity.account_id or row["digest"] != digest(payload):
                    raise PlanAccessError("operation_conflict", "The execution request changed")
                return {"created": False, **json.loads(row["body"])}
            if db.execute(
                "SELECT 1 FROM operations WHERE id=?", (identity.operation_id,)
            ).fetchone():
                raise PlanAccessError(
                    "operation_conflict", "The operation ID already identifies a management action"
                )
            body = {**identity.to_dict(), "state": "running", "started_at": iso(self.clock())}
            # 只多记一个模式名（问答、解题、出题），给家长数「看了几次完整解答」用；
            # 不进摘要、不影响扣点，也不含提问内容。
            mode = payload.get("capability")
            if isinstance(mode, str) and mode:
                body["mode"] = mode
            db.execute(
                "INSERT INTO executions (operation_id, account_id, digest, body) VALUES (?,?,?,?)",
                (identity.operation_id, identity.account_id, digest(payload), json.dumps(body)),
            )
            return {"created": True, **body}

    def get_execution(self, operation_id: str, account_id: str) -> dict | None:
        with self._transaction(write=False) as db:
            row = db.execute(
                "SELECT * FROM executions WHERE operation_id=?", (operation_id,)
            ).fetchone()
            if row is not None and row["account_id"] != account_id:
                raise PlanAccessError(
                    "operation_forbidden", "This execution belongs to another account"
                )
            return self._body(row)

    def turn_history(self, account_id: str) -> list[dict]:
        """一个账号提过的所有「问题」：只有开始时间、状态、用的模式和答成没有，没有内容。

        ``mode`` 是问答 / 解题 / 出题的模式名；没指定模式的提问和这个字段出现之前的旧记录是空串。
        ``outcome`` 是回合的结局（completed / failed / cancelled），还没结束是空串；``state`` 只说
        结算，答失败的回合也会是 settled，要分清「答成了」得看 ``outcome``。

        「问题」指 ``source == "turn"`` 且不是别的执行派生出来的那一行（重新生成、后台辅助调用
        都不算）。给家长看的使用情况报告用：报告只数次数、看时间，不碰聊天内容。
        """
        with self._transaction(write=False) as db:
            rows = db.execute(
                "SELECT body FROM executions WHERE account_id=?", (account_id,)
            ).fetchall()
        history: list[dict] = []
        for row in rows:
            body = self._body(row)
            if body.get("source") != "turn" or body.get("parent_operation_id"):
                continue
            started = body.get("started_at")
            if isinstance(started, str) and started:
                result = body.get("result")
                history.append(
                    {
                        "started_at": started,
                        "state": body.get("state"),
                        "mode": body.get("mode") or "",
                        "outcome": str(
                            (result.get("status") or "") if isinstance(result, dict) else ""
                        ),
                    }
                )
        history.sort(key=lambda item: item["started_at"])
        return history

    def turn_log(self, since: float) -> list[dict]:
        """``since``（时间戳）以来所有账号的提问，给后台的「学生体验」「数据总览」用，同样没有内容。

        「问题」和 ``turn_history`` 是同一个口径，另外带上回合号、结束时间、是不是管理员自己问的，
        和问过哪几家中转站（``relays``，去重后按先后；空表示请求没发出去，比如点数不够）。
        """
        start = iso(since)
        with self._transaction(write=False) as db:
            executions = db.execute(
                "SELECT operation_id, account_id, body FROM executions "
                "WHERE json_extract(body, '$.started_at') >= ?",
                (start,),
            ).fetchall()
            attempts = db.execute(
                "SELECT a.operation_id, json_extract(a.body, '$.rate.profile_id') AS relay "
                "FROM attempts a JOIN executions e ON e.operation_id = a.operation_id "
                "WHERE json_extract(e.body, '$.started_at') >= ? ORDER BY a.rowid",
                (start,),
            ).fetchall()
        relays: dict[str, list[str]] = {}
        for row in attempts:
            tried = relays.setdefault(row["operation_id"], [])
            if row["relay"] and row["relay"] not in tried:
                tried.append(row["relay"])
        log: list[dict] = []
        for row in executions:
            body = self._body(row)
            if body.get("source") != "turn" or body.get("parent_operation_id"):
                continue
            result = body.get("result")
            log.append(
                {
                    "account_id": row["account_id"],
                    "is_admin": bool(body.get("is_admin")),
                    "turn_id": body.get("turn_id") or "",
                    "started_at": body["started_at"],
                    "finished_at": body.get("finished_at"),
                    "mode": body.get("mode") or "",
                    "outcome": str(
                        (result.get("status") or "") if isinstance(result, dict) else ""
                    ),
                    "relays": relays.get(row["operation_id"], []),
                }
            )
        log.sort(key=lambda item: item["started_at"])
        return log

    def last_asked(self) -> dict[str, str]:
        """每个账号最近一次提问的开始时间（不限时间段）；没提过问的账号不在里面。"""
        with self._transaction(write=False) as db:
            rows = db.execute(
                "SELECT account_id, MAX(json_extract(body, '$.started_at')) AS at FROM executions "
                "WHERE json_extract(body, '$.source') = 'turn' "
                "AND COALESCE(json_extract(body, '$.parent_operation_id'), '') = '' "
                "GROUP BY account_id"
            ).fetchall()
        return {row["account_id"]: row["at"] for row in rows if row["at"]}

    def finish_execution(self, identity: BillingIdentity, state="settled") -> None:
        with self._transaction() as db:
            row = db.execute(
                "SELECT * FROM executions WHERE operation_id=?", (identity.operation_id,)
            ).fetchone()
            if (
                row is None
                or row["account_id"] != identity.account_id
                or self._body(row)["execution_id"] != identity.execution_id
            ):
                raise PlanAccessError("execution_conflict", "The execution fence changed")
            body = self._body(row)
            body["state"] = state
            body["finished_at"] = iso(self.clock())
            db.execute(
                "UPDATE executions SET body=? WHERE operation_id=?",
                (json.dumps(body), identity.operation_id),
            )

    def bind_execution(self, identity: BillingIdentity, session_id: str, turn_id: str) -> None:
        with self._transaction() as db:
            row = db.execute(
                "SELECT * FROM executions WHERE operation_id=?", (identity.operation_id,)
            ).fetchone()
            body = self._body(row)
            if (
                not body
                or body["account_id"] != identity.account_id
                or body["execution_id"] != identity.execution_id
            ):
                raise PlanAccessError("execution_conflict", "The execution fence changed")
            body.update(session_id=session_id, turn_id=turn_id)
            db.execute(
                "UPDATE executions SET body=?, turn_id=? WHERE operation_id=?",
                (json.dumps(body), turn_id, identity.operation_id),
            )

    def discard_unstarted_execution(self, identity: BillingIdentity) -> bool:
        """忘掉一次还没有回合、也没有任何 attempt 的占位，让同一操作 ID 可以重试。

        只在本次执行的栅栏匹配、未绑定回合、且没有产生过 attempt 时才删除；
        只要产生过 attempt（哪怕已释放）就保留，交给结算与核对流程。
        """
        with self._transaction() as db:
            row = db.execute(
                "SELECT * FROM executions WHERE operation_id=?", (identity.operation_id,)
            ).fetchone()
            body = self._body(row) if row is not None else None
            if (
                body is None
                or row["account_id"] != identity.account_id
                or body.get("execution_id") != identity.execution_id
                or body.get("turn_id")
                or body.get("session_id")
            ):
                return False
            if db.execute(
                "SELECT 1 FROM attempts WHERE operation_id=?", (identity.operation_id,)
            ).fetchone():
                return False
            db.execute("DELETE FROM executions WHERE operation_id=?", (identity.operation_id,))
            return True

    def reconcile_lost_turn(self, turn_id: str) -> None:
        """Called only after lease absence and a successful terminal turn fence."""
        with self._transaction() as db:
            for row in db.execute(
                "SELECT * FROM executions WHERE turn_id=?", (turn_id,)
            ).fetchall():
                body = self._body(row)
                attempts = [
                    self._body(r)
                    for r in db.execute(
                        "SELECT body FROM attempts WHERE operation_id=?", (row["operation_id"],)
                    )
                ]
                for attempt in attempts:
                    if attempt["status"] in {"reserved", "dispatching"}:
                        self._pending(db, attempt, "worker_lost")
                body["state"] = (
                    "pending_reconciliation"
                    if any(a["status"] == "pending_reconciliation" for a in attempts)
                    else "failed"
                )
                body["finished_at"] = iso(self.clock())
                body.setdefault(
                    "result",
                    {"session_id": body["session_id"], "turn_id": turn_id, "status": "failed"},
                )
                db.execute(
                    "UPDATE executions SET body=? WHERE operation_id=?",
                    (json.dumps(body), row["operation_id"]),
                )

    def update_execution(self, identity: BillingIdentity, **fields) -> None:
        with self._transaction() as db:
            row = db.execute(
                "SELECT * FROM executions WHERE operation_id=?", (identity.operation_id,)
            ).fetchone()
            body = self._body(row)
            if (
                not body
                or body["account_id"] != identity.account_id
                or body["execution_id"] != identity.execution_id
            ):
                raise PlanAccessError("execution_conflict", "The execution fence changed")
            body.update(fields)
            turn_id = body.get("turn_id") if isinstance(body.get("turn_id"), str) else None
            db.execute(
                "UPDATE executions SET body=?, turn_id=COALESCE(?, turn_id) WHERE operation_id=?",
                (json.dumps(body), turn_id, identity.operation_id),
            )

    def settlement(self, operation_id: str, account_id: str, *, is_admin=False) -> dict:
        with self._transaction(write=False) as db:
            row = db.execute(
                "SELECT * FROM executions WHERE operation_id=?", (operation_id,)
            ).fetchone()
            if row and not is_admin and row["account_id"] != account_id:
                raise PlanAccessError(
                    "operation_forbidden", "This execution belongs to another account"
                )
            attempts = [
                self._body(r)
                for r in db.execute(
                    "SELECT body FROM attempts WHERE operation_id=?", (operation_id,)
                )
            ]
            if any(a["account_id"] != account_id for a in attempts) and not is_admin:
                raise PlanAccessError(
                    "operation_forbidden", "This execution belongs to another account"
                )
            state = self._body(row)["state"] if row else "unknown"
            if any(a["status"] == "pending_reconciliation" for a in attempts):
                state = "pending_reconciliation"
            elif any(a["status"] in {"reserved", "dispatching"} for a in attempts):
                state = "running"
            return public_units(
                {
                    "operation_id": operation_id,
                    "state": state,
                    "attempts": [
                        {
                            **{
                                key: a.get(key)
                                for key in (
                                    "attempt_id",
                                    "status",
                                    "upper_bound_units",
                                    "consumed_units",
                                )
                            },
                            "snapshot": {
                                k: a.get("snapshot", {}).get(k)
                                for k in ("period_id", "week_index", "entitlement_revision")
                            },
                        }
                        for a in attempts
                    ],
                    "held_units": sum(
                        a["upper_bound_units"]
                        for a in attempts
                        if a["status"] in {"reserved", "dispatching", "pending_reconciliation"}
                    ),
                    "consumed_units": sum(a.get("consumed_units", 0) for a in attempts),
                }
            )

    def reserve_attempt(
        self,
        identity: BillingIdentity,
        profile_id: str,
        model_id: str,
        upper_bound_units: int,
        meter_id: str,
        attempt_id: str | None = None,
        parent_attempt_id: str | None = None,
        expected_rate: dict | None = None,
        wire_api: str | None = None,
    ) -> dict:
        if identity.is_admin:
            raise PlanAccessError("admin_audit_only", "Maintenance attempts use a separate audit")
        if type(upper_bound_units) is not int or upper_bound_units <= 0:
            raise PlanAccessError(
                "upper_bound_invalid", "A reliable positive upper bound is required"
            )
        attempt_id = attempt_id or uuid4().hex
        with self._transaction() as db:
            existing = self._body(
                db.execute("SELECT body FROM attempts WHERE id=?", (attempt_id,)).fetchone()
            )
            if existing:
                if (
                    existing["identity"] != identity.to_dict()
                    or existing["upper_bound_units"] != upper_bound_units
                    or existing["rate"]["profile_id"] != profile_id
                    or existing["rate"]["model_id"] != model_id
                    or existing["rate"]["meter_id"] != meter_id
                    or existing.get("wire_api") != wire_api
                ):
                    raise PlanAccessError("attempt_conflict", "The saved attempt differs")
                return existing
            rate = self._model_rate(db, identity.account_id, profile_id, model_id)
            if expected_rate is not None and rate != expected_rate:
                raise PlanAccessError(
                    "admission_changed", "The frozen rates changed before reservation"
                )
            if rate["meter_id"] != meter_id:
                raise PlanAccessError(
                    "meter_unavailable", "The final wire meter differs from the frozen plan"
                )
            period = self._active(db, identity.account_id)
            week = self._week(period)
            if (period["id"], week["index"], period["revision"]) != (
                rate["period_id"],
                rate["week_index"],
                rate["entitlement_revision"],
            ):
                # 取费率和占点数各读一次时钟：恰好跨过周界或到期时，占用会记进新一周，
                # 而 attempt 冻结的是旧一周，之后既结算不了也释放不了。拒绝并让调用方重试。
                raise PlanAccessError(
                    "admission_changed", "The plan week changed during reservation"
                )
            base = period["base"]
            base_hold = min(upper_bound_units, _available(base), _week_remaining(week))
            remaining = upper_bound_units - base_hold
            holds = []
            for addon in period["addons"]:
                take = min(remaining, _available(addon))
                if take:
                    holds.append({"grant_id": addon["grant_id"], "units": take})
                    remaining -= take
            if remaining:
                raise PlanAccessError(
                    "admission_insufficient", "Normal and add-on points cannot reserve this request"
                )
            base["reserved_units"] += base_hold
            week["reserved_units"] += base_hold
            for hold in holds:
                next(a for a in period["addons"] if a["grant_id"] == hold["grant_id"])[
                    "reserved_units"
                ] += hold["units"]
            attempt = {
                "attempt_id": attempt_id,
                "account_id": identity.account_id,
                "operation_id": identity.operation_id,
                "identity": identity.to_dict(),
                "parent_attempt_id": parent_attempt_id,
                "fence": uuid4().hex,
                "wire_api": wire_api,
                "status": "reserved",
                "upper_bound_units": upper_bound_units,
                "rate": rate,
                "snapshot": {
                    k: rate[k] for k in ("period_id", "week_index", "entitlement_revision")
                },
                "holds": {"base_units": base_hold, "addons": holds},
                "created_at": iso(self.clock()),
            }
            self._write(db, "periods", period["id"], period)
            db.execute(
                "INSERT INTO attempts VALUES (?,?,?,?)",
                (attempt_id, identity.account_id, identity.operation_id, json.dumps(attempt)),
            )
            return attempt

    def _attempt(self, db, attempt_id: str, fence: str) -> dict:
        attempt = self._body(
            db.execute("SELECT body FROM attempts WHERE id=?", (attempt_id,)).fetchone()
        )
        if not attempt or attempt["fence"] != fence:
            raise PlanAccessError("attempt_fenced", "The saved attempt fence differs")
        return attempt

    @staticmethod
    def _receipt_binding(attempt: dict) -> dict:
        return {
            "attempt_id": attempt["attempt_id"],
            "account_id": attempt["account_id"],
            "operation_id": attempt["operation_id"],
            "execution_id": attempt["identity"]["execution_id"],
            "fence": attempt["fence"],
            "meter_id": attempt["rate"]["meter_id"],
            "wire_api": attempt.get("wire_api"),
            "rate_proof": digest(attempt["rate"]),
            "allocation_proof": digest(
                {
                    "snapshot": attempt["snapshot"],
                    "holds": attempt["holds"],
                    "upper_bound_units": attempt["upper_bound_units"],
                }
            ),
        }

    def save_server_receipt(self, attempt_id: str, fence: str, usage: dict, evidence: dict) -> dict:
        conflict = False
        with self._transaction() as db:
            attempt = self._attempt(db, attempt_id, fence)
            if (
                attempt["status"] not in {"dispatching", "pending_reconciliation", "settled"}
                and "waived" not in attempt
            ):
                raise PlanAccessError(
                    "receipt_invalid", "Only a dispatched attempt can have final provider usage"
                )
            keys = {
                "reliable",
                "source",
                "meter_id",
                "wire_api",
                "provider_request_id",
                "provider_response_id",
            }
            if (
                set(evidence) != keys
                or evidence["reliable"] is not True
                or evidence["source"] != "provider_raw_usage"
                or evidence["meter_id"] != attempt["rate"]["meter_id"]
                or evidence["wire_api"] not in {"chat", "responses", "anthropic"}
                or evidence["wire_api"] != attempt.get("wire_api")
                or any(
                    value is not None and type(value) is not str
                    for value in (evidence["provider_request_id"], evidence["provider_response_id"])
                )
            ):
                raise PlanAccessError(
                    "receipt_invalid",
                    "The server receipt does not match the verified provider meter",
                )
            try:
                charge_units(usage, attempt["rate"]["rates"])
            except (TypeError, ValueError) as exc:
                raise PlanAccessError(
                    "receipt_invalid", "The server receipt usage is invalid"
                ) from exc
            body = {
                **self._receipt_binding(attempt),
                "wire_api": evidence["wire_api"],
                "usage": deepcopy(usage),
                "evidence": deepcopy(evidence),
            }
            proof = digest(body)
            original = db.execute(
                "SELECT * FROM attempt_receipts WHERE attempt_id=?", (attempt_id,)
            ).fetchone()
            if original is None:
                db.execute(
                    "INSERT INTO attempt_receipts (attempt_id, proof, body) VALUES (?,?,?)",
                    (attempt_id, proof, json.dumps(body)),
                )
            elif (
                original["conflicted"] or original["proof"] != proof or self._body(original) != body
            ):
                db.execute(
                    "UPDATE attempt_receipts SET conflicted=1 WHERE attempt_id=?", (attempt_id,)
                )
                conflict = True
        if conflict:
            raise PlanAccessError(
                "receipt_conflict", "Conflicting final provider evidence requires investigation"
            )
        return body

    def reconcile_operation(self, operation_id: str, actor: str) -> dict:
        with self._transaction(write=False) as db:
            execution = db.execute(
                "SELECT * FROM executions WHERE operation_id=?", (operation_id,)
            ).fetchone()
            if execution is None:
                raise PlanAccessError(
                    "operation_missing", "There is no saved execution to reconcile"
                )
            account_id = execution["account_id"]
            attempts = [
                self._body(row)
                for row in db.execute(
                    "SELECT body FROM attempts WHERE operation_id=?", (operation_id,)
                )
            ]
            if any(
                a["account_id"] != account_id
                or a["operation_id"] != operation_id
                or a["identity"]["execution_id"] != self._body(execution)["execution_id"]
                for a in attempts
            ):
                raise PlanAccessError(
                    "ledger_inconsistent", "The original execution binding requires investigation"
                )
        failure = None
        for attempt in attempts:
            if attempt["status"] in {"released", "maintenance"}:
                continue
            with self._transaction(write=False) as db:
                row = db.execute(
                    "SELECT * FROM attempt_receipts WHERE attempt_id=?", (attempt["attempt_id"],)
                ).fetchone()
            proof = row["proof"] if row else None
            error = None
            if attempt["status"] == "settled":
                result = attempt
            elif row is None:
                result = self.pending(
                    attempt["attempt_id"], attempt["fence"], "server_receipt_missing"
                )
            else:
                receipt = self._body(row)
                if (
                    row["conflicted"]
                    or digest(receipt) != proof
                    or any(
                        receipt.get(key) != value
                        for key, value in self._receipt_binding(attempt).items()
                    )
                ):
                    result = self.pending(
                        attempt["attempt_id"], attempt["fence"], "server_receipt_conflict"
                    )
                    error = PlanAccessError(
                        "receipt_conflict", "The original server receipt requires investigation"
                    )
                else:
                    try:
                        result = self.settle(
                            attempt["attempt_id"],
                            attempt["fence"],
                            receipt["usage"],
                            receipt["evidence"],
                        )
                    except PlanAccessError as exc:
                        error = exc
                        result = {
                            "status": "pending_reconciliation"
                            if exc.code == "upper_bound_exceeded"
                            else attempt["status"]
                        }
            audit = {
                "operation_id": operation_id,
                "attempt_id": attempt["attempt_id"],
                "account_id": account_id,
                "actor": actor,
                "receipt_proof": proof,
                "status": result["status"],
                "consumed_units": result.get("consumed_units"),
                "error_code": error.code if error else None,
            }
            with self._transaction() as db:
                db.execute(
                    "INSERT OR IGNORE INTO reconciliation_audit VALUES (?,?,?,?)",
                    (
                        digest(audit),
                        operation_id,
                        actor,
                        json.dumps({**audit, "recorded_at": iso(self.clock())}),
                    ),
                )
            failure = failure or error
        with self._transaction() as db:
            self._close_execution(db, operation_id)
        if failure:
            raise failure
        return self.settlement(operation_id, account_id)

    def _close_execution(self, db, operation_id: str) -> None:
        """已结束的执行在全部 attempt 都有了结果后标为已结算；进行中的执行不动。"""
        current = self._body(
            db.execute(
                "SELECT body FROM executions WHERE operation_id=?", (operation_id,)
            ).fetchone()
        )
        latest = [
            self._body(row)
            for row in db.execute("SELECT body FROM attempts WHERE operation_id=?", (operation_id,))
        ]
        if (
            current
            and latest
            and current["state"] != "running"
            and all(a["status"] in {"settled", "released", "maintenance"} for a in latest)
        ):
            current["state"] = "settled"
            db.execute(
                "UPDATE executions SET body=? WHERE operation_id=?",
                (json.dumps(current), operation_id),
            )

    def _allocate(self, db, attempt: dict, consumed: int) -> None:
        period = self._body(
            db.execute(
                "SELECT body FROM periods WHERE id=?", (attempt["snapshot"]["period_id"],)
            ).fetchone()
        )
        if period is None:
            raise PlanAccessError("ledger_inconsistent", "The original period is missing")
        week = period["weeks"][str(attempt["snapshot"]["week_index"])]
        pending = attempt["status"] == "pending_reconciliation"
        base_hold = attempt["holds"]["base_units"]
        base_c = min(consumed, base_hold)
        for pool, held, used in [(period["base"], base_hold, base_c), (week, base_hold, base_c)]:
            pool["reserved_units"] -= held
            pool["consumed_units"] += used
            if pending:
                pool["pending_units"] -= held
        remaining = consumed - base_c
        for hold in attempt["holds"]["addons"]:
            pool = next(a for a in period["addons"] if a["grant_id"] == hold["grant_id"])
            used = min(remaining, hold["units"])
            pool["reserved_units"] -= hold["units"]
            pool["consumed_units"] += used
            if pending:
                pool["pending_units"] -= hold["units"]
            remaining -= used
        if remaining:
            raise PlanAccessError("ledger_inconsistent", "Consumption exceeds this attempt's holds")
        if self.clock() >= period["expires"]:
            for pool in [period["base"], *period["addons"]]:
                pool["expired_units"] = (
                    pool["issued_units"] - pool["consumed_units"] - pool["reserved_units"]
                )
        for pool in [period["base"], *period["addons"]]:
            _available(pool)
        _week_remaining(week)
        self._write(db, "periods", period["id"], period)

    def mark_sent(self, attempt_id: str, fence: str) -> dict:
        changed = False
        with self._transaction() as db:
            attempt = self._attempt(db, attempt_id, fence)
            if attempt["status"] != "reserved":
                raise PlanAccessError(
                    "attempt_already_dispatched", "Do not resend a possibly accepted attempt"
                )
            try:
                current = self._model_rate(
                    db,
                    attempt["account_id"],
                    attempt["rate"]["profile_id"],
                    attempt["rate"]["model_id"],
                )
                changed = any(current[k] != attempt["snapshot"][k] for k in attempt["snapshot"])
            except PlanAccessError:
                changed = True
            if changed:
                self._allocate(db, attempt, 0)
                attempt["status"] = "released"
                attempt["release_evidence"] = "fenced before outgoing dispatch"
            else:
                attempt["status"] = "dispatching"
                attempt["sent_at"] = iso(self.clock())
            self._write(db, "attempts", attempt_id, attempt)
        if changed:
            raise PlanAccessError(
                "admission_changed", "The unsent admission changed; obtain a new attempt"
            )
        return attempt

    def _pending(self, db, attempt: dict, reason: str) -> dict:
        if attempt["status"] in {"settled", "released", "pending_reconciliation"}:
            return attempt
        period = self._body(
            db.execute(
                "SELECT body FROM periods WHERE id=?", (attempt["snapshot"]["period_id"],)
            ).fetchone()
        )
        held = attempt["holds"]["base_units"]
        period["base"]["pending_units"] += held
        period["weeks"][str(attempt["snapshot"]["week_index"])]["pending_units"] += held
        for hold in attempt["holds"]["addons"]:
            next(a for a in period["addons"] if a["grant_id"] == hold["grant_id"])[
                "pending_units"
            ] += hold["units"]
        attempt["status"] = "pending_reconciliation"
        attempt["pending_reason"] = reason
        self._write(db, "periods", period["id"], period)
        self._write(db, "attempts", attempt["attempt_id"], attempt)
        return attempt

    def pending(self, attempt_id: str, fence: str, reason: str) -> dict:
        with self._transaction() as db:
            return self._pending(db, self._attempt(db, attempt_id, fence), reason)

    def release_unsent(self, attempt_id: str, fence: str) -> dict:
        with self._transaction() as db:
            attempt = self._attempt(db, attempt_id, fence)
            if attempt["status"] == "released":
                return attempt
            if attempt["status"] != "reserved":
                raise PlanAccessError(
                    "attempt_possibly_sent",
                    "A possibly accepted attempt requires provider evidence",
                )
            self._allocate(db, attempt, 0)
            attempt.update(
                status="released", release_evidence="reserved fence was never dispatched"
            )
            self._write(db, "attempts", attempt_id, attempt)
            return attempt

    def release_rejected(self, attempt_id: str, fence: str, status: int) -> dict:
        """供应商以 HTTP 错误状态明确拒绝了已发出的请求：没有生成内容，退回预占。"""
        with self._transaction() as db:
            attempt = self._attempt(db, attempt_id, fence)
            if attempt["status"] == "released":
                if "waived" in attempt and attempt["waived"]["cost_units"] is None:
                    # 换家之后对方才拒绝：确实没有生成内容，这次的成本就是 0，不再是未知。
                    attempt["waived"]["cost_units"] = 0
                    self._write(db, "attempts", attempt_id, attempt)
                return attempt
            if attempt["status"] != "dispatching":
                raise PlanAccessError(
                    "attempt_conflict", "Only a dispatched attempt can be rejected by the provider"
                )
            self._allocate(db, attempt, 0)
            attempt.update(
                status="released", release_evidence=f"provider rejected with HTTP {int(status)}"
            )
            self._write(db, "attempts", attempt_id, attempt)
            return attempt

    def waive_attempt(self, attempt_id: str, fence: str) -> dict:
        """这次提问已经转给别家：这次不收学生的点数，占用当场还回去（yu 2026-12-23 定的规则）。

        请求多半已经发到对方那里，钱可能照样要付给它：真实用量后来读到了，由 ``settle`` 记进
        ``waived.cost_units``，只算进后台的成本；一直读不到就是未知，不当成 0。
        已经结算或已经释放的不动。
        """
        with self._transaction() as db:
            attempt = self._attempt(db, attempt_id, fence)
            if attempt["status"] not in {"dispatching", "pending_reconciliation"}:
                return attempt
            self._allocate(db, attempt, 0)
            attempt.update(
                status="released",
                release_evidence="the request moved on to another provider",
                waived={"at": iso(self.clock()), "cost_units": None},
            )
            self._write(db, "attempts", attempt_id, attempt)
            return attempt

    def settle(self, attempt_id: str, fence: str, usage: dict[str, int], evidence: dict) -> dict:
        exceeded = False
        with self._transaction() as db:
            attempt = self._attempt(db, attempt_id, fence)
            if not evidence or evidence.get("estimated") or not evidence.get("reliable"):
                return self._pending(db, attempt, "reliable_final_usage_missing")
            try:
                consumed = charge_units(usage, attempt["rate"]["rates"])
            except ValueError:
                return self._pending(db, attempt, "usage_categories_invalid")
            proof = digest({"usage": usage, "evidence": evidence})
            waived = attempt.get("waived")
            if attempt["status"] == "settled" or (waived and "proof" in attempt):
                if attempt["proof"] != proof:
                    raise PlanAccessError(
                        "settlement_conflict", "The settled usage evidence changed"
                    )
                return attempt
            if attempt["status"] not in {"dispatching", "pending_reconciliation"} and not waived:
                raise PlanAccessError(
                    "settlement_invalid", "An unsent or released attempt cannot consume points"
                )
            if consumed > attempt["upper_bound_units"]:
                exceeded = True
                self._pending(db, attempt, "upper_bound_exceeded")
                db.execute(
                    "INSERT OR IGNORE INTO disabled_meters VALUES (?,?)",
                    (attempt["rate"]["meter_id"], "upper_bound_exceeded"),
                )
            elif waived:
                # 占用在换家时已经还了，这里不碰学生的点数，只留下这次的真实花费。
                waived["cost_units"] = consumed
                attempt.update(proof=proof, usage=usage, evidence=evidence)
                self._write(db, "attempts", attempt_id, attempt)
            else:
                self._allocate(db, attempt, consumed)
                attempt.update(
                    status="settled",
                    consumed_units=consumed,
                    proof=proof,
                    usage=usage,
                    evidence=evidence,
                    settled_at=iso(self.clock()),
                )
                self._write(db, "attempts", attempt_id, attempt)
        if exceeded:
            raise PlanAccessError(
                "upper_bound_exceeded", "The meter exceeded its bound; holds remain pending"
            )
        return attempt

    def audit_admin_attempt(
        self,
        identity: BillingIdentity,
        *,
        attempt_id: str,
        profile_id: str,
        model_id: str,
        meter_id: str,
        usage: dict | None,
        error: str | None,
    ):
        if not identity.is_admin:
            raise PlanAccessError("admin_required", "Maintenance audit requires an administrator")
        body = {
            "attempt_id": attempt_id,
            "account_id": identity.account_id,
            "operation_id": identity.operation_id,
            "identity": identity.to_dict(),
            "status": "maintenance",
            "profile_id": profile_id,
            "model_id": model_id,
            "meter_id": meter_id,
            "usage": usage,
            "error": error,
            "upper_bound_units": 0,
            "consumed_units": 0,
            "created_at": iso(self.clock()),
        }
        with self._transaction() as db:
            db.execute(
                "INSERT OR IGNORE INTO attempts VALUES (?,?,?,?)",
                (attempt_id, identity.account_id, identity.operation_id, json.dumps(body)),
            )

    def sweep_stale_attempts(self, older_than: float = STALE_ATTEMPT_SECONDS) -> int:
        """把崩溃遗留的占用转成待核对，让管理员看得见、处理得了。

        进程在一次调用中途没了（重启、被杀），而这次调用不属于任何回合（建议、定时任务、记忆整理），
        回合恢复就找不到它，占用会一直停在「已预占 / 已发出」：既不出现在待核对页，
        也不会自己还回去。这里把停留超过 ``older_than`` 秒的转成待核对（原因 stale_in_flight）：
        点数仍然占着，一分不扣、一分不还，只是进入管理员能处理的队列。晚到的用量仍可正常结算，
        因为待核对的尝试本来就接受最终用量。返回转了几条。
        """
        cutoff = self.clock() - older_than
        swept = 0
        with self._transaction() as db:
            rows = db.execute(
                "SELECT body FROM attempts "
                "WHERE json_extract(body, '$.status') IN ('reserved', 'dispatching')"
            ).fetchall()
            for row in rows:
                attempt = self._body(row)
                if "holds" not in attempt:  # 管理员的维护审计没有占用
                    continue
                since = attempt.get("sent_at") if attempt["status"] == "dispatching" else None
                if _instant(since or attempt["created_at"]) > cutoff:
                    continue
                before = attempt["status"]
                self._pending(db, attempt, "stale_in_flight")
                # 与回合恢复一致：所属执行还标着「进行中」就改成待核对，管理员处理完会自动结案。
                execution = db.execute(
                    "SELECT * FROM executions WHERE operation_id=?", (attempt["operation_id"],)
                ).fetchone()
                body = self._body(execution) if execution is not None else None
                if body is not None and body.get("state") == "running":
                    body["state"] = "pending_reconciliation"
                    db.execute(
                        "UPDATE executions SET body=? WHERE operation_id=?",
                        (json.dumps(body), attempt["operation_id"]),
                    )
                self._audit(
                    db,
                    f"stale:{attempt['attempt_id']}",
                    attempt["operation_id"],
                    "system",
                    {
                        "kind": "stale_attempt_pending",
                        "attempt_id": attempt["attempt_id"],
                        "account_id": attempt["account_id"],
                        "status_before": before,
                        "held_units": attempt["upper_bound_units"],
                        "older_than_seconds": older_than,
                    },
                )
                swept += 1
        return swept

    def disable_meter(self, meter_id: str, reason: str) -> None:
        with self._transaction() as db:
            db.execute("INSERT OR IGNORE INTO disabled_meters VALUES (?,?)", (meter_id, reason))

    # ---- 运营后台（openspec/changes/admin-ops-console） ----

    def _audit(self, db, key: str, operation_id: str, actor: str, body: dict) -> None:
        db.execute(
            "INSERT INTO reconciliation_audit VALUES (?,?,?,?)",
            (
                digest({"key": key}),
                operation_id,
                actor,
                json.dumps(
                    {
                        **body,
                        "operation_id": operation_id,
                        "actor": actor,
                        "recorded_at": iso(self.clock()),
                    }
                ),
            ),
        )

    @staticmethod
    def _reason(reason: str) -> str:
        if not isinstance(reason, str) or not reason.strip():
            raise PlanAccessError("reason_required", "Enter the reason for this manual action")
        return reason.strip()

    def pending_attempts(self) -> list[dict]:
        with self._transaction(write=False) as db:
            rows = [
                self._body(row)
                for row in db.execute(
                    "SELECT body FROM attempts "
                    "WHERE json_extract(body, '$.status')='pending_reconciliation'"
                )
            ]
        rows.sort(key=lambda a: a.get("created_at") or "")
        return public_units(
            [
                {
                    "attempt_id": a["attempt_id"],
                    "operation_id": a["operation_id"],
                    "account_id": a["account_id"],
                    "profile_id": a["rate"]["profile_id"],
                    "model_id": a["rate"]["model_id"],
                    "meter_id": a["rate"]["meter_id"],
                    "reason": a.get("pending_reason"),
                    "upper_bound_units": a["upper_bound_units"],
                    "created_at": a.get("created_at"),
                    "sent_at": a.get("sent_at"),
                }
                for a in rows
            ]
        )

    def resolve_pending(self, attempt_id: str, actor: str, action: str, reason: str) -> dict:
        """管理员对单条挂起尝试人工处理：按预占上限扣，或全部退回（2026-11-23 内测期放宽）。"""
        if action not in {"charge_upper_bound", "release"}:
            raise PlanAccessError("resolution_invalid", "Choose charge_upper_bound or release")
        reason = self._reason(reason)
        with self._transaction() as db:
            attempt = self._body(
                db.execute("SELECT body FROM attempts WHERE id=?", (attempt_id,)).fetchone()
            )
            if attempt is None or attempt["status"] == "maintenance":
                raise PlanAccessError("attempt_missing", "There is no such billed attempt")
            done = attempt.get("manual_resolution")
            if done:
                if done["action"] != action:
                    raise PlanAccessError(
                        "resolution_conflict", "This attempt was already resolved differently"
                    )
                return self._resolution_view(attempt)
            if attempt["status"] != "pending_reconciliation":
                raise PlanAccessError(
                    "attempt_not_pending", "Only a pending attempt can be resolved"
                )
            before = {
                "status": attempt["status"],
                "pending_reason": attempt.get("pending_reason"),
                "held_units": attempt["upper_bound_units"],
                "holds": deepcopy(attempt["holds"]),
                "snapshot": deepcopy(attempt["snapshot"]),
            }
            consumed = attempt["upper_bound_units"] if action == "charge_upper_bound" else 0
            # 与自动结算同一套分摊：原周、原包、到期归属都按 attempt 冻结的快照处理。
            self._allocate(db, attempt, consumed)
            resolution = {"action": action, "reason": reason, "actor": actor}
            resolution["resolved_at"] = iso(self.clock())
            attempt["manual_resolution"] = resolution
            attempt["consumed_units"] = consumed
            if consumed:
                # 有 proof 后，之后迟到的回执若金额不同会报冲突，不会二次扣点。
                attempt.update(
                    status="settled", proof=digest(resolution), settled_at=resolution["resolved_at"]
                )
            else:
                attempt.update(status="released", release_evidence=f"manual release: {reason}")
            self._write(db, "attempts", attempt_id, attempt)
            self._audit(
                db,
                f"resolve:{attempt_id}",
                attempt["operation_id"],
                actor,
                {
                    "kind": "manual_resolution",
                    "attempt_id": attempt_id,
                    "account_id": attempt["account_id"],
                    "action": action,
                    "reason": reason,
                    "before": before,
                    "after": {"status": attempt["status"], "consumed_units": consumed},
                },
            )
            self._close_execution(db, attempt["operation_id"])
            return self._resolution_view(attempt)

    @staticmethod
    def _resolution_view(attempt: dict) -> dict:
        return public_units(
            {
                key: attempt.get(key)
                for key in (
                    "attempt_id",
                    "operation_id",
                    "status",
                    "consumed_units",
                    "manual_resolution",
                )
            }
        )

    def disabled_meter_list(self) -> list[dict]:
        with self._transaction(write=False) as db:
            return [
                {"meter_id": row["meter_id"], "reason": row["reason"]}
                for row in db.execute("SELECT * FROM disabled_meters ORDER BY meter_id")
            ]

    def restore_meter(self, meter_id: str, actor: str, reason: str) -> dict:
        reason = self._reason(reason)
        with self._transaction() as db:
            row = db.execute(
                "SELECT reason FROM disabled_meters WHERE meter_id=?", (meter_id,)
            ).fetchone()
            if row is None:
                # 已恢复过：重复提交直接返回，不再写审计。
                return {"meter_id": meter_id, "restored": False}
            db.execute("DELETE FROM disabled_meters WHERE meter_id=?", (meter_id,))
            self._audit(
                db,
                f"restore:{meter_id}:{uuid4().hex}",
                f"meter:{meter_id}",
                actor,
                {
                    "kind": "meter_restored",
                    "meter_id": meter_id,
                    "disabled_reason": row["reason"],
                    "reason": reason,
                },
            )
            return {"meter_id": meter_id, "restored": True}

    def _billed_attempts(self, since: str | None, until: str | None) -> list[dict]:
        # shortcut: 没有时间索引，每次扫一遍 attempts，在库里先按开始时间筛掉大半再取出来
        # （4 万次调用取最近 60 天约 0.3 秒）；量再大就改成带索引的列。
        start = _instant(since) if since else None
        end = _instant(until) if until else None
        with self._transaction(write=False) as db:
            rows = db.execute(
                "SELECT body FROM attempts WHERE json_extract(body, '$.created_at') >= ?",
                ("" if start is None else iso(start),),
            ).fetchall()
        # 解析放在事务外面：读着的时候学生的调用记不了账，要等它读完。
        result = []
        for a in map(self._body, rows):
            if a.get("status") == "maintenance" or "rate" not in a:
                continue
            at = _instant(a["created_at"])
            if (start is None or at >= start) and (end is None or at < end):
                result.append(a)
        return result

    @staticmethod
    def _usage_row(a: dict) -> dict:
        consumed = a.get("consumed_units") or 0
        # 换家时放弃的那次不收学生点数，但对方可能照样收钱：成本按它自己的真实用量算，没读到就是未知。
        spent = a["waived"]["cost_units"] if "waived" in a else consumed
        provenance = a["rate"].get("provenance", {})
        rate_source = provenance.get("source") or {}
        ppc = provenance.get("points_per_cny")
        # 对方报的用量分成互不重叠的几类；没有最终用量（待核对、人工处理、换家后没读到）就是 None。
        usage = a.get("usage")
        cached = usage.get("cache_read", 0) if usage else None
        cost = None
        if a["status"] in {"settled", "released"} and spent is not None:
            if spent == 0:
                cost = Decimal(0)
            elif ppc and str(ppc).isdigit() and int(ppc) > 0:
                cost = Decimal(spent) / (Decimal(int(ppc)) * POINT_SCALE)
        return {
            "attempt_id": a["attempt_id"],
            "operation_id": a["operation_id"],
            "account_id": a["account_id"],
            "profile_id": a["rate"]["profile_id"],
            "model_id": a["rate"]["model_id"],
            # 套餐里冻结的叫法：``label`` 一直等于编号，对方的模型名才认得出是哪个。
            "model_label": (rate_source.get("supplier_model") or a["rate"].get("label") or ""),
            "meter_id": a["rate"]["meter_id"],
            "status": a["status"],
            "input_tokens": usage.get("input", 0) + cached + usage.get("cache_write", 0)
            if usage
            else None,
            "cached_tokens": cached,
            "output_tokens": usage.get("output", 0) + usage.get("reasoning", 0) if usage else None,
            "upper_bound_units": a["upper_bound_units"],
            "consumed_units": consumed,
            "cost": cost,
            "created_at": a.get("created_at"),
            "settled_at": a.get("settled_at"),
            "pending_reason": a.get("pending_reason"),
            "manual_action": (a.get("manual_resolution") or {}).get("action"),
            "waived": "waived" in a,
        }

    def usage_summary(self, since: str | None, until: str | None, group_by: str) -> dict:
        """按学生/模型/中转站汇总；成本只在每条已结算尝试都有换算时才给出，否则为 None（未知）。

        ``input_tokens`` 包含命中缓存的 ``cached_tokens``；三个 token 数只加读到最终用量的那些次，
        一次都没读到是 None（未知）。
        ``waived`` 是换家时放弃、没收学生点数的次数（也算在 ``released`` 里），读到用量的计入成本；
        ``waived_unknown`` 是其中不知道花了多少的，没有计入。
        """
        field = {"account": "account_id", "model": "model_id", "relay": "profile_id"}.get(group_by)
        if field is None:
            raise PlanAccessError("usage_query_invalid", "Group by account, model or relay")

        def empty():
            return {
                "calls": 0,
                "settled": 0,
                "released": 0,
                "pending": 0,
                "running": 0,
                "waived": 0,
                "waived_unknown": 0,
                "input_tokens": None,
                "cached_tokens": None,
                "output_tokens": None,
                "consumed_units": 0,
                "cost": Decimal(0),
            }

        groups: dict[str, dict] = {}
        named: dict[str, dict] = {}
        total = empty()
        for row in map(self._usage_row, self._billed_attempts(since, until)):
            if group_by != "account":
                # 给后台换成名字用的；同一组里取最近一次的。
                known = {"profile_id": row["profile_id"]}
                if group_by == "model":
                    known |= {"model_id": row["model_id"], "model_label": row["model_label"]}
                named[row[field]] = known
            for bucket in (groups.setdefault(row[field], empty()), total):
                bucket["calls"] += 1
                status = row["status"]
                key = {"pending_reconciliation": "pending", "settled": "settled"}.get(status)
                bucket[key or ("released" if status == "released" else "running")] += 1
                bucket["consumed_units"] += row["consumed_units"]
                for key in ("input_tokens", "cached_tokens", "output_tokens"):
                    if row[key] is not None:
                        bucket[key] = (bucket[key] or 0) + row[key]
                if row["waived"]:
                    bucket["waived"] += 1
                    bucket["waived_unknown"] += row["cost"] is None
                if status == "settled" or (row["waived"] and row["cost"] is not None):
                    bucket["cost"] = (
                        None
                        if bucket["cost"] is None or row["cost"] is None
                        else bucket["cost"] + row["cost"]
                    )

        def public(bucket):
            cost = bucket.pop("cost")
            return {**public_units(bucket), "cost_cny": _cny(cost)}

        return {
            "group_by": group_by,
            "currency": "CNY",
            "total": public(total),
            "groups": sorted(
                (
                    {"key": key, **named.get(key, {}), **public(value)}
                    for key, value in groups.items()
                ),
                key=lambda g: -int(g["consumed_units"]),
            ),
        }

    def call_log(self, since: float) -> list[dict]:
        """``since``（时间戳）以来学生的每一次模型调用，从早到晚，给后台的「数据总览」用。

        每行和 ``usage_attempts`` 一样（``cost`` 是 ``Decimal`` 元，``None`` 是未知）；
        管理员自己的调用不计费、没有价格，不在里面。
        """
        rows = [self._usage_row(a) for a in self._billed_attempts(iso(since), None)]
        rows.sort(key=lambda r: r["created_at"] or "")
        return rows

    def usage_attempts(
        self,
        since: str | None,
        until: str | None,
        *,
        account_id: str | None = None,
        model_id: str | None = None,
        status: str | None = None,
        offset: int = 0,
        limit: int = 50,
    ) -> dict:
        rows = [
            self._usage_row(a)
            for a in self._billed_attempts(since, until)
            if (account_id is None or a["account_id"] == account_id)
            and (model_id is None or a["rate"]["model_id"] == model_id)
            and (status is None or a["status"] == status)
        ]
        rows.sort(key=lambda r: r["created_at"] or "", reverse=True)
        page = rows[offset : offset + limit]
        return {
            "total": len(rows),
            "currency": "CNY",
            "items": [
                {
                    **public_units({k: v for k, v in r.items() if k != "cost"}),
                    "cost_cny": _cny(r["cost"]),
                }
                for r in page
            ],
        }


def _instant(value: str) -> float:
    try:
        parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
    except (AttributeError, ValueError) as exc:
        raise PlanAccessError("usage_query_invalid", "Use ISO 8601 times") from exc
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=timezone.utc)
    return parsed.timestamp()


def _cny(value: Decimal | None) -> str | None:
    """元，保留 6 位小数的字符串；None 表示未知，绝不当成 0。"""
    return None if value is None else str(value.quantize(Decimal("0.000001")))


_SWEEP_LOCK = threading.Lock()
_last_sweep = float("-inf")


def sweep_stale_attempts_if_due(*, min_interval: float = 60.0) -> int:
    """后台恢复循环每隔几秒调一次；账本清扫最多每 ``min_interval`` 秒做一次。"""
    global _last_sweep
    with _SWEEP_LOCK:
        now = time.monotonic()
        if now - _last_sweep < min_interval:
            return 0
        _last_sweep = now
    return get_plan_store().sweep_stale_attempts()


_STORES: dict[str, PlanStore] = {}
_STORES_LOCK = threading.Lock()


def get_plan_store() -> PlanStore:
    """同一路径复用同一个 PlanStore：建表脚本与权限检查只在首次执行，
    不再每次调用都在写锁里重跑一遍。账本文件被删掉时会自动重建。"""
    from deeptutor.multi_user import paths

    path = Path(paths.SYSTEM_ROOT) / "plans.sqlite3"
    key = str(path.resolve())
    with _STORES_LOCK:
        store = _STORES.get(key)
        if store is None or not store.path.exists():
            store = _STORES[key] = PlanStore(path)
        return store
