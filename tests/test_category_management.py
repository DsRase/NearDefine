from collections import Counter
import io
from uuid import uuid4

import boto3
from fastapi.testclient import TestClient
from moto import mock_aws
from PIL import Image

from app import create_app


@mock_aws
def test_category_management_moves_cards_and_preserves_history_and_images(tmp_path):
    s3 = boto3.client("s3", region_name="us-east-1")
    path = tmp_path / "cards.sqlite"
    def app():
        return create_app(path, s3, "category-test", seed=False)

    with TestClient(app()) as http:
        original = http.get("/api/categories").json()
        assert [c["id"] for c in original] == [
            "ielts", "basic", "advanced", "household", "work", "study",
            "hobbies", "nature", "medicine", "programming",
        ]
        image = io.BytesIO()
        Image.new("RGB", (4, 4), "red").save(image, "PNG")
        png = image.getvalue()
        response = http.post("/api/cards", data={"front": "img", "back": "desc", "category": "ielts"},
                             files={"image": ("img.png", png, "image/png")})
        assert response.status_code == 201 and response.json()["category"] == "ielts"
        old = response.json()
        unassigned = http.post("/api/cards", data={"front": "no category", "back": "desc"}).json()
        assert unassigned["category"] is None
        invalid = http.post("/api/cards", data={"front": "invalid", "back": "desc", "category": "missing"},
                            files={"image": ("img.png", png, "image/png")})
        assert invalid.status_code == 422
        assert s3.list_objects_v2(Bucket="category-test")["KeyCount"] == 1
        run = {"id": str(uuid4()), "answers": [{"card_id": old["id"], "known": True}]}
        assert http.post("/api/runs", json=run).status_code == 201

        def create(name, ids):
            return http.post("/api/categories", json={"name": name, "card_ids": ids})

        for reserved in (" БЕЗ КАТЕГОРИИ", "все КАРТОЧКИ ", "  ", "x" * 81):
            assert create(reserved, []).status_code == 422
        assert create(" iElTs ", []).status_code == 409
        assert create(" Atomic ", [old["id"], uuid4().hex]).status_code == 422
        assert http.get("/api/categories").json() == original
        assert next(c for c in http.get("/api/cards").json() if c["id"] == old["id"]) == old

        created = create("  Личный набор  ", [old["id"], unassigned["id"]])
        assert created.status_code == 201
        created = created.json()
        assert created["name"] == "Личный набор"
        assert http.get("/api/categories").json() == [*original, created]
        cards = http.get("/api/cards").json()
        assert {c["id"] for c in cards} == {old["id"], unassigned["id"]}
        assert all(c["category"] == created["id"] for c in cards)
        empty = create("Пустая", []).json()
        assert http.get("/api/categories").json()[-1] == empty
        assert http.delete(f'/api/categories/{created["id"]}').status_code == 204
        assert http.delete(f'/api/categories/{created["id"]}').status_code == 404
        assert http.delete("/api/categories/ielts").status_code == 204

    with TestClient(app()) as http:
        assert http.get("/api/categories").json() == [*original[1:], empty]
        cards = {c["id"]: c for c in http.get("/api/cards").json()}
        assert cards == {old["id"]: dict(old, category=None), unassigned["id"]: unassigned}
        assert http.get(old["image_url"]).content == png
        assert http.post("/api/runs", json=run).status_code == 201
        assert http.get("/api/stats").json()["total_runs"] == 1


@mock_aws
def test_deleted_builtin_category_is_not_recreated_by_delayed_vocabulary_seed(tmp_path):
    s3 = boto3.client("s3", region_name="us-east-1")
    path = tmp_path / "cards.sqlite"
    with TestClient(create_app(path, s3, "category-test", seed=False)) as http:
        assert http.delete("/api/categories/ielts").status_code == 204
    with TestClient(create_app(path, s3, "category-test", seed=True)) as http:
        assert "ielts" not in {category["id"] for category in http.get("/api/categories").json()}
        counts = Counter(card["category"] for card in http.get("/api/cards").json())
        assert sum(counts.values()) == 490 and counts[None] == 150

