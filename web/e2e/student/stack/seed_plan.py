"""创建端到端测试用的学生套餐模板，并把模板编号打印成一行 JSON。

用法：``python seed_plan.py``，``DEEPTUTOR_HOME`` 要和后端一致。每个学生的开通由测试自己
通过管理员接口 ``POST /api/plans/actions`` 完成（和管理员在后台点「开通」一样）。

套餐里只有模拟中转站这一个模型，价格取近似真实的数字（未缓存输入 2、输出 8、缓存命中 0.04
元每百万 token），额度远大于一次请求的预占（约 0.19 点），测试不会因为额度用完而失败。
价格版本、换算率、套餐模板的创建走真实的 ``PlanStore``，与管理员在后台点出来的一致；这里借用
``tests/services/plans/conftest.py`` 里的 ``make_priced_payload`` 把一份「元」的意图转换成正式提交。
"""

from __future__ import annotations

import json
from pathlib import Path
import sys

REPO_ROOT = Path(__file__).resolve().parents[4]
for path in (REPO_ROOT, Path(__file__).resolve().parent):
    if str(path) not in sys.path:
        sys.path.insert(0, str(path))

from backend import MODEL_ID, PROFILE_ID, allow_loopback_meter_endpoint  # noqa: E402

ACTOR = "e2e-seed"
TEMPLATE_OPERATION = "e2e-student-plan"


def main() -> None:
    allow_loopback_meter_endpoint()

    from deeptutor.services.plans.store import get_plan_store
    from tests.services.plans.conftest import make_priced_payload

    store = get_plan_store()
    payload = {
        "operation_id": TEMPLATE_OPERATION,
        "kind": "plan",
        "name": "E2E 学生套餐",
        "enabled": True,
        "level": 1,
        "total_points": "1000",
        "weekly_points": "500",
        "grant_points": None,
        "duration_days": 30,
        "models": [
            {
                "profile_id": PROFILE_ID,
                "model_id": MODEL_ID,
                "meter_id": f"relay_chat_v1:{PROFILE_ID}:{MODEL_ID}",
                "rates": {"input": "2", "output": "8", "cache_read": "0.04"},
            }
        ],
        "price": None,
        "currency": "CNY",
    }
    template = store.save_template(ACTOR, make_priced_payload(store, ACTOR, payload))
    print(json.dumps({"template_id": template["template_id"], "version": template["version"]}))


if __name__ == "__main__":
    main()
