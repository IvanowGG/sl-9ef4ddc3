# Логистика (Shift Ledger web)

Статичен сайт (без build): вход с телефон + парола, табло на шофьора, екип, хора. Данните идват от Supabase
(таблици `work_days` / `user_settings`, качени от приложението); правата са в базата (RLS) — виж `../supabase/`.

- **Настройка:** попълни `config.js` (Project URL + anon/publishable ключ) — стъпките са в `../supabase/SETUP.md`.
- **Демо без сървър:** `python -m http.server 8000` в тази папка → <http://localhost:8000/?demo=1>
  (`&as=admin|office|lead|driver` за различните роли). Данните са измислени (`demo/fixture.json`,
  генерирани с `node demo/make-fixture.mjs` в точния JSON формат на приложението).
- **Тестове:** `node --test js/agg.test.mjs` (сметките) и `../supabase/tests/rls.test.mjs` (правата в базата).
- **Публикуване:** `.github/workflows/pages.yml` качва папката в GitHub Pages при push в `main`.

## Файлове

| Файл | Какво |
|---|---|
| `js/agg.js` | Чисти сметки върху JSON-а на деня — пренесени 1:1 от `Calc.kt` / `Work.kt` / `Settle.kt` (тарифа 1,33/1,99 по месец, гориво км × ставка, бакшиши от броенето, пренос на касата, късни отчети) |
| `js/data.js` | Supabase или демо (същото API) |
| `js/app.js` | Вход, навигация (`#/dash`, `#/team`, `#/people`), тема |
| `js/dashboard.js`, `team.js`, `people.js` | Екраните |
| `js/charts.js`, `map.js` | SVG графики, Leaflet карта (OpenStreetMap) |
| `vendor/` | supabase-js 2.120.1 (един ESM файл), Leaflet 1.9.4 — без CDN |

Бележки: периодите включват и незатворени дни (на живо); бакшиши в брой има само за преброени дни.
Онлайн бакшишите (от Happy) са отделно и не влизат в „Нето“ — както в приложението. Часовете са по София.
Маршрут на картата се рисува само ако денят има поле `track` (`[[lat, lon, t], …]`); иначе — точките на доставките.
