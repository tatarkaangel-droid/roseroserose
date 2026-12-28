# 🌹 Роза для Сабины — Telegram Mini App Bot

Лёгкий сервер без внешних зависимостей (Node.js 18+), который:
- отдаёт 3D-анимацию розы из имени (`public/index.html`) как **Telegram Mini App**;
- запускает Telegram-бота с кнопкой **«🌹 Открыть розу»** (`/start`), кнопкой меню в чате с ботом и **inline-режимом** (`@имя_бота` в любом чате с человеком);
- имеет `/health` эндпоинт и авто-пинг, чтобы бесплатный Render не «засыпал».

> ⚠️ **Важно по безопасности:** никогда не коммитьте `BOT_TOKEN` в GitHub! Указывайте его только в настройках переменных окружения (Environment Variables) на Render.

## 1. Деплой на Render (бесплатно)

1. Зайдите на [render.com](https://render.com) → **New +** → **Blueprint** (или **Web Service**).
2. Подключите этот GitHub-репозиторий.
3. Если создаёте **Web Service** вручную:
   - **Runtime:** `Node`
   - **Build Command:** `node --version`
   - **Start Command:** `npm start`
   - **Health Check Path:** `/health`
   - **Instance Type:** `Free`
4. В разделе **Environment Variables** добавьте:
   - `BOT_TOKEN` — ваш токен от `@BotFather`
   - `KEEP_ALIVE` — `true`
   - *(опционально)* `MINI_APP_LINK` — прямая ссылка вида `https://t.me/имя_бота/rose` (см. шаг 2 ниже)

`RENDER_EXTERNAL_URL` Render подставляет автоматически — бот сам включит webhook, выставит кнопку меню и настроит Mini App!

## 2. Как открывать розу прямо в чате с другим человеком

В Telegram кнопки типа `web_app` работают только в личке с самим ботом. Чтобы отправлять кнопку **в личный чат с любым человеком**:

1. Откройте `@BotFather`:
   - Включите inline-режим: `/setinline` → выберите бота → введите подсказку, например `Отправить розу`.
   - *(Рекомендуется для открытия в 1 клик без перехода в бота)* Создайте Mini App: `/newapp` → выберите бота → укажите ваш URL на Render (`https://<имя>.onrender.com`) и короткое имя, например `rose`.
2. Скопируйте полученную ссылку вида `https://t.me/ваш_бот/rose` и добавьте её на Render в переменную `MINI_APP_LINK`.
3. Теперь в любом чате наберите `@ваш_бот ` и нажмите **«🌹 Роза для Сабины»** — человеку придёт красивая кнопка, по нажатию которой сразу распустится роза!

*(Если `MINI_APP_LINK` не задан, кнопка в inline-режиме всё равно работает: она ведёт на `https://t.me/ваш_бот?start=rose`, где сразу появляется кнопка открытия розы.)*

## 3. Авто-чекер (чтобы Render не выключался)

Бесплатный Render усыпляет сервис после 15 минут без входящих HTTP-запросов. Здесь есть 3 варианта защиты:

1. **Встроенный self-ping** (уже включён): сервер сам стучится на `${RENDER_EXTERNAL_URL}/health` каждые 10 минут.
2. **GitHub Actions** (`.github/workflows/keep-alive.yml`):
   - В GitHub откройте **Settings → Secrets and variables → Actions → Variables**
   - Нажмите **New repository variable**
   - Имя: `RENDER_URL`
   - Значение: `https://<ваш-сервис>.onrender.com`
   - *(Примечание: GitHub может приостанавливать cron-workflow через 60 дней без коммитов.)*
3. **Внешний бесплатный монитор (самый надёжный вариант):**
   - [UptimeRobot](https://uptimerobot.com) или [cron-job.org](https://cron-job.org)
   - Создайте HTTP-монитор на `https://<ваш-сервис>.onrender.com/health` с интервалом **5–10 минут**.

## 4. Локальный запуск

```bash
BOT_TOKEN=ваш_токен npm start
```

Без `WEB_APP_URL` бот автоматически запустится в режиме `polling`, а анимацию можно посмотреть на `http://localhost:3000`.
