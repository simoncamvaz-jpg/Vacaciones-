# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this repo is

This repository contains **two independent projects**:

1. **AyudasVigo** (`server.js`, `routes/`, `scrapers/`, `db/`, `scheduler/`, `public/`) — A Node.js web app that aggregates public grants and subsidies (*ayudas/subvenciones*) for the city of Vigo (Galicia, Spain). It scrapes official municipal sources and the national BDNS database, stores results in SQLite, and serves them through a vanilla-JS SPA.

2. **Vacaciones** (`App.py`) — A standalone Streamlit app for managing vacation day scheduling across 5 fixed employee pairs. It persists data to `vacaciones.csv`.

These two projects share only the git repository; they have no runtime coupling.

## Running the apps

### AyudasVigo (Node.js)

```bash
npm install          # install dependencies
npm start            # production: node server.js
npm run dev          # development: node --watch server.js (auto-restart on file changes)
```

The server runs on port 3000 by default (`PORT` env var overrides it). On first start it seeds the SQLite database if empty and immediately triggers a full scrape sync.

The SQLite database is stored at `data/ayudasvigo.db` (auto-created; gitignored).

### Vacaciones (Python/Streamlit)

```bash
pip install -r Requirements.txt   # installs streamlit and pandas
streamlit run App.py
```

Data is persisted to `vacaciones.csv` in the working directory.

## Architecture: AyudasVigo

### Data flow

```
Scrapers (scrapers/) → routes/api.js:runSync() → db/database.js:upsertAyuda() → SQLite
                                                                                      ↓
Browser (public/js/app.js) ←──── Express REST API (routes/api.js) ←──── db/database.js
```

- **`scrapers/bdns.js`** — Fetches the national BDNS API (`infosubvenciones.es`) with a 3-fallback strategy (paginated JSON → direct name search → alternative beneficiary type). Filters results to those mentioning "Vigo".
- **`scrapers/concello.js`** — Scrapes three official Vigo municipal URLs (`hoxe.vigo.org`, `sede.vigo.org`, `transparencia.vigo.org`) using Cheerio. Each URL has a dedicated parser with table → article/list → anchor-keyword fallback.
- **`routes/api.js`** — Exposes the REST endpoints and the `runSync(fuente)` function (exported so both `server.js` and `scheduler/index.js` can call it). `fuente` is `'bdns'`, `'concello'`, or `null` for all.
- **`db/database.js`** — Single-file SQLite layer (better-sqlite3). The `ayudas` table uses `(titulo, fuente)` as a unique constraint; `upsertAyuda` does an `INSERT … ON CONFLICT DO UPDATE`.
- **`db/seed.js`** — Static array of known recurring grants; inserted at startup only when the DB is empty.
- **`scheduler/index.js`** — node-cron jobs: BDNS at 06:00, Concello at 07:00, full sync every Monday at 08:00 (all Europe/Madrid).

### REST API endpoints

| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/ayudas` | Paginated list; query params: `estado`, `fuente`, `categoria`, `q`, `page`, `limit` |
| GET | `/api/ayudas/:id` | Single grant detail |
| GET | `/api/stats` | Counts by estado/fuente + last 5 sync log entries |
| GET | `/api/categorias` | Distinct category list |
| POST | `/api/sync` | Trigger background sync; optional body `{ fuente }` |
| GET | `/api/sync/status` | Whether sync is running + last sync results |

### `estado` values

`abierto` / `proximo` / `cerrado` / `desconocido` — computed from `fecha_apertura` / `fecha_cierre` by `calcularEstado()` in each scraper.

### Category inference

Both scrapers share identical `inferirCategoria(texto)` logic (keyword matching on lowercased title/description). If you change the category list, update it in **both** `scrapers/bdns.js` and `scrapers/concello.js`.

### Frontend (public/)

`public/js/app.js` is a vanilla-JS SPA with no build step. It uses a global `state` object and polls `/api/sync/status` every 5 seconds while a sync is running. `public/index.html` is the only HTML file; `express.static` serves the `public/` directory and a catch-all fallback re-serves `index.html`.
