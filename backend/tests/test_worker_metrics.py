import os
import subprocess
import sys


def test_shared_worker_metrics(tmp_path):
    env = dict(os.environ, PROMETHEUS_MULTIPROC_DIR=str(tmp_path))
    script = """
from app.core import observability as metrics
metrics.http_requests_total.labels("GET", "/test", "200", "test").inc()
metrics.http_in_flight.inc()
metrics.worker_exit()
"""
    for _ in range(2):
        subprocess.check_output([sys.executable, "-c", script], env=env)  # noqa: S603 - static test code
    result = subprocess.check_output(
        [
            sys.executable,
            "-c",
            "from app.core.observability import render_metrics; print(render_metrics().decode())",
        ],
        env=env,
        text=True,
    )
    assert 'route="/test",status="200"} 2.0' in result
    assert "sanket_http_in_flight_requests 1.0" not in result
