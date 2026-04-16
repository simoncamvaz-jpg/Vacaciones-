const cron = require('node-cron');
const { runSync } = require('../routes/api');

let jobs = [];

/**
 * Inicia el scheduler con las tareas programadas:
 * - Sincronización BDNS: cada día a las 6:00
 * - Sincronización Concello: cada día a las 7:00
 * - Sincronización completa los lunes a las 8:00
 */
function startScheduler() {
  console.log('[Scheduler] Iniciando tareas programadas...');

  // BDNS: cada día a las 6:00 AM
  const bdnsJob = cron.schedule('0 6 * * *', async () => {
    console.log('[Scheduler] Ejecutando sincronización BDNS...');
    try {
      await runSync('bdns');
    } catch (err) {
      console.error('[Scheduler] Error en sync BDNS:', err.message);
    }
  }, {
    scheduled: true,
    timezone: 'Europe/Madrid',
  });

  // Concello: cada día a las 7:00 AM
  const concelloJob = cron.schedule('0 7 * * *', async () => {
    console.log('[Scheduler] Ejecutando sincronización Concello...');
    try {
      await runSync('concello');
    } catch (err) {
      console.error('[Scheduler] Error en sync Concello:', err.message);
    }
  }, {
    scheduled: true,
    timezone: 'Europe/Madrid',
  });

  // Sincronización completa los lunes a las 8:00 AM
  const weeklyJob = cron.schedule('0 8 * * 1', async () => {
    console.log('[Scheduler] Ejecutando sincronización semanal completa...');
    try {
      await runSync(null); // null = todas las fuentes
    } catch (err) {
      console.error('[Scheduler] Error en sync semanal:', err.message);
    }
  }, {
    scheduled: true,
    timezone: 'Europe/Madrid',
  });

  jobs = [bdnsJob, concelloJob, weeklyJob];
  console.log('[Scheduler] Tareas programadas activas:');
  console.log('  - BDNS: cada día a las 06:00 (Europe/Madrid)');
  console.log('  - Concello: cada día a las 07:00 (Europe/Madrid)');
  console.log('  - Sync completo: lunes a las 08:00 (Europe/Madrid)');
}

function stopScheduler() {
  jobs.forEach(j => j.stop());
  jobs = [];
  console.log('[Scheduler] Tareas detenidas.');
}

module.exports = { startScheduler, stopScheduler };
