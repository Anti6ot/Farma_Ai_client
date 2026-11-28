# 🤖 Farma AI Client

Локальный AI-сервис для [Farma Trading Bot](https://t.me/Farma6itBot).![](image.png) Запускается **у вас на компьютере** и принимает решения с помощью **вашей собственной модели** через [Ollama](https://ollama.com).

Это клиентская версия — здесь нет ключей оператора (DeepSeek/Groq). Все решения принимает ваша локальная модель, токены списываются только с вашей машины.

---

## Как это работает

```text
Farma Trading Bot (Telegram)
     │  POST /api/analyze  или  /api/monitor
     │  (по Cloudflare Tunnel / Tailscale / вашему HTTPS-домену)
     ▼
Farma AI Client (ваш ПК, порт 3001)
     │
     ▼
Ollama (ваш ПК, порт 11434) — qwen2.5:7b и др.
     │
     ▼
JSON-ответ → обратно в бота
```

Бот общается с сервисом по контракту:
- `POST /api/analyze` → `{ action: BUY|SELL|HOLD, confidence, reason, riskLevel }`.
- `POST /api/monitor` → `{ action: HOLD|CLOSE|TRAIL|ADJUST_TP, confidence, reason, newSl, newTp }`.

---

## Требования

- **Node.js 18+**.
- [Ollama](https://ollama.com) и хотя бы одна модель (`ollama pull qwen2.5:7b`).
- (для доступа из бота) Cloudflare Tunnel, Tailscale или свой домен.

---

## Быстрый старт

```bash
# 1. Запустить модель
ollama serve
ollama pull qwen2.5:7b

# 2. Установить сервис
cd Farma_Ai_client
npm install
cp .env.example .env
nano .env               # укажите OLLAMA_MODEL под вашу модель

# 3. Собрать и запустить
npm run build
node dist/server.js     # или: pm2 start dist/server.js --name farma-ai
```

Проверка:

```bash
curl http://localhost:3001/health
# → {"status":"ok","ollama":"connected","model":"qwen2.5:7b",...}
```

---

## Подключение к Telegram-боту

1. Откройте сервис наружу через Cloudflare Tunnel:
   ```bash
   cloudflared tunnel --url http://localhost:3001
   # → https://random-name.trycloudflare.com
   ```
2. В Telegram-боте:
   ```
   /aimode local
   /setai https://random-name.trycloudflare.com
   ```

Готово — теперь решения принимает ваша модель.

---

## Подключение через Tailscale (рекомендуется)

Tailscale — частная зашифрованная сеть (WireGuard). Провайдеры режут её реже, чем Cloudflare, поэтому для связки «VPS-бот ↔ ваш ПК» это надёжнее.

1. Установите и включите Tailscale: https://tailscale.com/download
   ```bash
   tailscale up
   tailscale ip -4        # → ваш IP, например 100.101.23.45
   ```
2. В `.env` привяжите сервис ТОЛЬКО к Tailscale и задайте токен:
   ```bash
   HOST=100.101.23.45
   AI_API_TOKEN=случайная_строка_32_символа
   ```
3. Перезапустите сервис. Теперь он доступен только через Tailscale.
4. Проверьте с VPS (где работает бот):
   ```bash
   curl http://100.101.23.45:3001/health
   ```
5. В Telegram-боте:
   ```text
   /aimode local
   /setai http://100.101.23.45:3001 случайная_строка_32_символа
   ```

> 🔒 Почему это безопасно для сервера оператора: бот делает ИСХОДЯЩЕЕ подключение к вашему ПК, ваш сервис слушает только Tailscale-интерфейс (не интернет), а все `/api/*` закрыты `AI_API_TOKEN`. Обратно к VPS вы не подключаетесь.

---

## ⚙️ Переменные окружения (`.env`)

Шаблон — в [`.env.example`](./.env.example).

| Переменная | Описание | По умолчанию |
|---|---|---|
| `PORT` / `HOST` | Порт и адрес сервера | `3001` / `0.0.0.0` |
| `OLLAMA_ENDPOINT` | Адрес Ollama | `http://localhost:11434` |
| `OLLAMA_MODEL` | Модель Ollama | `qwen2.5:7b` |
| `AI_API_TOKEN` | Bearer-токен (защита `/api/*`) | — |
| `AI_TIMEOUT` | Таймаут запроса к модели, мс | `60000` |
| `AI_CACHE_TTL` | TTL кэша одинаковых ответов, сек | `180` |

---

## Endpoints

| Метод | Путь | Описание |
|---|---|---|
| `GET` | `/health` | Статус Ollama |
| `GET` | `/models` | Список моделей Ollama |
| `GET` | `/metrics` | Метрики (запросы, кэш, время) |
| `POST` | `/api/analyze` | Анализ рынка |
| `POST` | `/api/monitor` | Мониторинг открытой позиции |
| `POST` | `/api/full-analysis` | Техника + настроения |
| `POST` | `/api/sentiment` | Анализ настроений по новостям |

---

## Безопасность

Если задан `AI_API_TOKEN`, все `/api/*` требуют заголовок:

```http
Authorization: Bearer <AI_API_TOKEN>
```

`/health`, `/metrics`, `/models` остаются открытыми (только для проверок, секретов не отдают).

Рекомендации:

- При доступе из сети (Tailscale/Cloudflare) **обязательно** задайте `AI_API_TOKEN`.
- Для максимальной защиты привяжите сервис только к Tailscale-интерфейсу: `HOST=100.x.x.x`.
- ⚠️ Никогда не открывайте Ollama (`11434`) напрямую в интернет — у него нет авторизации. Наружу должен смотреть только этот сервис (`3001`).

---

## Подробная инструкция

Пошаговая установка (включая постоянный домен и частые ошибки) — в [INIT.md](./INIT.md).

---

## 📝 Лицензия

**Проприетарное ПО — все права защищены** (All rights reserved). Распространяется только по разрешению автора.
