"""价格草稿不改任何费率，所以不能让早先存好的套餐模板失效；只有新的「已就绪」版本才会。"""

from __future__ import annotations

import pytest

from deeptutor.services.plans.access import PlanAccessError
from tests.services.plans.conftest import make_priced_payload
from tests.services.plans.test_pricing import (
    activate,
    price_request,
    store_document,
    template_payload,
)

IDENTITIES = [{"profile_id": "p", "model_id": "m"}]


def pricier_document(price: str = "9") -> dict:
    document = store_document()
    for row in document["entries"][0]["pricing"]["categories"].values():
        if row["status"] == "priced":
            row["price_cny"] = price
    return document


def save_draft(store, operation: str) -> dict:
    return store.save_price_version(
        "admin", price_request(store, operation, pricier_document(), save_as="draft")
    )


def rates_of(store, reference: dict) -> dict:
    return store.rates_preview({**reference, "models": IDENTITIES})


def test_a_draft_saved_after_the_template_does_not_block_activation(plan_store):
    payload = make_priced_payload(plan_store, "admin", template_payload())
    saved = plan_store.save_template("admin", payload)
    before = rates_of(plan_store, payload["pricing_ref"])
    assert before["blockers"] == []

    for index in range(2):  # 草稿存几个都一样
        draft = save_draft(plan_store, f"draft-{index}")
        assert draft["status"] == "draft"
    assert plan_store.pricing_state()["price_revision"] == 3

    after = rates_of(plan_store, payload["pricing_ref"])
    assert after["models"] == before["models"]
    assert after["rate_preview_digest"] == before["rate_preview_digest"]
    opened = activate(plan_store, saved)["snapshot"]
    assert opened["plan"] is not None
    # 学生拿到的仍是草稿之前那一版价格（0.123456 / 0.010001 / 0.200000，1 元 1 点）。
    rates = plan_store.model_rate("student", "p", "m")["rates"]
    assert (rates["input"], rates["cache_read"], rates["output"]) == (123456, 10001, 200000)


def test_a_template_saved_after_a_draft_is_accepted(plan_store):
    payload = make_priced_payload(plan_store, "admin", template_payload())
    draft = save_draft(plan_store, "draft")
    # 存模板时页面看到的最新修订已经是草稿的修订号：也只认就绪版本。
    reference = {**payload["pricing_ref"], "expected_price_revision": draft["revision"]}
    preview = rates_of(plan_store, reference)
    assert preview["blockers"] == [] and preview["models"]
    saved = plan_store.save_template(
        "admin",
        {
            **payload,
            "operation_id": "after-draft",
            "pricing_ref": {**reference, "rate_preview_digest": preview["rate_preview_digest"]},
        },
    )
    assert activate(plan_store, saved, "open-after-draft")["snapshot"]["plan"] is not None


def test_the_old_template_still_saves_again_after_a_draft(plan_store):
    payload = make_priced_payload(plan_store, "admin", template_payload())
    save_draft(plan_store, "draft")
    saved = plan_store.save_template("admin", {**payload, "operation_id": "again"})
    assert saved["pricing_ref"]["expected_price_revision"] == 1


def test_a_new_ready_price_still_refuses_the_older_template(plan_store):
    payload = make_priced_payload(plan_store, "admin", template_payload())
    saved = plan_store.save_template("admin", payload)
    save_draft(plan_store, "draft")
    plan_store.save_price_version(
        "admin", price_request(plan_store, "ready-2", pricier_document("2"), save_as="ready")
    )
    with pytest.raises(PlanAccessError) as refused:
        activate(plan_store, saved)
    assert refused.value.code == "pricing_conflict"
    with pytest.raises(PlanAccessError) as preview:
        rates_of(plan_store, payload["pricing_ref"])
    assert preview.value.code == "pricing_conflict"


@pytest.mark.parametrize("revision", [0, -1, 4, 99, True, "1", 1.0, None])
def test_a_revision_outside_the_ready_version_and_its_drafts_is_refused(plan_store, revision):
    payload = make_priced_payload(plan_store, "admin", template_payload())
    save_draft(plan_store, "draft-a")
    save_draft(plan_store, "draft-b")  # 修订 1 就绪，2、3 是草稿
    reference = {**payload["pricing_ref"], "expected_price_revision": revision}
    with pytest.raises(PlanAccessError) as refused:
        rates_of(plan_store, reference)
    assert refused.value.code == "pricing_conflict"


@pytest.mark.parametrize("revision", [1, 2, 3])
def test_every_revision_from_the_ready_version_to_the_latest_draft_is_accepted(
    plan_store, revision
):
    payload = make_priced_payload(plan_store, "admin", template_payload())
    save_draft(plan_store, "draft-a")
    save_draft(plan_store, "draft-b")
    reference = {**payload["pricing_ref"], "expected_price_revision": revision}
    assert rates_of(plan_store, reference)["blockers"] == []
