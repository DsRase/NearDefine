import io
import json
import re
import sqlite3
from pathlib import Path
from uuid import uuid4

import boto3
from fastapi.testclient import TestClient
from moto import mock_aws
from PIL import Image

from app import create_app


@mock_aws
def test_statistics_are_persistent_and_idempotent(tmp_path):
    s3 = boto3.client("s3", region_name="us-east-1")
    path = tmp_path / "cards.sqlite"

    def app():
        return create_app(path, s3, "test-runs", seed=False)

    def run(ids, known, id_=None):
        return {"id": str(id_ or uuid4()), "answers": [
            {"card_id": card_id, "known": i < known}
            for i, card_id in enumerate(ids)
        ]}

    with TestClient(app()) as http:
        assert http.get("/api/stats").json() == {
            "total_runs": 0, "above_half": 0, "below_half": 0, "at_half": 0,
            "last_run": None, "top_known": [], "top_unknown": [],
        }
        ids = [http.post("/api/cards", data={"front": f"word {i}", "back": "definition"}).json()["id"]
               for i in range(6)]
        payload = run(ids[:4], 2)
        assert http.post("/api/runs", json=payload).json() == {"total": 4, "known": 2, "unknown": 2}
        assert http.post("/api/runs", json=payload).status_code == 201
        stats = http.get("/api/stats").json()
        assert stats["total_runs"] == stats["at_half"] == 1
        assert stats["top_known"] == stats["top_unknown"] == []
        assert http.post("/api/runs", json=run(ids[:4], 1, payload["id"])).status_code == 409
        assert http.post("/api/runs", json=run([ids[0], ids[0]], 1)).status_code == 422
        assert http.post("/api/runs", json=run([], 0)).status_code == 422
        assert http.post("/api/runs", json=run(ids, 6), headers={"Origin": "https://example.test"}).status_code == 403
        assert http.post("/api/runs", json=run(ids, 4)).status_code == 201
        assert http.post("/api/runs", json=run(ids, 1)).status_code == 201
        assert http.delete(f"/api/cards/{ids[-1]}").status_code == 204

    with TestClient(app()) as http:
        stats = http.get("/api/stats").json()
        assert stats["total_runs"] == 3
        assert stats["above_half"] == stats["below_half"] == stats["at_half"] == 1
        assert stats["last_run"] == {"total": 6, "known": 1, "unknown": 5}
        assert stats["top_known"][0] == {"front": "word 0", "count": 3}
        assert stats["top_unknown"][0] == {"front": "word 2", "count": 2}
        assert all(r["front"] != "word 5" for r in stats["top_unknown"])


def test_vocabulary_content():
    cards = json.loads((Path(__file__).parents[1] / "ielts100.json").read_text(encoding="utf-8"))
    seen = set()
    for card in cards:
        word, ipa = card["front"].split(" [", 1)
        assert ipa.endswith("]") and len(ipa) > 1 and word.lower() not in seen
        seen.add(word.lower())
        definition, rest = card["back"].split("\n\nsyns:\n")
        synonyms, examples = rest.split("\n\ne.g.:\n")
        assert definition and len({line for line in synonyms.splitlines() if line.startswith("- ")}) == 3
        assert len(examples.splitlines()) == 2
        for line in examples.splitlines():
            assert line.startswith("- ")
            assert re.findall(r"\.{2,}", line.removesuffix(".")) == ["." * len(word)], (word, line)
            assert not re.search(r"\b" + re.escape(word) + r"\b", line, re.I)
    assert len(seen) == 100


@mock_aws
def test_seed_migrates_existing_database_once(tmp_path):
    s3 = boto3.client("s3", region_name="us-east-1")
    path = tmp_path / "existing.sqlite"
    # Exact original shape, without running the new migration first.
    with sqlite3.connect(path) as db:
        db.execute("CREATE TABLE cards (seq INTEGER PRIMARY KEY, id TEXT UNIQUE NOT NULL, "
                   "front TEXT NOT NULL, back TEXT NOT NULL, image_key TEXT UNIQUE)")
        db.execute("INSERT INTO cards(id, front, back) VALUES ('before', 'existing', 'keep')")
    with TestClient(create_app(path, s3, "test-seed", seed=True)) as http:
        cards = http.get("/api/cards").json()
        assert len(cards) == 101
        assert next(c for c in cards if c["id"] == "before")["back"] == "keep"
        deleted = next(c["id"] for c in cards if c["id"] != "before")
        assert http.delete(f"/api/cards/{deleted}").status_code == 204
    with TestClient(create_app(path, s3, "test-seed", seed=True)) as http:
        ids = {c["id"] for c in http.get("/api/cards").json()}
        assert len(ids) == 100 and deleted not in ids and "before" in ids


@mock_aws
def test_only_png_jpg_jpeg_for_new_uploads(tmp_path):
    s3 = boto3.client("s3", region_name="us-east-1")
    with TestClient(create_app(tmp_path / "cards.sqlite", s3, "test-images", seed=False)) as http:
        for name, fmt, mime, status in (
            ("pic.jpg", "JPEG", "image/jpeg", 201),
            ("pic.jpeg", "JPEG", "image/jpeg", 201),
            ("pic.png", "PNG", "image/png", 201),
            ("pic.webp", "WEBP", "image/webp", 422),
            ("pic.png", "WEBP", "image/png", 422),
        ):
            buf = io.BytesIO()
            Image.new("RGB", (4, 4), "red").save(buf, fmt)
            r = http.post("/api/cards", data={"front": "cat", "back": "animal"},
                          files={"image": (name, buf.getvalue(), mime)})
            assert r.status_code == status, r.text
            if status == 201:
                assert http.get(r.json()["image_url"]).content == buf.getvalue()
