"""读数和「停在哪一行」：在跑测试的这台机器上真的读。"""

from __future__ import annotations

import threading
import time

from deeptutor.services.server_load import probe as probe_module
from deeptutor.services.server_load.probe import Probe, same_process_alive, this_process
from deeptutor.services.server_load.stacks import busy_stack, own_line


def test_a_reading_knows_this_process_and_stays_within_bounds(tmp_path):
    probe = Probe(tmp_path)
    probe.read()
    until = time.monotonic() + 0.4
    while time.monotonic() < until:
        sum(range(1000))
    reading = probe.read()

    assert 0.4 <= reading.seconds < 5
    assert reading.cpu is not None and 0 <= reading.cpu <= 100
    assert reading.backend_cpu and reading.backend_cpu > 0  # 刚才一直在算
    assert reading.memory_used and reading.memory_total
    assert 0 < reading.memory_used <= reading.memory_total
    assert reading.backend_memory and reading.backend_memory > 10 * 1024**2
    assert reading.app_memory and reading.app_memory >= reading.backend_memory
    assert reading.disk_total and reading.disk_free and reading.threads
    assert any(program.ours and program.name == "backend" for program in reading.programs)


def test_a_command_line_never_gets_into_the_names(tmp_path):
    import subprocess
    import sys

    child = subprocess.Popen([sys.executable, "-c", "import time; time.sleep(30)  # topsecret"])
    try:
        probe = Probe(tmp_path)
        probe.read()
        [label] = [name for (pid, _born), name in probe._labels.items() if pid == child.pid]
        assert "topsecret" not in label
        assert "topsecret" not in repr(probe._programs(1.0))
    finally:
        child.kill()
        child.wait()


def test_a_machine_without_some_numbers_still_gives_the_rest(tmp_path, monkeypatch):
    """老内核没有排队时间，读不到就是空，不是 0。"""
    monkeypatch.setattr(probe_module, "_PRESSURE", tmp_path / "none")
    monkeypatch.setattr(probe_module, "_CGROUP", tmp_path / "none")
    probe = Probe(tmp_path)
    probe.read()
    reading = probe.read()
    assert reading.wait_cpu is reading.wait_memory is reading.wait_disk is reading.oom_kills is None
    assert reading.cpu is not None and reading.memory_total


def test_a_container_limit_counts_as_the_whole_machine(tmp_path, monkeypatch):
    limit = 256 * 1024**2
    monkeypatch.setattr(probe_module.memory_probe, "_cgroup_limit", lambda: (limit, limit // 2))
    reading = Probe(tmp_path).read()
    assert reading.memory_total == limit


def test_the_file_cache_does_not_fill_an_old_style_container(tmp_path, monkeypatch):
    limit = 1024**3
    (tmp_path / "memory").mkdir()
    (tmp_path / "memory" / "memory.stat").write_text(f"cache 1\ntotal_inactive_file {limit // 2}\n")
    monkeypatch.setattr(probe_module, "_CGROUP", tmp_path)
    monkeypatch.setattr(probe_module.memory_probe, "_cgroup_limit", lambda: (limit, limit))
    assert Probe(tmp_path).read().memory_used == limit // 2


def test_a_reused_process_number_is_not_the_same_process():
    pid, born = this_process()
    assert same_process_alive(pid, born)
    assert not same_process_alive(pid, born - 3600)
    assert not same_process_alive(2**22 + 1, born)


def test_a_stack_names_files_and_lines_and_nothing_else():
    ready, done = threading.Event(), threading.Event()

    def stuck_here(private: str) -> None:
        ready.set()
        done.wait(10)

    thread = threading.Thread(target=stuck_here, args=("学生的名字",))
    thread.start()
    try:
        assert ready.wait(5)
        time.sleep(0.05)
        frames = busy_stack(thread.ident or 0)
    finally:
        done.set()
        thread.join()
    assert any("test_probe.py:" in frame and frame.endswith("stuck_here") for frame in frames)
    assert "学生的名字" not in repr(frames)
    assert (
        own_line(["asyncio/x.py:3 run", "deeptutor/a.py:9 save", "json/a.py:1 f"])
        == "deeptutor/a.py:9 save"
    )
    # 请求进来时一路都是中间件的 __call__，那不是该看的地方。
    passing = ["deeptutor/services/workspace/activity.py:75 __call__", "fastapi/routing.py:9 app"]
    assert own_line(passing) is None
    assert own_line(["deeptutor/a.py:9 save", *passing]) == "deeptutor/a.py:9 save"
