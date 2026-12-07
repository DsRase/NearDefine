import sqlite3
from uuid import uuid4

import boto3
from fastapi.testclient import TestClient
from moto import mock_aws

from app import create_app


@mock_aws
def test_card_scores_migrate_and_count_each_adaptive_attempt(tmp_path):
    s3 = boto3.client("s3", region_name="us-east-1")
    path = tmp_path / "adaptive.sqlite"

    def app():
        return create_app(path, s3, "test-adaptive", seed=False)

    def answer(card_id, known):
        return {"card_id": card_id, "known": known}

    with TestClient(app()) as http:
        cards = [
            http.post("/api/cards", data={"front": f"word {i}", "back": "definition"}).json()["id"]
            for i in range(6)
        ]
        a, b, c, d, e, unrated = cards
        old_run = {"id": str(uuid4()), "answers": [answer(a, True)]}
        assert http.post("/api/runs", json=old_run).status_code == 201

    # Simulate the prior schema while retaining the prior table rows.
    with sqlite3.connect(path) as db:
        db.execute("DROP VIEW card_attempts")
        db.execute("DROP TABLE retry_answers")

    with TestClient(app()) as http:
        assert http.get("/api/card-scores").json() == [{"card_id": a, "known": 1, "total": 1}]
        assert http.post("/api/runs", json={**old_run, "retries": []}).status_code == 201
        initial = [answer(a, False), answer(b, False), answer(c, True), answer(d, True), answer(e, False)]
        retries = [answer(a, False), answer(b, True), answer(a, False), answer(a, True)]
        payload = {"id": str(uuid4()), "answers": initial, "retries": retries}
        for invalid in (
            [answer(unrated, True)], [answer(c, False)],
            [answer(a, True), answer(a, False)], [answer(a, True), answer(a, True)],
        ):
            assert http.post("/api/runs", json={**payload, "retries": invalid}).status_code == 422
        assert http.get("/api/stats").json()["total_runs"] == 1
        assert http.get("/api/card-scores").json() == [{"card_id": a, "known": 1, "total": 1}]
        response = http.post("/api/runs", json=payload)
        assert response.status_code == 201 and response.json() == {"total": 5, "known": 2, "unknown": 3}
        assert http.post("/api/runs", json=payload).status_code == 201
        reordered = [retries[1], retries[0], *retries[2:]]
        assert http.post("/api/runs", json={**payload, "retries": reordered}).status_code == 409
        assert http.post("/api/runs", json={**payload, "retries": retries[:-1]}).status_code == 409
        scores = {x["card_id"]: (x["known"], x["total"]) for x in http.get("/api/card-scores").json()}
        assert scores == {a: (2, 5), b: (1, 2), c: (1, 1), d: (1, 1), e: (0, 1)}
        stats = http.get("/api/stats").json()
        assert stats["total_runs"] == 2 and stats["above_half"] == stats["below_half"] == 1
        assert stats["last_run"] == response.json()
        assert stats["top_known"][0] == {"front": "word 0", "count": 2, "success_rate": 40.0}
        assert stats["top_unknown"][0] == {"front": "word 0", "count": 3, "success_rate": 40.0}

    with TestClient(app()) as http:
        assert http.post("/api/runs", json=payload).status_code == 201
        assert http.delete(f"/api/cards/{a}").status_code == 204
        assert a not in {x["card_id"] for x in http.get("/api/card-scores").json()}
        stats = http.get("/api/stats").json()
        assert stats["total_runs"] == 2 and stats["last_run"] == response.json()
        assert stats["top_known"] == stats["top_unknown"] == []

