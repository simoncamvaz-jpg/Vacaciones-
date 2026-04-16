const express = require('express');
const router = express.Router();
const db = require('../db/database');
const { scrapeBDNS } = require('../scrapers/bdns');
const { scrapeConcello } = require('../scrapers/concello');
const { upsertAyuda, logSync } = require('../db/database');

// GET /api/ayudas — Lista paginada con filtros
router.get('/ayudas', (req, res) => {
  try {
    const { estado, fuente, categoria, q, page = 1, limit = 20 } = req.query;
    const pageNum = Math.max(1, parseInt(page));
    const pageSize = Math.min(100, Math.max(1, parseInt(limit)));
    const offset = (pageNum - 1) * pageSize;

    const filters = {};
    if (estado) filters.estado = estado;
    if (fuente) filters.fuente = fuente;
    if (categoria) filters.categoria = categoria;
    if (q) filters.q = q;

    const total = db.countAyudas(filters);
    const ayudas = db.getAyudas({ ...filters, limit: pageSize, offset });

    // Parse tags JSON
    const parsed = ayudas.map(a => ({
      ...a,
      tags: (() => { try { return JSON.parse(a.tags || '[]'); } catch (_) { return []; } })(),
    }));

    res.json({
      data: parsed,
      pagination: {
        page: pageNum,
        limit: pageSize,
        total,
        totalPages: Math.ceil(total / pageSize),
      },
    });
  } catch (err) {
    console.error('[API] Error en /ayudas:', err);
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

// GET /api/ayudas/:id — Detalle de una ayuda
router.get('/ayudas/:id', (req, res) => {
  try {
    const ayuda = db.getAyudaById(parseInt(req.params.id));
    if (!ayuda) return res.status(404).json({ error: 'Ayuda no encontrada' });
    ayuda.tags = (() => { try { return JSON.parse(ayuda.tags || '[]'); } catch (_) { return []; } })();
    res.json(ayuda);
  } catch (err) {
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

// GET /api/stats — Estadísticas generales
router.get('/stats', (req, res) => {
  try {
    res.json(db.getStats());
  } catch (err) {
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

// GET /api/categorias — Lista de categorías disponibles
router.get('/categorias', (req, res) => {
  try {
    res.json(db.getCategorias());
  } catch (err) {
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

// Estado del trigger manual de sincronización
let syncRunning = false;

// POST /api/sync — Trigger manual de sincronización
router.post('/sync', async (req, res) => {
  if (syncRunning) {
    return res.status(429).json({ error: 'Sincronización ya en curso' });
  }

  const { fuente } = req.body || req.query;
  res.json({ ok: true, message: 'Sincronización iniciada en segundo plano' });

  // Ejecutar en background
  syncRunning = true;
  runSync(fuente).finally(() => { syncRunning = false; });
});

// GET /api/sync/status — Estado de la última sincronización
router.get('/sync/status', (req, res) => {
  try {
    const stats = db.getStats();
    res.json({
      running: syncRunning,
      lastSyncs: stats.ultimaSync,
    });
  } catch (err) {
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

/**
 * Ejecuta la sincronización de scrapers y guarda en BD
 */
async function runSync(fuente) {
  const sources = fuente ? [fuente] : ['bdns', 'concello'];
  console.log(`[Sync] Iniciando sincronización para: ${sources.join(', ')}`);

  for (const src of sources) {
    let nuevas = 0, actualizadas = 0, errores = 0;
    let resultado = 'ok';

    try {
      let ayudas = [];
      let scraperErrors = [];

      if (src === 'bdns') {
        const res = await scrapeBDNS();
        ayudas = res.ayudas;
        scraperErrors = res.errors;
      } else if (src === 'concello') {
        const res = await scrapeConcello();
        ayudas = res.ayudas;
        scraperErrors = res.errors;
      }

      if (scraperErrors.length > 0) {
        resultado = `parcial: ${scraperErrors.length} errores`;
      }

      for (const ayuda of ayudas) {
        try {
          const r = upsertAyuda(ayuda);
          if (r.changes > 0) {
            // Si lastInsertRowid == changes es un insert, si no es un update
            // better-sqlite3 no distingue, así que asumimos nuevas vs actualizadas
            if (r.lastInsertRowid && r.lastInsertRowid > 0) {
              nuevas++;
            } else {
              actualizadas++;
            }
          }
        } catch (e) {
          console.error(`[Sync] Error upsertando ayuda "${ayuda.titulo}":`, e.message);
          errores++;
        }
      }

      console.log(`[Sync] ${src}: ${nuevas} nuevas, ${actualizadas} actualizadas, ${errores} errores`);
    } catch (err) {
      resultado = `error: ${err.message}`;
      console.error(`[Sync] Error grave en ${src}:`, err.message);
    }

    logSync(src, resultado, nuevas, actualizadas, errores);
  }
}

module.exports = { router, runSync };
