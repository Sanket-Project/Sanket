import pytest


def test_an_offline_snapshot_cannot_publish_a_tenant_artifact(tmp_path, capsys):
    from sanket_ml.training.train_tenant_hybrid import main

    source = tmp_path / "offline.parquet"
    with pytest.raises(SystemExit, match="2"):
        main(["--panel", str(source), "--publish", "--report", str(tmp_path / "report.json")])
    assert "Publishing requires a tenant database source" in capsys.readouterr().err
