import io
import json
import os
import sqlite3
from contextlib import asynccontextmanager, contextmanager
from pathlib import Path
from typing import Annotated
from uuid import UUID, uuid4, uuid5

import boto3
from botocore.config import Config
from botocore.exceptions import BotoCoreError, ClientError
from fastapi import FastAPI, File, Form, HTTPException, Request, Response, UploadFile
from fastapi.responses import JSONResponse
from PIL import Image, UnidentifiedImageError
from pydantic import BaseModel, Field, StrictBool
from starlette.middleware.trustedhost import TrustedHostMiddleware
from starlette.staticfiles import StaticFiles

LIMIT = 5 * 1024 * 1024
FORMATS = {"PNG": "image/png", "JPEG": "image/jpeg"}
IELTS_SEED_ID = "ielts-100-v1"
IELTS_NAMESPACE = UUID("5f569694-d577-411a-ba04-56e3b2bdbe90")
VOCAB_SEED_ID = "vocab-expansion-v1"
VOCAB_NAMESPACE = UUID("6ee54a43-127b-49da-b9cf-97ca6e684e19")
VOCAB_BATCHES = (
    ("ielts", 50), ("basic", 100), ("advanced", 100), ("household", 20),
    ("work", 20), ("study", 20), ("hobbies", 20), ("nature", 20),
    ("medicine", 20), ("programming", 20),
)
BUILT_IN_CATEGORIES = (
    ("ielts", "IELTS"), ("basic", "Базовые слова"), ("advanced", "Продвинутые слова (B2–C1)"),
    ("household", "Быт"), ("work", "Работа"), ("study", "Учёба"),
    ("hobbies", "Хобби"), ("nature", "Природа"), ("medicine", "Медицина"),
    ("programming", "Программирование"),
)
RESERVED_CATEGORY_NAMES = {"без категории", "все карточки"}
ROOT = Path(__file__).parent


class Category(BaseModel):
    id: str
    name: str


class NewCategory(BaseModel):
    name: str
    card_ids: list[Annotated[str, Field(pattern=r"^[a-f0-9]{32}$")]]


class Card(BaseModel):
    id: str
    front: str
    back: str
    image_url: str | None
    category: str | None


@contextmanager
def database(path: Path):
    db = sqlite3.connect(path)
    db.row_factory = sqlite3.Row
    try:
        with db:
            yield db
    finally:
        db.close()


def public(row) -> Card:
    return Card(id=row["id"], front=row["front"], back=row["back"],
                image_url=f'/api/cards/{row["id"]}/image' if row["image_key"] else None,
                category=row["category"])


def inspect_image(data: bytes) -> str:
    if len(data) > LIMIT:
        raise HTTPException(413, "Максимальный размер картинки: 5 МБ.")
    try:
        with Image.open(io.BytesIO(data)) as img:
            kind = FORMATS.get(img.format)
            if not kind or img.width * img.height > 16_000_000:
                raise ValueError()
            img.verify()
    except (UnidentifiedImageError, OSError, ValueError, Image.DecompressionBombError):
        raise HTTPException(422, "Загрузи PNG, JPG или JPEG до 16 мегапикселей.")
    return kind


class Answer(BaseModel):
    card_id: Annotated[str, Field(pattern=r"^[a-f0-9]{32}$")]
    known: StrictBool


class CompletedRun(BaseModel):
    id: UUID
    answers: Annotated[list[Answer], Field(min_length=1)]
    retries: list[Answer] = Field(default_factory=list)


class CardScore(BaseModel):
    card_id: str
    known: int
    total: int


class RunSummary(BaseModel):
    total: int
    known: int
    unknown: int


class RankedCard(BaseModel):
    front: str
    count: int
    success_rate: float


class Statistics(BaseModel):
    total_runs: int
    above_half: int
    below_half: int
    at_half: int
    last_run: RunSummary | None
    top_known: list[RankedCard]
    top_unknown: list[RankedCard]


def load_seed_cards(path, count):
    cards = json.loads(path.read_text(encoding="utf-8"))
    if len(cards) != count:
        raise ValueError(f"{path.name} must contain {count} entries.")
    return cards


def seed_seen(db, key):
    return db.execute("SELECT 1 FROM seeds WHERE id=?", (key,)).fetchone() is not None


def migrate(db, seed):
    db.execute("BEGIN IMMEDIATE")
    db.execute("CREATE TABLE IF NOT EXISTS cards (seq INTEGER PRIMARY KEY, id TEXT UNIQUE NOT NULL, "
               "front TEXT NOT NULL, back TEXT NOT NULL, image_key TEXT UNIQUE, category TEXT)")
    added_category = not any(row["name"] == "category" for row in db.execute("PRAGMA table_info(cards)"))
    if added_category:
        db.execute("ALTER TABLE cards ADD COLUMN category TEXT")
    db.execute("CREATE TABLE IF NOT EXISTS runs (seq INTEGER PRIMARY KEY, id TEXT UNIQUE NOT NULL, "
               "total INTEGER NOT NULL CHECK(total > 0), known INTEGER NOT NULL CHECK(known BETWEEN 0 AND total))")
    # Keep historical answers after cards are deleted; the dashboard joins current cards for rankings.
    db.execute("CREATE TABLE IF NOT EXISTS answers (run_id TEXT NOT NULL, card_id TEXT NOT NULL, "
               "known INTEGER NOT NULL CHECK(known IN (0, 1)), PRIMARY KEY(run_id, card_id))")
    db.execute("CREATE INDEX IF NOT EXISTS answers_card ON answers(card_id)")
    db.execute("CREATE TABLE IF NOT EXISTS retry_answers (run_id TEXT NOT NULL, seq INTEGER NOT NULL, "
               "card_id TEXT NOT NULL, known INTEGER NOT NULL CHECK(known IN (0, 1)), PRIMARY KEY(run_id, seq))")
    db.execute("CREATE INDEX IF NOT EXISTS retry_answers_card ON retry_answers(card_id)")
    db.execute("CREATE VIEW IF NOT EXISTS card_attempts AS SELECT card_id, known FROM answers "
               "UNION ALL SELECT card_id, known FROM retry_answers")
    db.execute("CREATE TABLE IF NOT EXISTS seeds (id TEXT PRIMARY KEY)")
    if db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='categories'").fetchone() is None:
        db.execute("CREATE TABLE categories (seq INTEGER PRIMARY KEY, id TEXT UNIQUE NOT NULL, "
                   "name TEXT NOT NULL, name_key TEXT UNIQUE NOT NULL)")
        db.executemany("INSERT INTO categories(id, name, name_key) VALUES (?, ?, ?)", (
            (slug, name, name.casefold()) for slug, name in BUILT_IN_CATEGORIES
        ))
    db.execute("CREATE INDEX IF NOT EXISTS cards_category ON cards(category)")
    available = {row["id"] for row in db.execute("SELECT id FROM categories")}
    ielts_category = "ielts" if "ielts" in available else None
    original_seeded = seed_seen(db, IELTS_SEED_ID)
    if added_category and original_seeded:
        cards = load_seed_cards(ROOT / "ielts100.json", 100)
        # Match the original IDs, never the displayed text or any custom duplicates.
        db.executemany("UPDATE cards SET category=? WHERE id=?", (
            (ielts_category, uuid5(IELTS_NAMESPACE, card["front"]).hex) for card in cards
        ))
    if seed and not original_seeded:
        cards = load_seed_cards(ROOT / "ielts100.json", 100)
        db.executemany("INSERT INTO cards(id, front, back, category) VALUES (?, ?, ?, ?)", (
            (uuid5(IELTS_NAMESPACE, card["front"]).hex, card["front"], card["back"], ielts_category)
            for card in reversed(cards)
        ))
        db.execute("INSERT INTO seeds(id) VALUES (?)", (IELTS_SEED_ID,))
    if seed and not seed_seen(db, VOCAB_SEED_ID):
        for category, count in VOCAB_BATCHES:
            cards = load_seed_cards(ROOT / "vocab" / f"{category}{count}.json", count)
            db.executemany("INSERT INTO cards(id, front, back, category) VALUES (?, ?, ?, ?)", (
                (uuid5(VOCAB_NAMESPACE, f'{category}:{card["front"]}').hex, card["front"], card["back"],
                 category if category in available else None)
                for card in reversed(cards)
            ))
        db.execute("INSERT INTO seeds(id) VALUES (?)", (VOCAB_SEED_ID,))


def run_summary(total, known):
    return RunSummary(total=total, known=known, unknown=total-known)


def ranking(db, known):
    return [RankedCard(**dict(row)) for row in db.execute(
        "SELECT cards.front, SUM(card_attempts.known=?) AS count, "
        "100.0 * SUM(card_attempts.known) / COUNT(*) AS success_rate "
        "FROM card_attempts JOIN cards ON cards.id=card_attempts.card_id GROUP BY cards.id "
        "HAVING count > 0 ORDER BY count DESC, cards.front COLLATE NOCASE, cards.id LIMIT 5",
        (known,)
    )]


def create_app(db_path=None, s3=None, bucket=None, *, seed=None):
    if seed is None:
        seed = os.getenv("NEARDEFINE_SEED_IELTS", "1") != "0"
    path = Path(db_path or os.getenv("NEARDEFINE_DB", "data/cards.sqlite3"))
    bucket = bucket or os.getenv("S3_BUCKET", "neardefine")
    if s3 is None:
        s3 = boto3.client("s3", endpoint_url=os.getenv("S3_ENDPOINT", "http://127.0.0.1:9000"),
                          region_name=os.getenv("AWS_DEFAULT_REGION", "us-east-1"),
                          aws_access_key_id=os.getenv("AWS_ACCESS_KEY_ID", "neardefine-local"),
                          aws_secret_access_key=os.getenv("AWS_SECRET_ACCESS_KEY", "local-dev-password"),
                          config=Config(connect_timeout=3, read_timeout=5, retries={"max_attempts": 2}))

    @asynccontextmanager
    async def lifespan(_app):
        path.parent.mkdir(parents=True, exist_ok=True)
        with database(path) as db:
            migrate(db, seed)
        try:
            s3.head_bucket(Bucket=bucket)
        except ClientError as error:
            if error.response["Error"]["Code"] not in {"404", "NoSuchBucket", "NotFound"}:
                raise
            s3.create_bucket(Bucket=bucket)
        yield

    app = FastAPI(title="NearDefine", version="0.1.0", lifespan=lifespan)
    app.add_middleware(TrustedHostMiddleware, allowed_hosts=["localhost", "127.0.0.1", "testserver"])

    @app.middleware("http")
    async def local_writes(request: Request, call_next):
        if request.method in {"POST", "DELETE"}:
            origin = request.headers.get("origin")
            expected = f'{request.url.scheme}://{request.headers.get("host")}'
            if origin is not None and origin != expected:
                return JSONResponse({"detail": "Cross-origin write denied."}, status_code=403)
            length = request.headers.get("content-length")
            if request.method == "POST":
                if length is None or not length.isdecimal():
                    return JSONResponse({"detail": "Content-Length is required."}, status_code=411)
                if int(length) > LIMIT + 65536:
                    return JSONResponse({"detail": "Request is too large."}, status_code=413)
        return await call_next(request)

    @app.get("/api/health")
    def health():
        return {"status": "ok"}

    @app.get("/api/card-scores", response_model=list[CardScore])
    def card_scores():
        with database(path) as db:
            return [CardScore(**dict(row)) for row in db.execute(
                "SELECT cards.id AS card_id, SUM(card_attempts.known) AS known, COUNT(*) AS total "
                "FROM card_attempts JOIN cards ON cards.id=card_attempts.card_id GROUP BY cards.id ORDER BY cards.id"
            )]

    @app.post("/api/runs", response_model=RunSummary, status_code=201)
    def save_run(run: CompletedRun):
        run_id = run.id.hex
        answers = {a.card_id: a.known for a in run.answers}
        if len(answers) != len(run.answers):
            raise HTTPException(422, "Each card can be scored only once per run.")
        retries = [(answer.card_id, answer.known) for answer in run.retries]
        retryable = {card_id for card_id, known in answers.items() if not known}
        for card_id, known in retries:
            if card_id not in retryable:
                raise HTTPException(422, "Retry only cards marked unknown on the first pass, until marked known.")
            if known:
                retryable.remove(card_id)
        summary = run_summary(len(answers), sum(answers.values()))
        with database(path) as db:
            db.execute("BEGIN IMMEDIATE")
            if db.execute("SELECT 1 FROM runs WHERE id=?", (run_id,)).fetchone():
                saved = dict(db.execute("SELECT card_id, known FROM answers WHERE run_id=?", (run_id,)))
                saved_retries = [tuple(row) for row in db.execute(
                    "SELECT card_id, known FROM retry_answers WHERE run_id=? ORDER BY seq", (run_id,)
                )]
                if saved != answers or saved_retries != retries:
                    raise HTTPException(409, "This run ID already has different answers.")
                return summary
            db.execute("INSERT INTO runs(id, total, known) VALUES (?, ?, ?)",
                       (run_id, summary.total, summary.known))
            db.executemany("INSERT INTO answers(run_id, card_id, known) VALUES (?, ?, ?)",
                           ((run_id, card_id, known) for card_id, known in answers.items()))
            db.executemany("INSERT INTO retry_answers(run_id, seq, card_id, known) VALUES (?, ?, ?, ?)",
                           ((run_id, seq, card_id, known) for seq, (card_id, known) in enumerate(retries)))
        return summary

    @app.get("/api/stats", response_model=Statistics)
    def statistics():
        with database(path) as db:
            db.execute("BEGIN")
            totals = db.execute(
                "SELECT COUNT(*) AS total_runs, COUNT(CASE WHEN known*2 > total THEN 1 END) AS above_half, "
                "COUNT(CASE WHEN known*2 < total THEN 1 END) AS below_half, "
                "COUNT(CASE WHEN known*2 = total THEN 1 END) AS at_half FROM runs"
            ).fetchone()
            last = db.execute("SELECT total, known FROM runs ORDER BY seq DESC LIMIT 1").fetchone()
            enough = db.execute(
                "SELECT COUNT(DISTINCT card_id) FROM card_attempts JOIN cards ON cards.id=card_attempts.card_id"
            ).fetchone()[0] >= 5
            return Statistics(**dict(totals), last_run=run_summary(*last) if last else None,
                              top_known=ranking(db, True) if enough else [],
                              top_unknown=ranking(db, False) if enough else [])

    @app.get("/api/categories", response_model=list[Category])
    def list_categories():
        with database(path) as db:
            return [Category(**dict(row)) for row in db.execute("SELECT id, name FROM categories ORDER BY seq")]

    @app.post("/api/categories", response_model=Category, status_code=201)
    def create_category(request: NewCategory):
        name = request.name.strip()
        if not name or len(name) > 80 or name.casefold() in RESERVED_CATEGORY_NAMES:
            raise HTTPException(422, "Введи название категории от 1 до 80 символов, не используя зарезервированные названия.")
        key = name.casefold()
        category_id = uuid4().hex
        card_ids = dict.fromkeys(request.card_ids)
        with database(path) as db:
            db.execute("BEGIN IMMEDIATE")
            if db.execute("SELECT 1 FROM categories WHERE name_key=?", (key,)).fetchone():
                raise HTTPException(409, "Категория с таким названием уже есть.")
            db.execute("INSERT INTO categories(id, name, name_key) VALUES (?, ?, ?)", (category_id, name, key))
            for card_id in card_ids:
                updated = db.execute("UPDATE cards SET category=? WHERE id=?", (category_id, card_id))
                if not updated.rowcount:
                    raise HTTPException(422, "Одной из выбранных карточек уже нет. Обнови список.")
        return Category(id=category_id, name=name)

    @app.delete("/api/categories/{category_id}", status_code=204)
    def delete_category(category_id: str):
        with database(path) as db:
            db.execute("BEGIN IMMEDIATE")
            removed = db.execute("DELETE FROM categories WHERE id=?", (category_id,))
            if not removed.rowcount:
                raise HTTPException(404, "Категория не найдена.")
            db.execute("UPDATE cards SET category=NULL WHERE category=?", (category_id,))
        return Response(status_code=204)

    @app.get("/api/cards", response_model=list[Card])
    def list_cards():
        with database(path) as db:
            return [public(row) for row in db.execute("SELECT * FROM cards ORDER BY seq DESC")]

    @app.post("/api/cards", response_model=Card, status_code=201,
              summary="Add a card using multipart form fields")
    def add_card(front: Annotated[str, Form(min_length=1, max_length=4000)],
                 back: Annotated[str, Form(min_length=1, max_length=4000)],
                 image: Annotated[UploadFile | None, File()] = None,
                 category: Annotated[str | None, Form(max_length=100)] = None):
        if not front.strip() or not back.strip():
            raise HTTPException(422, "Both faces must contain text.")
        id_ = uuid4().hex
        key = None
        did_upload = False
        if image is not None:
            data = image.file.read(LIMIT + 1)
            media = inspect_image(data)
            key = f"cards/{id_}"
        try:
            with database(path) as db:
                db.execute("BEGIN IMMEDIATE")
                if category is not None and not db.execute("SELECT 1 FROM categories WHERE id=?", (category,)).fetchone():
                    raise HTTPException(422, "Категория не найдена.")
                db.execute("INSERT INTO cards(id, front, back, image_key, category) VALUES (?, ?, ?, ?, ?)",
                           (id_, front, back, key, category))
                if key:
                    try:
                        s3.put_object(Bucket=bucket, Key=key, Body=data, ContentType=media)
                        did_upload = True
                    except (ClientError, BotoCoreError):
                        raise HTTPException(503, "Image storage is unavailable.")
        except sqlite3.Error:
            if did_upload:
                try:
                    s3.delete_object(Bucket=bucket, Key=key)
                except (ClientError, BotoCoreError):
                    pass
            raise
        return public({"id": id_, "front": front, "back": back, "image_key": key, "category": category})

    @app.get("/api/cards/{card_id}/image", response_class=Response)
    def get_image(card_id: str):
        with database(path) as db:
            row = db.execute("SELECT image_key FROM cards WHERE id=?", (card_id,)).fetchone()
        if not row or not row["image_key"]:
            raise HTTPException(404, "Image not found.")
        try:
            obj = s3.get_object(Bucket=bucket, Key=row["image_key"])
            with obj["Body"] as body:
                data = body.read()
        except (ClientError, BotoCoreError):
            raise HTTPException(503, "Image storage is unavailable.")
        return Response(data, media_type=obj["ContentType"],
                        headers={"Cache-Control": "no-store", "X-Content-Type-Options": "nosniff"})

    @app.delete("/api/cards/{card_id}", status_code=204)
    def delete_card(card_id: str):
        with database(path) as db:
            db.execute("BEGIN IMMEDIATE")
            row = db.execute("SELECT image_key FROM cards WHERE id=?", (card_id,)).fetchone()
            if not row:
                raise HTTPException(404, "Card not found.")
            db.execute("DELETE FROM cards WHERE id=?", (card_id,))
            if row["image_key"]:
                try:
                    s3.delete_object(Bucket=bucket, Key=row["image_key"])
                except (ClientError, BotoCoreError):
                    raise HTTPException(503, "Could not delete the image; card was kept.")
        return Response(status_code=204)

    dist = Path(__file__).parent / "web" / "dist"
    if dist.is_dir():
        app.mount("/", StaticFiles(directory=dist, html=True), name="web")
    return app
