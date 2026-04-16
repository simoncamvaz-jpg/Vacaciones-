const Database = require('better-sqlite3');
const path = require('path');
const fs = require('fs');

const DB_PATH = path.join(__dirname, '..', 'data', 'ayudasvigo.db');

// Ensure data directory exists
const dataDir = path.dirname(DB_PATH);
if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true });
}

let db;

function getDb() {
  if (!db) {
    db = new Database(DB_PATH);
    db.pragma('journal_mode = WAL');
    db.pragma('foreign_keys = ON');
    initSchema();
  }
  return db;
}

function initSchema() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS ayudas (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      titulo TEXT NOT NULL,
      descripcion TEXT,
      organismo TEXT,
      importe_max TEXT,
      fecha_apertura TEXT,
      fecha_cierre TEXT,
      estado TEXT DEFAULT 'desconocido',
      categoria TEXT,
      enlace_oficial TEXT,
      fuente TEXT,
      tags TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now')),
      UNIQUE(titulo, fuente)
    );

    CREATE TABLE IF NOT EXISTS sync_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      fuente TEXT NOT NULL,
      resultado TEXT,
      nuevas INTEGER DEFAULT 0,
      actualizadas INTEGER DEFAULT 0,
      errores INTEGER DEFAULT 0,
      ejecutado_at TEXT DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_ayudas_estado ON ayudas(estado);
    CREATE INDEX IF NOT EXISTS idx_ayudas_fuente ON ayudas(fuente);
    CREATE INDEX IF NOT EXISTS idx_ayudas_categoria ON ayudas(categoria);
    CREATE INDEX IF NOT EXISTS idx_ayudas_fecha_cierre ON ayudas(fecha_cierre);
  `);
}

function upsertAyuda(ayuda) {
  const db = getDb();
  const stmt = db.prepare(`
    INSERT INTO ayudas (titulo, descripcion, organismo, importe_max, fecha_apertura, fecha_cierre, estado, categoria, enlace_oficial, fuente, tags, updated_at)
    VALUES (@titulo, @descripcion, @organismo, @importe_max, @fecha_apertura, @fecha_cierre, @estado, @categoria, @enlace_oficial, @fuente, @tags, datetime('now'))
    ON CONFLICT(titulo, fuente) DO UPDATE SET
      descripcion = excluded.descripcion,
      organismo = excluded.organismo,
      importe_max = excluded.importe_max,
      fecha_apertura = excluded.fecha_apertura,
      fecha_cierre = excluded.fecha_cierre,
      estado = excluded.estado,
      categoria = excluded.categoria,
      enlace_oficial = excluded.enlace_oficial,
      tags = excluded.tags,
      updated_at = datetime('now')
  `);

  const result = stmt.run({
    titulo: ayuda.titulo || 'Sin título',
    descripcion: ayuda.descripcion || null,
    organismo: ayuda.organismo || null,
    importe_max: ayuda.importe_max || null,
    fecha_apertura: ayuda.fecha_apertura || null,
    fecha_cierre: ayuda.fecha_cierre || null,
    estado: ayuda.estado || 'desconocido',
    categoria: ayuda.categoria || null,
    enlace_oficial: ayuda.enlace_oficial || null,
    fuente: ayuda.fuente || 'desconocido',
    tags: Array.isArray(ayuda.tags) ? JSON.stringify(ayuda.tags) : (ayuda.tags || '[]'),
  });

  return result;
}

function logSync(fuente, resultado, nuevas, actualizadas, errores) {
  const db = getDb();
  db.prepare(`
    INSERT INTO sync_log (fuente, resultado, nuevas, actualizadas, errores)
    VALUES (?, ?, ?, ?, ?)
  `).run(fuente, resultado, nuevas || 0, actualizadas || 0, errores || 0);
}

function getAyudas(filters = {}) {
  const db = getDb();
  let query = 'SELECT * FROM ayudas WHERE 1=1';
  const params = [];

  if (filters.estado) {
    query += ' AND estado = ?';
    params.push(filters.estado);
  }
  if (filters.fuente) {
    query += ' AND fuente = ?';
    params.push(filters.fuente);
  }
  if (filters.categoria) {
    query += ' AND categoria = ?';
    params.push(filters.categoria);
  }
  if (filters.q) {
    query += ' AND (titulo LIKE ? OR descripcion LIKE ? OR organismo LIKE ?)';
    const term = `%${filters.q}%`;
    params.push(term, term, term);
  }

  query += ' ORDER BY CASE estado WHEN \'abierto\' THEN 0 WHEN \'proximo\' THEN 1 WHEN \'desconocido\' THEN 2 ELSE 3 END, fecha_cierre ASC, updated_at DESC';

  if (filters.limit) {
    query += ' LIMIT ?';
    params.push(parseInt(filters.limit));
  }
  if (filters.offset) {
    query += ' OFFSET ?';
    params.push(parseInt(filters.offset));
  }

  return db.prepare(query).all(...params);
}

function countAyudas(filters = {}) {
  const db = getDb();
  let query = 'SELECT COUNT(*) as total FROM ayudas WHERE 1=1';
  const params = [];

  if (filters.estado) {
    query += ' AND estado = ?';
    params.push(filters.estado);
  }
  if (filters.fuente) {
    query += ' AND fuente = ?';
    params.push(filters.fuente);
  }
  if (filters.categoria) {
    query += ' AND categoria = ?';
    params.push(filters.categoria);
  }
  if (filters.q) {
    query += ' AND (titulo LIKE ? OR descripcion LIKE ? OR organismo LIKE ?)';
    const term = `%${filters.q}%`;
    params.push(term, term, term);
  }

  return db.prepare(query).get(...params).total;
}

function getStats() {
  const db = getDb();
  const totales = db.prepare('SELECT fuente, estado, COUNT(*) as count FROM ayudas GROUP BY fuente, estado').all();
  const ultimaSync = db.prepare('SELECT * FROM sync_log ORDER BY ejecutado_at DESC LIMIT 5').all();
  const total = db.prepare('SELECT COUNT(*) as total FROM ayudas').get().total;
  return { totales, ultimaSync, total };
}

function getCategorias() {
  const db = getDb();
  return db.prepare('SELECT DISTINCT categoria FROM ayudas WHERE categoria IS NOT NULL ORDER BY categoria').all().map(r => r.categoria);
}

function getAyudaById(id) {
  const db = getDb();
  return db.prepare('SELECT * FROM ayudas WHERE id = ?').get(id);
}

module.exports = { getDb, upsertAyuda, logSync, getAyudas, countAyudas, getStats, getCategorias, getAyudaById };
