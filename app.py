import io
import os
import sqlite3
from contextlib import asynccontextmanager, contextmanager
from pathlib import Path
from typing import Annotated
from uuid import uuid4

import boto3
from botocore.config import Config
from botocore.exceptions import BotoCoreError, ClientError
from fastapi import FastAPI, File, Form, HTTPException, Request, Response, UploadFile
from fastapi.responses import JSONResponse
from PIL import Image, UnidentifiedImageError
from pydantic import BaseModel
from starlette.middleware.trustedhost import TrustedHostMiddleware
from starlette.staticfiles import StaticFiles

LIMIT = 5 * 1024 * 1024
FORMATS = {"PNG": "image/png", "JPEG": "image/jpeg", "WEBP": "image/webp"}


class Card(BaseModel):
    id: str
    front: str
    back: str
    image_url: str | None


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
                image_url=f'/api/cards/{row["id"]}/image' if row["image_key"] else None)


def inspect_image(data: bytes) -> str:
    if len(data) > LIMIT:
        raise HTTPException(413, "Maximum image size is 5 MB.")
    try:
        with Image.open(io.BytesIO(data)) as img:
            kind = FORMATS.get(img.format)
            if not kind or img.width * img.height > 16_000_000:
                raise ValueError()
            img.verify()
    except (UnidentifiedImageError, OSError, ValueError, Image.DecompressionBombError):
        raise HTTPException(422, "Use a valid PNG, JPEG or WebP up to 16 megapixels.")
    return kind


def create_app(db_path=None, s3=None, bucket=None):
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
            db.execute("CREATE TABLE IF NOT EXISTS cards (seq INTEGER PRIMARY KEY, id TEXT UNIQUE NOT NULL, "
                       "front TEXT NOT NULL, back TEXT NOT NULL, image_key TEXT UNIQUE)")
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

    @app.get("/api/cards", response_model=list[Card])
    def list_cards():
        with database(path) as db:
            return [public(row) for row in db.execute("SELECT * FROM cards ORDER BY seq DESC")]

    @app.post("/api/cards", response_model=Card, status_code=201,
              summary="Add a card using multipart form fields")
    def add_card(front: Annotated[str, Form(min_length=1, max_length=4000)],
                 back: Annotated[str, Form(min_length=1, max_length=4000)],
                 image: Annotated[UploadFile | None, File()] = None):
        if not front.strip() or not back.strip():
            raise HTTPException(422, "Both faces must contain text.")
        id_ = uuid4().hex
        key = None
        if image is not None:
            data = image.file.read(LIMIT + 1)
            media = inspect_image(data)
            key = f"cards/{id_}"
            try:
                s3.put_object(Bucket=bucket, Key=key, Body=data, ContentType=media)
            except (ClientError, BotoCoreError):
                raise HTTPException(503, "Image storage is unavailable.")
        try:
            with database(path) as db:
                db.execute("INSERT INTO cards(id, front, back, image_key) VALUES (?, ?, ?, ?)",
                           (id_, front, back, key))
        except sqlite3.Error:
            if key:
                try:
                    s3.delete_object(Bucket=bucket, Key=key)
                except (ClientError, BotoCoreError):
                    pass
            raise
        return public({"id": id_, "front": front, "back": back, "image_key": key})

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
