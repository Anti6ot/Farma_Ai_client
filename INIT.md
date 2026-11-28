# 🚀 INIT — пошаговая установка Farma AI Client

Инструкция для клиента: развернуть AI-сервис у себя, подключить свою модель и связать с Telegram-ботом.

---

## 1. Требования

- **Node.js 18+** (рекомендуется 20/22). Проверка: `node -v`.
- [Ollama](https://ollama.com) — установлен и запущен.
- PM2 (опционально, для автозапуска): `npm i -g pm2`.
- `cloudflared` (опционально, если используете Cloudflare): https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/
- [Tailscale](https://tailscale.com/download) (рекомендуется — надёжнее Cloudflare).

---

## 2. Установка модели

```bash
ollama serve                    # запустить Ollama (если ещё не запущен)
ollama pull qwen2.5:7b          # скачать модель
ollama list                     # убедиться, что модель появилась
```

Проверить Ollama напрямую:

```bash
curl http://localhost:11434/api/tags
```

---

## 3. Установка сервиса

```bash
cd Farma_Ai_client
npm install
cp .env.example .env
nano .env
```

Минимальный `.env`:

```bash
OLLAMA_MODEL=qwen2.5:7b
```

Если модель другая — укажите её имя из `ollama list`.

---

## 4. Сборка и запуск

```bash
npm run build                   # компиляция TypeScript → dist/
node dist/server.js             # быстрый запуск (в консоли)
```

Или через PM2 (рекомендуется):

```bash
pm2 start dist/server.js --name farma-ai
pm2 save
pm2 startup                     # автозапуск после перезагрузки
```

---

## 5. Проверка

```bash
curl http://localhost:3001/health
```

Должно быть:

```json
{"status":"ok","ollama":"connected","model":"qwen2.5:7b",...}
```

Если `ollama: disconnected` — см. раздел «Частые ошибки».

---

## 6. Открыть наружу (Cloudflare Tunnel)

Чтобы Telegram-бот мог достучаться до вашего ПК, нужен публичный HTTPS-адрес.

### Быстрый временный URL

```bash
cloudflared tunnel --url http://localhost:3001
# → https://random-name.trycloudflare.com
```

### Постоянный домен

```bash
cloudflared tunnel login
cloudflared tunnel create farma-ai
cloudflared tunnel route dns farma-ai ai.ваш-домен.com
cloudflared tunnel run farma-ai
```

Подробнее: https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/get-started/

---

## 7. Подключение через Tailscale (рекомендуется)

Tailscale надёжнее Cloudflare: провайдеры режут WireGuard реже. При этом сервис слушает ТОЛЬКО Tailscale-интерфейс — не интернет и не локальную сеть.

1. Установите и включите Tailscale:
   ```bash
   tailscale up
   tailscale ip -4          # → ваш IP, например 100.101.23.45
   ```
2. В `.env` задайте привязку только к Tailscale и токен:
   ```bash
   HOST=100.101.23.45
   AI_API_TOKEN=случайная_строка_32_символа
   ```
   Токен можно сгенерировать: `openssl rand -hex 32`.
3. Перезапустите сервис:
   ```bash
   pm2 restart farma-ai
   ```
4. Проверьте с VPS (где работает бот):
   ```bash
   curl http://100.101.23.45:3001/health
   ```

> 🔒 Безопасность сервера оператора: бот делает ИСХОДЯЩЕЕ подключение к вашему ПК, вы к VPS не подключаетесь. Ваш сервис привязан только к Tailscale-интерфейсу, а `/api/*` закрыты токеном.

---

## 8. Подключить в Telegram-боте

В чате с торговым ботом:

```
/aimode local
```

Затем, в зависимости от способа доступа:

**Cloudflare:**
```
/setai https://ваш-домен [токен]
```

**Tailscale:**
```
/setai http://100.101.23.45:3001 ваш_токен
```

Бот проверит `GET /health` и, если всё ок, начнёт присылать запросы на ваш сервис.

---

## 9. Частые ошибки

| Симптом | Причина / решение |
|---|---|
| `ollama: disconnected` | Ollama не запущен, либо `OLLAMA_ENDPOINT` неверный. Проверьте `curl http://localhost:11434/api/tags` |
| Модель не отвечает | `OLLAMA_MODEL` не совпадает с тем, что в `ollama list` |
| `/api/*` возвращает 401 | Задан `AI_API_TOKEN`, но бот шлёт без `Authorization: Bearer ...`. Передайте токен в `/setai` |
| Бот не может подключиться (Cloudflare) | Проверьте, что Cloudflare Tunnel запущен и отдаёт `https://...`, а не `http://` |
| Бот не может подключиться (Tailscale) | Проверьте с VPS `curl http://<tailscale-ip>:3001/health` и что в `.env` задан `HOST=<tailscale-ip>` |
| `Endpoint not found: GET /api/tags` | Перепутан порт: `/api/tags` — это Ollama (`11434`), а не этот сервис (`3001`) |

---
