# Ближе всех

Playable-прототип викторины в духе Triviador: игра с ботами, соло-режим и заготовка мультиплеера через Telegram Mini App.

## Что уже есть

- Vite + React + TypeScript.
- Express + Socket.IO backend для комнат с друзьями.
- Каждый правильный ответ в завоевании даёт ход в очереди захвата.
- Последняя свободная сота разыгрывается сразу между всеми участниками. За 20 секунд нужно дать ближайший числовой ответ. При равной ошибке выигрывает более ранний ответ. Если никто не ответил, раунд повторяется.
- Счёт равен количеству занятых сот × 100. Захват чужой соты переносит 100 очков от защитника к атакующему. Защита и ответы сами по себе счёт не меняют.
- В битвах за занятые соты равная ошибка по-прежнему приводит к повторной дуэли.
- При равенстве очков у лидеров они разыгрывают победу без изменения счёта. Сначала идёт вопрос с вариантами, затем числовые до единственного победителя. При общей ошибке продолжают все, при равном лучшем результате — только разделившие его игроки.
- Экран раскрытия и финальные результаты с повтором партии.

## Команды

```bash
npm run dev
npm run server
npm run build
npm run lint
npm test
```

Для локального теста мультиплеера без Telegram:

```bash
ALLOW_DEV_AUTH=true npm run server
npm run dev
```

Открой три вкладки:

- `http://127.0.0.1:5173/?devUser=Host`
- `http://127.0.0.1:5173/?devUser=Alex`
- `http://127.0.0.1:5173/?devUser=Marina`

## Деплой Backend

Для реального Telegram нужны публичные HTTPS URL для frontend и backend. Локальный `127.0.0.1` виден только на твоем компьютере и не работает с телефона внутри Telegram.

Backend подготовлен для Render Blueprint через `deploy/render.yaml`. Production-команда запуска — `npm run server:start`; она поднимает Express + Socket.IO сервер и отвечает на `/health`.

Порядок на Render:

1. Создай Web Service или Blueprint из GitHub repo `TeacherTop/Tactic_Quiz`.
2. Если создаёшь вручную, укажи:
   - build command: `npm ci`;
   - start command: `npm run server:start`;
   - health check path: `/health`;
   - Node version: `22`.
3. Добавь переменные backend:
   - `CLIENT_ORIGIN` — HTTPS URL frontend, например `https://quiz.example.com`. Можно указать несколько URL через запятую.
   - `TELEGRAM_BOT_TOKEN` — токен Telegram-бота из BotFather.
   - `SUPABASE_URL` — опционально, если нужно сохранять комнаты в Supabase.
   - `SUPABASE_SERVICE_ROLE_KEY` — опционально, service-role ключ Supabase.
4. После деплоя Render даст backend URL вида `https://strategi-quiz-backend.onrender.com`. Проверь `https://.../health` — должен быть ответ `{"ok":true}`.

Нужные переменные frontend:

- `VITE_MULTIPLAYER_API_URL` — HTTPS URL backend, например `https://strategi-quiz-backend.onrender.com`.
- `VITE_TELEGRAM_BOT_USERNAME` — username бота без `@`, чтобы приглашения открывались через `startapp`.

Шаблон переменных лежит в `.env.example`.

## Деплой Frontend

Frontend можно развернуть как статический Vite-сайт. В проекте есть конфиги:

- `vercel.json` для Vercel.
- `netlify.toml` для Netlify.
- `.env.production.example` с переменными frontend.

Порядок деплоя:

1. Разверни backend и получи HTTPS URL, например `https://strategi-quiz-backend.onrender.com`.
2. В frontend-хостинге добавь `VITE_MULTIPLAYER_API_URL` со ссылкой на backend.
3. Добавь `VITE_TELEGRAM_BOT_USERNAME` - username Telegram-бота без `@`.
4. Разверни frontend и получи HTTPS URL.
5. В backend-хостинге обнови `CLIENT_ORIGIN` на HTTPS URL frontend.
6. В BotFather укажи frontend URL как Web App / Mini App URL.

## Настройки игры с ботами

Кнопка «Битва умов» открывает отдельный экран. Сложность, число соперников,
размер карты и выбранные темы автоматически сохраняются в `quiz-bot-settings-v1`.
По умолчанию: средний уровень, два бота, 19 сот, все доступные категории.

Загрузчик читает JSON из `question_bank`, включая `question_text` и `question_num`.
Темы объединяются по полю `category`, без разделения в интерфейсе по типу вопроса.
Если в выбранных темах нет числовых вопросов, в игре с ботами используются вопросы с числовым эталоном. Если их тоже нет, числовой вопрос выбирается из общего банка. В сетевой игре при отсутствии подходящих числовых вопросов используется общий банк.

Параметры фиксируются в состоянии при старте матча. Карты имеют радиус 1, 2 или 3
(7, 19 и 37 сот); при одном сопернике участвуют только игрок и Алекс.
