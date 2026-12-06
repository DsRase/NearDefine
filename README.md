# NearDefine

Локальные карточки для слов и терминов: свободный текст на обеих сторонах и необязательная картинка на обороте. В каждой тренировке карточки перемешиваются и показываются по одному разу, сначала лицевой стороной или сначала оборотом. Нажатие на карточку переворачивает её, а ✗ и ✓ отмечают ответ и переходят к следующей. Только завершённые прогоны попадают в статистику.

## Запуск

В корне проекта, при запущенном Docker:

```bash
docker compose up -d --build
```

Открой http://127.0.0.1:8091. Для другого порта укажи, например, `NEARDEFINE_PORT=8092 docker compose up -d --build`. Остановка: `docker compose down`. SQLite и изображения остаются в именованных томах. При первом запуске этой версии в базу один раз добавляются 100 слов для IELTS Academic. Это подборка для практики, не официальный рейтинг частотности. Удалённые стартовые карточки не восстанавливаются при перезапуске. Приложение без учётных записей, слушает только loopback; не публикуй его напрямую в интернете.

## API для агента или скрипта

OpenAPI: http://127.0.0.1:8091/docs. Создание возвращает карточку с её ID. Поля можно заполнить любым непустым текстом до 4000 символов. Картинка на обороте: PNG или JPEG (.png, .jpg и .jpeg), до 5 МБ и 16 мегапикселей. Уже загруженные WebP остаются доступны.

```bash
BASE=http://127.0.0.1:8091
curl -fsS -X POST "$BASE/api/cards" -F 'front=cache' -F 'back=Хранилище для повторного использования'
curl -fsS -X POST "$BASE/api/cards" -F 'front=webhook' -F 'back=Уведомление по HTTP' -F 'image=@diagram.png'
curl -fsS "$BASE/api/cards"
curl -fsS -X DELETE "$BASE/api/cards/ID_КАРТОЧКИ"
```

В интерфейсе нажми «Обновить», чтобы увидеть карточки, добавленные через API. При старте тренировки список загружается заново. Удаление спрашивает подтверждение и убирает карточку из будущих тренировок вместе с её изображением.

Статистика: `GET /api/stats`. Завершённый прогон: `POST /api/runs` с UUID в поле `id` и массивом `answers` из объектов `{card_id, known}`. Для повтора запроса используй тот же UUID и ответы. Результаты ровно 50% считаются отдельно от результатов выше и ниже 50%.

## Проверки

```bash
uv run --locked python -m pytest -q
(cd web && npm ci && npm test && npm run build)
openspec validate near-define-mvp --strict
openspec validate near-define-study-feedback --strict
```

Спецификации: `openspec/changes/near-define-mvp/` и `openspec/changes/near-define-study-feedback/`.

Для браузерного smoke-теста запусти отдельный пустой стек и используй установленный Google Chrome или Chromium:

```bash
NEARDEFINE_SEED_IELTS=0 NEARDEFINE_PORT=18091 docker compose -p neardefine-smoke up -d --build --wait
(cd web && CHROME_PATH=/usr/bin/google-chrome node smoke/browser.mjs)
NEARDEFINE_PORT=18091 docker compose -p neardefine-smoke down -v
```

Последняя команда удаляет только тома специально созданного тестового проекта. Хранилище для локального запуска: SeaweedFS (S3 API); оно не публикует порты на хост.
