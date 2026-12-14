"""学生版端到端测试用的后端启动器。

做两件事，然后像平常一样启动后端：

1. 在测试专用的运行目录（``DEEPTUTOR_HOME``）里写好模型目录：一个指向本机模拟中转站的
   ``mock`` 配置，模型 ``mock-flash``（支持看图、关闭思考、声明上下文 64000）。
2. 把计量器的「只认 https」检查放宽到回环地址。真实部署里这条检查必须留着，所以只在这个测试
   进程里替换，且只放过 ``http://127.0.0.1``。

学生套餐在账号建好之后由 ``seed_plan.py`` 开通。不要在生产环境运行：它会改写目录里的模型配置。
"""

from __future__ import annotations

import os
from pathlib import Path
import sys
from urllib.parse import urlsplit

REPO_ROOT = Path(__file__).resolve().parents[4]
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))

RELAY_URL = os.environ.get("MOCK_RELAY_URL", "http://127.0.0.1:9100/v1")
PROFILE_ID = "mock"
MODEL_ID = "mock-flash"
CONTEXT_WINDOW = 64000


def write_catalog() -> None:
    """模型目录里只放一个指向模拟中转站的配置，并设为默认。"""
    from deeptutor.services.config.model_catalog import get_model_catalog_service

    catalog = {
        "version": 1,
        "services": {
            "llm": {
                "active_profile_id": PROFILE_ID,
                "active_model_id": MODEL_ID,
                "profiles": [
                    {
                        "id": PROFILE_ID,
                        "name": "Mock relay",
                        "binding": "custom",
                        "base_url": RELAY_URL,
                        "api_key": "sk-mock-not-a-real-key",
                        "api_version": "",
                        "extra_headers": {},
                        "models": [
                            {
                                "id": MODEL_ID,
                                "name": "Mock Flash",
                                "model": MODEL_ID,
                                "context_window": str(CONTEXT_WINDOW),
                                "reasoning_effort": "none",
                                "capabilities": {"vision": True},
                            }
                        ],
                    }
                ],
            },
            "embedding": {"active_profile_id": None, "active_model_id": None, "profiles": []},
            "search": {"active_profile_id": None, "profiles": []},
        },
    }
    get_model_catalog_service().save(catalog)


def allow_loopback_meter_endpoint() -> None:
    """计量器只认 https 的中转站；本机模拟站是 http，只在这个进程里放过 127.0.0.1。"""
    from deeptutor.services.llm import metrics

    original = metrics._validate_endpoint

    def validate(endpoint: str, backend: str) -> None:
        parsed = urlsplit(endpoint or "")
        if parsed.scheme == "http" and parsed.hostname == "127.0.0.1":
            return
        original(endpoint, backend)

    metrics._validate_endpoint = validate


def main() -> None:
    os.environ.setdefault("AUTH_ENABLED", "true")
    write_catalog()
    allow_loopback_meter_endpoint()

    from deeptutor.api.run_server import main as run

    run()


if __name__ == "__main__":
    main()
