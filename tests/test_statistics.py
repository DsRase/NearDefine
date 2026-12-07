import io
import json
import re
import sqlite3
from collections import Counter
from pathlib import Path
from uuid import uuid4, uuid5

import boto3
from fastapi.testclient import TestClient
from moto import mock_aws
from pytest import approx
from PIL import Image

from app import IELTS_NAMESPACE, IELTS_SEED_ID, VOCAB_SEED_ID, create_app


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
        assert stats["top_known"][0] == {"front": "word 0", "count": 3, "success_rate": 100.0}
        assert stats["top_unknown"][0] == {"front": "word 2", "count": 2, "success_rate": approx(100 / 3)}
        assert next(row for row in stats["top_known"] if row["front"] == "word 2")["success_rate"] == approx(100 / 3)
        assert next(row for row in stats["top_unknown"] if row["front"] == "word 4")["success_rate"] == 0.0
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
def test_fresh_database_has_all_490_seed_cards(tmp_path):
    s3 = boto3.client("s3", region_name="us-east-1")
    path = tmp_path / "fresh.sqlite"
    with TestClient(create_app(path, s3, "test-seed", seed=True)) as http:
        cards = http.get("/api/cards").json()
        assert len(cards) == len({c["id"] for c in cards}) == 490
        assert Counter(c["category"] for c in cards) == {
            "ielts": 150, "basic": 100, "advanced": 100, "household": 20, "work": 20,
            "study": 20, "hobbies": 20, "nature": 20, "medicine": 20, "programming": 20,
        }
        new = http.post("/api/cards", data={"front": "My words", "back": "personal"})
        assert new.status_code == 201 and new.json()["category"] is None
        added = new.json()["id"]
    with TestClient(create_app(path, s3, "test-seed", seed=True)) as http:
        assert len(http.get("/api/cards").json()) == 491
        assert next(c for c in http.get("/api/cards").json() if c["id"] == added)["category"] is None


@mock_aws
def test_expansion_preserves_original_seed_history_and_deleted_cards(tmp_path):
    s3 = boto3.client("s3", region_name="us-east-1")
    bucket = "test-upgrade"
    s3.create_bucket(Bucket=bucket)
    png_file = io.BytesIO()
    Image.new("RGB", (4, 4), "red").save(png_file, "PNG")
    png = png_file.getvalue()
    s3.put_object(Bucket=bucket, Key="cards/original-image", Body=png, ContentType="image/png")
    path = tmp_path / "old.sqlite"
    original = json.loads((Path(__file__).parents[1] / "ielts100.json").read_text(encoding="utf-8"))
    retained, removed = (uuid5(IELTS_NAMESPACE, c["front"]).hex for c in original[:2])
    custom, run_id = uuid4().hex, uuid4().hex
    # The old installer already recorded its seed; only one of its original cards remains.
    with sqlite3.connect(path) as db:
        db.execute("CREATE TABLE cards (seq INTEGER PRIMARY KEY, id TEXT UNIQUE NOT NULL, "
                   "front TEXT NOT NULL, back TEXT NOT NULL, image_key TEXT UNIQUE)")
        db.execute("CREATE TABLE seeds (id TEXT PRIMARY KEY)")
        db.execute("INSERT INTO seeds(id) VALUES (?)", (IELTS_SEED_ID,))
        db.execute("CREATE TABLE runs (seq INTEGER PRIMARY KEY, id TEXT UNIQUE NOT NULL, "
                   "total INTEGER NOT NULL CHECK(total > 0), known INTEGER NOT NULL CHECK(known BETWEEN 0 AND total))")
        db.execute("CREATE TABLE answers (run_id TEXT NOT NULL, card_id TEXT NOT NULL, "
                   "known INTEGER NOT NULL CHECK(known IN (0, 1)), PRIMARY KEY(run_id, card_id))")
        db.execute("INSERT INTO cards(id, front, back) VALUES (?, ?, ?)",
                   (retained, original[0]["front"], original[0]["back"]))
        db.execute("INSERT INTO cards(id, front, back, image_key) VALUES (?, ?, ?, ?)",
                   (custom, original[0]["front"], "User definition", "cards/original-image"))
        db.execute("INSERT INTO runs(id, total, known) VALUES (?, 3, 2)", (run_id,))
        db.executemany("INSERT INTO answers(run_id, card_id, known) VALUES (?, ?, ?)",
                       ((run_id, retained, 1), (run_id, removed, 0), (run_id, custom, 1)))

    def check_history(http):
        stats = http.get("/api/stats").json()
        assert stats["total_runs"] == stats["above_half"] == 1
        assert stats["last_run"] == {"total": 3, "known": 2, "unknown": 1}

    # Disabling the seed does not add either batch or prevent the non-inserting schema migration.
    with TestClient(create_app(path, s3, bucket, seed=False)) as http:
        cards = {c["id"]: c for c in http.get("/api/cards").json()}
        assert set(cards) == {retained, custom}
        assert cards[retained]["category"] == "ielts"
        assert cards[custom]["category"] is None
        check_history(http)

    with TestClient(create_app(path, s3, bucket, seed=True)) as http:
        cards = {c["id"]: c for c in http.get("/api/cards").json()}
        assert len(cards) == 392 and removed not in cards
        assert cards[retained]["back"] == original[0]["back"]
        assert cards[custom]["category"] is None and cards[custom]["back"] == "User definition"
        assert http.get(cards[custom]["image_url"]).content == png
        check_history(http)
        extra = next(c["id"] for c in cards.values() if c["category"] == "basic")
        for card_id in (retained, extra):
            assert http.delete(f"/api/cards/{card_id}").status_code == 204

    with TestClient(create_app(path, s3, bucket, seed=True)) as http:
        cards = {c["id"]: c for c in http.get("/api/cards").json()}
        assert len(cards) == 390
        assert not {retained, removed, extra} & cards.keys()
        assert cards[custom]["category"] is None
        assert http.get(cards[custom]["image_url"]).content == png
        check_history(http)
    with sqlite3.connect(path) as db:
        assert {r[0] for r in db.execute("SELECT id FROM seeds")} == {IELTS_SEED_ID, VOCAB_SEED_ID}
        assert db.execute("SELECT COUNT(*) FROM answers WHERE run_id=?", (run_id,)).fetchone()[0] == 3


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
