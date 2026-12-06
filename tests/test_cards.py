import io

import boto3
from fastapi.testclient import TestClient
from moto import mock_aws
from PIL import Image

from app import create_app


def image_bytes():
    buf = io.BytesIO()
    Image.new("RGB", (4, 4), "green").save(buf, "PNG")
    return buf.getvalue()


@mock_aws
def test_card_lifecycle(tmp_path):
    s3 = boto3.client("s3", region_name="us-east-1")
    path = tmp_path / "cards.sqlite"
    def app():
        return create_app(path, s3, "test-cards", seed=False)
    png = image_bytes()
    with TestClient(app()) as http:
        assert http.get("/api/cards").json() == []
        first = http.post("/api/cards", files={"front": (None, "слово"), "back": (None, "значение"),
                                             "image": ("a.png", png, "image/png")})
        assert first.status_code == 201, first.text
        other = http.post("/api/cards", data={"front": "front", "back": "back"}).json()
        card = first.json()
        assert http.get(card["image_url"]).content == png
        assert http.get("/openapi.json").json()["paths"]["/api/cards/{card_id}"]["delete"]
    with TestClient(app()) as http:
        assert {c["id"] for c in http.get("/api/cards").json()} == {card["id"], other["id"]}
        assert http.get(card["image_url"]).content == png
        assert http.delete(f'/api/cards/{card["id"]}').status_code == 204
        assert http.get(card["image_url"]).status_code == 404
        assert s3.list_objects_v2(Bucket="test-cards")["KeyCount"] == 0
    with TestClient(app()) as http:
        assert http.get("/api/cards").json() == [other]


@mock_aws
def test_validation_and_local_origin(tmp_path):
    s3 = boto3.client("s3", region_name="us-east-1")
    with TestClient(create_app(tmp_path / "data.sqlite", s3, "test-cards", seed=False)) as http:
        assert http.post("/api/cards", data={"front": " ", "back": "ok"}).status_code == 422
        assert http.post("/api/cards", data={"front": "ok", "back": "ok"},
                         files={"image": ("x.png", b"not an image", "image/png")}).status_code == 422
        assert http.post("/api/cards", data={"front": "ok", "back": "ok"},
                         headers={"Origin": "https://example.test"}).status_code == 403
        assert http.get("/api/cards", headers={"Host": "example.test"}).status_code == 400
        assert http.get("/api/cards").json() == []
