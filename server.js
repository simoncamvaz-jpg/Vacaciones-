const express = require('express');
const path = require('path');
const cors = require('cors');
const { router: apiRouter, runSync } = require('./routes/api');
const { startScheduler } = require('./scheduler/index');
const { getDb } = require('./db/database');

const app = express();
const PORT = process.env.PORT || 3000;

// Middlewares
app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Servir estáticos
app.use(express.static(path.join(__dirname, 'public')));

// Rutas API
app.use('/api', apiRouter);

// SPA fallback
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// Arranque
async function main() {
  // Inicializar base de datos
  try {
    getDb();
    console.log('[DB] Base de datos inicializada correctamente');
  } catch (err) {
    console.error('[DB] Error inicializando base de datos:', err);
    process.exit(1);
  }

  // Iniciar servidor
  app.listen(PORT, () => {
    console.log(`\n========================================`);
    console.log(`  AyudasVigo arrancado en puerto ${PORT}`);
    console.log(`  http://localhost:${PORT}`);
    console.log(`========================================\n`);
  });

  // Iniciar scheduler
  startScheduler();

  // Seed + sincronización inicial al arrancar
  try {
    const { getStats, upsertAyuda } = require('./db/database');
    const SEED = require('./db/seed');
    const stats = getStats();

    if (stats.total === 0) {
      console.log('[Init] Base de datos vacía, insertando datos semilla...');
      for (const ayuda of SEED) {
        try { upsertAyuda(ayuda); } catch (_) {}
      }
      console.log(`[Init] ${SEED.length} ayudas semilla insertadas`);
    }

    console.log('[Init] Ejecutando sincronización con fuentes oficiales...');
    runSync(null).catch(err => console.error('[Init] Error en sync inicial:', err.message));
  } catch (err) {
    console.error('[Init] Error al verificar BD:', err.message);
  }
}

main().catch(err => {
  console.error('Error fatal al arrancar:', err);
  process.exit(1);
});
