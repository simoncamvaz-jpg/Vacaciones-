/* =========================================================
   AyudasVigo — Frontend SPA
   ========================================================= */

// ---- State ----
const state = {
  page: 1,
  limit: 15,
  estado: '',
  fuente: '',
  categoria: '',
  q: '',
  totalPages: 1,
  syncPolling: null,
};

// ---- Helpers ----

function $(id) { return document.getElementById(id); }

function debounce(fn, ms) {
  let t;
  return (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), ms); };
}

function escHtml(str) {
  if (!str) return '';
  return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function highlight(text, query) {
  if (!query || !text) return escHtml(text || '');
  const safe = query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return escHtml(text).replace(new RegExp(`(${safe})`, 'gi'), '<mark>$1</mark>');
}

function formatDate(dateStr) {
  if (!dateStr) return null;
  // Accept DD/MM/YYYY, YYYY-MM-DD, DD-MM-YYYY
  let d;
  if (dateStr.match(/^\d{4}-\d{2}-\d{2}/)) {
    d = new Date(dateStr);
  } else if (dateStr.match(/^\d{1,2}[\/\-]\d{1,2}[\/\-]\d{4}/)) {
    const [a, b, c] = dateStr.split(/[\/\-]/);
    d = new Date(c, b - 1, a);
  } else {
    d = new Date(dateStr);
  }
  if (isNaN(d)) return dateStr;
  return d.toLocaleDateString('es-ES', { day: '2-digit', month: 'short', year: 'numeric' });
}

function relativeTime(dateStr) {
  if (!dateStr) return '';
  const d = new Date(dateStr);
  if (isNaN(d)) return '';
  const diff = Date.now() - d.getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return 'hace un momento';
  if (mins < 60) return `hace ${mins} min`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `hace ${hrs}h`;
  const days = Math.floor(hrs / 24);
  return `hace ${days}d`;
}

function showToast(msg, type = 'info', duration = 4000) {
  const container = $('toastContainer');
  const toast = document.createElement('div');
  toast.className = `toast ${type}`;
  const icons = { success: '✓', error: '✕', warn: '⚠', info: 'ℹ' };
  toast.innerHTML = `<span>${icons[type] || 'ℹ'}</span> ${escHtml(msg)}`;
  container.appendChild(toast);
  setTimeout(() => { toast.style.opacity = '0'; toast.style.transform = 'translateY(10px)'; toast.style.transition = '.3s'; setTimeout(() => toast.remove(), 300); }, duration);
}

// ---- Estado badge ----

function estadoBadge(estado) {
  const map = {
    abierto:    { cls: 'badge-open',    label: 'Abierto' },
    proximo:    { cls: 'badge-soon',    label: 'Próximo' },
    cerrado:    { cls: 'badge-closed',  label: 'Cerrado' },
    desconocido:{ cls: 'badge-unknown', label: 'Desconocido' },
  };
  const e = map[estado] || map.desconocido;
  return `<span class="badge ${e.cls}">${e.label}</span>`;
}

function fuenteBadge(fuente) {
  if (fuente === 'bdns')     return '<span class="badge badge-bdns">BDNS</span>';
  if (fuente === 'concello') return '<span class="badge badge-concello">Concello</span>';
  return `<span class="badge badge-unknown">${escHtml(fuente)}</span>`;
}

// ---- API calls ----

async function apiFetch(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

// ---- Load Ayudas ----

async function loadAyudas() {
  const list = $('ayudasList');
  list.innerHTML = '<div class="loading-state"><div class="spinner"></div><p>Cargando ayudas...</p></div>';

  const params = new URLSearchParams({
    page: state.page,
    limit: state.limit,
    ...(state.estado    && { estado:    state.estado }),
    ...(state.fuente    && { fuente:    state.fuente }),
    ...(state.categoria && { categoria: state.categoria }),
    ...(state.q         && { q:         state.q }),
  });

  try {
    const data = await apiFetch(`/api/ayudas?${params}`);
    state.totalPages = data.pagination.totalPages;

    $('resultsCount').innerHTML = `<strong>${data.pagination.total.toLocaleString('es-ES')}</strong> ayudas encontradas`;

    if (data.data.length === 0) {
      list.innerHTML = renderEmpty();
      $('pagination').innerHTML = '';
      return;
    }

    list.innerHTML = data.data.map(a => renderCard(a)).join('');
    renderPagination(data.pagination);
  } catch (err) {
    console.error('[App] Error cargando ayudas:', err);
    list.innerHTML = `
      <div class="empty-state">
        <span class="empty-icon">⚠️</span>
        <h3>Error al cargar datos</h3>
        <p>${escHtml(err.message)}</p>
        <button class="btn btn-secondary" onclick="loadAyudas()">Reintentar</button>
      </div>`;
  }
}

function renderEmpty() {
  const noFilter = !state.estado && !state.fuente && !state.categoria && !state.q;
  if (noFilter) {
    return `
      <div class="onboarding">
        <h3>No hay datos todavía</h3>
        <p>Pulsa "Actualizar datos" para importar las ayudas disponibles desde las fuentes oficiales.</p>
        <button class="btn btn-primary" style="background:var(--c-primary);color:#fff;border-color:var(--c-primary)" onclick="triggerSync()">↻ Importar ayudas ahora</button>
      </div>`;
  }
  return `
    <div class="empty-state">
      <span class="empty-icon">🔍</span>
      <h3>Sin resultados</h3>
      <p>No hay ayudas que coincidan con los filtros actuales.</p>
      <button class="btn btn-secondary" onclick="resetFilters()">Limpiar filtros</button>
    </div>`;
}

function renderCard(a) {
  const q = state.q;
  const titulo = highlight(a.titulo, q);
  const descripcion = a.descripcion ? highlight(a.descripcion.substring(0, 180) + (a.descripcion.length > 180 ? '…' : ''), q) : null;
  const organismo = highlight(a.organismo, q);

  const tags = Array.isArray(a.tags) ? a.tags : [];

  return `
    <div class="ayuda-card estado-${escHtml(a.estado)}" onclick="openModal(${a.id})" role="button" tabindex="0" aria-label="${escHtml(a.titulo)}">
      <div class="ayuda-card-header">
        <h3 class="ayuda-titulo">${titulo}</h3>
        <div class="ayuda-badges">
          ${estadoBadge(a.estado)}
          ${fuenteBadge(a.fuente)}
          ${a.categoria ? `<span class="badge badge-cat">${escHtml(a.categoria)}</span>` : ''}
        </div>
      </div>
      <div class="ayuda-meta">
        ${a.organismo ? `<span class="ayuda-meta-item"><em class="ayuda-meta-icon">🏛</em> ${organismo}</span>` : ''}
        ${a.importe_max ? `<span class="ayuda-meta-item"><em class="ayuda-meta-icon">💶</em> ${escHtml(a.importe_max)}</span>` : ''}
        ${a.fecha_apertura ? `<span class="ayuda-meta-item"><em class="ayuda-meta-icon">📅</em> Apertura: ${escHtml(formatDate(a.fecha_apertura))}</span>` : ''}
        ${a.fecha_cierre   ? `<span class="ayuda-meta-item"><em class="ayuda-meta-icon">⏰</em> Cierre: ${escHtml(formatDate(a.fecha_cierre))}</span>` : ''}
      </div>
      ${descripcion ? `<p class="ayuda-descripcion">${descripcion}</p>` : ''}
      <div class="ayuda-card-footer">
        <div class="ayuda-tags">
          ${tags.slice(0, 3).map(t => `<span class="badge badge-unknown" style="font-size:.65rem">${escHtml(t)}</span>`).join('')}
        </div>
        <span class="ayuda-updated">Actualizado ${relativeTime(a.updated_at)}</span>
      </div>
    </div>`;
}

// Keyboard accessibility for cards
document.addEventListener('keydown', e => {
  if (e.key === 'Enter' && e.target.classList.contains('ayuda-card')) {
    e.target.click();
  }
});

// ---- Pagination ----

function renderPagination(pag) {
  const { page, totalPages } = pag;
  if (totalPages <= 1) { $('pagination').innerHTML = ''; return; }

  let html = '';

  html += `<button class="page-btn" onclick="goPage(${page - 1})" ${page === 1 ? 'disabled' : ''}>‹</button>`;

  const pages = getPagesRange(page, totalPages);
  let prev = null;
  for (const p of pages) {
    if (prev !== null && p - prev > 1) html += `<span class="page-ellipsis">…</span>`;
    html += `<button class="page-btn ${p === page ? 'active' : ''}" onclick="goPage(${p})">${p}</button>`;
    prev = p;
  }

  html += `<button class="page-btn" onclick="goPage(${page + 1})" ${page === totalPages ? 'disabled' : ''}>›</button>`;

  $('pagination').innerHTML = html;
}

function getPagesRange(current, total) {
  const range = new Set();
  range.add(1);
  range.add(total);
  for (let i = Math.max(1, current - 2); i <= Math.min(total, current + 2); i++) range.add(i);
  return [...range].sort((a, b) => a - b);
}

function goPage(p) {
  if (p < 1 || p > state.totalPages) return;
  state.page = p;
  loadAyudas();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

// ---- Modal ----

async function openModal(id) {
  try {
    const ayuda = await apiFetch(`/api/ayudas/${id}`);
    const tags = Array.isArray(ayuda.tags) ? ayuda.tags : [];

    $('modalTitle').textContent = ayuda.titulo;
    $('modalBody').innerHTML = `
      <div class="modal-badges">
        ${estadoBadge(ayuda.estado)}
        ${fuenteBadge(ayuda.fuente)}
        ${ayuda.categoria ? `<span class="badge badge-cat">${escHtml(ayuda.categoria)}</span>` : ''}
      </div>

      ${ayuda.descripcion ? `
        <div class="modal-field">
          <div class="modal-field-label">Descripción / Objeto</div>
          <div class="modal-field-value">${escHtml(ayuda.descripcion)}</div>
        </div>` : ''}

      <div class="modal-grid">
        <div class="modal-field">
          <div class="modal-field-label">Organismo convocante</div>
          <div class="modal-field-value">${ayuda.organismo ? escHtml(ayuda.organismo) : '<span class="muted">No disponible</span>'}</div>
        </div>
        <div class="modal-field">
          <div class="modal-field-label">Importe máximo</div>
          <div class="modal-field-value">${ayuda.importe_max ? escHtml(ayuda.importe_max) : '<span class="muted">No especificado</span>'}</div>
        </div>
        <div class="modal-field">
          <div class="modal-field-label">Fecha apertura</div>
          <div class="modal-field-value">${ayuda.fecha_apertura ? escHtml(formatDate(ayuda.fecha_apertura)) : '<span class="muted">No especificada</span>'}</div>
        </div>
        <div class="modal-field">
          <div class="modal-field-label">Fecha cierre</div>
          <div class="modal-field-value">${ayuda.fecha_cierre ? escHtml(formatDate(ayuda.fecha_cierre)) : '<span class="muted">No especificada</span>'}</div>
        </div>
      </div>

      ${tags.length > 0 ? `
        <div class="modal-field">
          <div class="modal-field-label">Etiquetas</div>
          <div class="ayuda-tags" style="margin-top:.25rem">
            ${tags.map(t => `<span class="badge badge-unknown">${escHtml(t)}</span>`).join('')}
          </div>
        </div>` : ''}

      <div class="modal-field">
        <div class="modal-field-label">Fuente de datos</div>
        <div class="modal-field-value">${ayuda.fuente === 'bdns' ? 'Base de Datos Nacional de Subvenciones (BDNS)' : 'Concello de Vigo'}</div>
      </div>

      ${ayuda.enlace_oficial ? `
        <a href="${escHtml(ayuda.enlace_oficial)}" target="_blank" rel="noopener noreferrer" class="modal-link">
          Ir a la convocatoria oficial ↗
        </a>` : ''}
    `;

    $('modal').classList.add('open');
    $('modalBackdrop').classList.add('open');
    document.body.style.overflow = 'hidden';
  } catch (err) {
    showToast('Error al cargar los detalles', 'error');
  }
}

function closeModal() {
  $('modal').classList.remove('open');
  $('modalBackdrop').classList.remove('open');
  document.body.style.overflow = '';
}

document.addEventListener('keydown', e => {
  if (e.key === 'Escape') closeModal();
});

// ---- Stats ----

async function loadStats() {
  try {
    const stats = await apiFetch('/api/stats');

    $('statTotal').textContent = stats.total.toLocaleString('es-ES');

    const byEstado = {};
    const byFuente = {};
    for (const row of stats.totales) {
      byEstado[row.estado] = (byEstado[row.estado] || 0) + row.count;
      byFuente[row.fuente] = (byFuente[row.fuente] || 0) + row.count;
    }

    $('statOpen').textContent   = (byEstado.abierto    || 0).toLocaleString('es-ES');
    $('statSoon').textContent   = (byEstado.proximo     || 0).toLocaleString('es-ES');
    $('statClosed').textContent = (byEstado.cerrado     || 0).toLocaleString('es-ES');
    $('statBdns').textContent   = (byFuente.bdns        || 0).toLocaleString('es-ES');
    $('statConcello').textContent=(byFuente.concello    || 0).toLocaleString('es-ES');

    // Update sync status
    const lastSync = stats.ultimaSync[0];
    if (lastSync) {
      const timeAgo = relativeTime(lastSync.ejecutado_at);
      $('syncLabel').textContent = `Última sync: ${timeAgo}`;
    } else {
      $('syncLabel').textContent = 'Sin sincronizar';
    }
  } catch (err) {
    console.error('[App] Error cargando stats:', err);
  }
}

// Clicking stats filters
$('statOpen').parentElement.addEventListener('click', () => setFilterEstado('abierto'));
$('statSoon').parentElement.addEventListener('click', () => setFilterEstado('proximo'));
$('statClosed').parentElement.addEventListener('click', () => setFilterEstado('cerrado'));

function setFilterEstado(estado) {
  state.estado = estado;
  state.page = 1;
  // Update radio buttons
  document.querySelectorAll('[name="estado"]').forEach(r => {
    r.checked = r.value === estado;
    r.closest('.filter-option').classList.toggle('active', r.value === estado);
  });
  loadAyudas();
}

// ---- Categorias ----

async function loadCategorias() {
  try {
    const cats = await apiFetch('/api/categorias');
    const container = $('filterCategoria');
    // Append category options (first radio is "Todas" already in HTML)
    cats.forEach(cat => {
      const label = document.createElement('label');
      label.className = 'filter-option';
      label.dataset.value = cat;
      label.innerHTML = `<input type="radio" name="categoria" value="${escHtml(cat)}" /> ${escHtml(cat)}`;
      container.appendChild(label);
    });
    // Re-bind
    bindFilters();
  } catch (err) {
    console.error('[App] Error cargando categorías:', err);
  }
}

// ---- Filters ----

function bindFilters() {
  // Radio button groups
  ['estado', 'fuente', 'categoria'].forEach(name => {
    document.querySelectorAll(`[name="${name}"]`).forEach(radio => {
      radio.addEventListener('change', () => {
        state[name] = radio.value;
        state.page = 1;
        // Visual active state
        document.querySelectorAll(`[name="${name}"]`).forEach(r => {
          r.closest('.filter-option').classList.toggle('active', r.checked);
        });
        loadAyudas();
      });
    });
  });
}

function resetFilters() {
  state.estado = '';
  state.fuente = '';
  state.categoria = '';
  state.q = '';
  state.page = 1;

  $('searchInput').value = '';
  $('searchClear').classList.remove('visible');

  document.querySelectorAll('.filter-option input[type="radio"]').forEach(r => {
    r.checked = r.value === '';
    r.closest('.filter-option').classList.toggle('active', r.value === '');
  });

  loadAyudas();
}

function clearSearch() {
  $('searchInput').value = '';
  $('searchClear').classList.remove('visible');
  state.q = '';
  state.page = 1;
  loadAyudas();
}

// ---- Search ----

const debouncedSearch = debounce(() => {
  state.q = $('searchInput').value.trim();
  state.page = 1;
  $('searchClear').classList.toggle('visible', state.q.length > 0);
  loadAyudas();
}, 350);

$('searchInput').addEventListener('input', debouncedSearch);

// ---- Sync ----

async function triggerSync(fuente = null) {
  const btn = $('btnSync');
  btn.disabled = true;
  btn.innerHTML = '<div class="spinner" style="width:16px;height:16px;border-width:2px;margin-right:.3rem"></div> Sincronizando...';

  const dot = $('syncDot');
  dot.className = 'sync-dot syncing';
  $('syncLabel').textContent = 'Sincronizando...';

  try {
    const body = fuente ? { fuente } : {};
    const res = await fetch('/api/sync', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      const err = await res.json();
      throw new Error(err.error || 'Error desconocido');
    }

    showToast('Sincronización iniciada. Los datos se actualizarán en breve.', 'info', 5000);
    pollSyncStatus();
  } catch (err) {
    showToast(`Error al sincronizar: ${err.message}`, 'error');
    btn.disabled = false;
    btn.innerHTML = '<span class="btn-icon">↻</span> Actualizar datos';
    dot.className = 'sync-dot error';
    $('syncLabel').textContent = 'Error en sync';
  }
}

function pollSyncStatus() {
  if (state.syncPolling) clearInterval(state.syncPolling);

  let attempts = 0;
  const maxAttempts = 60; // Poll max 5 minutes (5s interval)

  state.syncPolling = setInterval(async () => {
    attempts++;
    if (attempts > maxAttempts) {
      clearInterval(state.syncPolling);
      resetSyncUI();
      showToast('La sincronización tardó demasiado. Revisa los datos.', 'warn');
      return;
    }

    try {
      const status = await apiFetch('/api/sync/status');
      if (!status.running) {
        clearInterval(state.syncPolling);
        resetSyncUI();

        const lastSync = status.lastSyncs[0];
        if (lastSync) {
          const msg = lastSync.resultado === 'ok'
            ? `Sync completada: ${lastSync.nuevas} nuevas, ${lastSync.actualizadas} actualizadas`
            : `Sync finalizada: ${lastSync.resultado}`;
          showToast(msg, lastSync.errores > 0 ? 'warn' : 'success');
        }

        // Reload data
        await Promise.all([loadAyudas(), loadStats(), loadCategorias()]);
      }
    } catch (err) {
      // Ignore poll errors
    }
  }, 5000);
}

function resetSyncUI() {
  const btn = $('btnSync');
  btn.disabled = false;
  btn.innerHTML = '<span class="btn-icon">↻</span> Actualizar datos';
  const dot = $('syncDot');
  dot.className = 'sync-dot';
  $('syncLabel').textContent = 'Datos actualizados';
}

// ---- Init ----

async function init() {
  bindFilters();
  await Promise.all([loadStats(), loadCategorias()]);
  await loadAyudas();

  // Check if initial sync is running
  try {
    const status = await apiFetch('/api/sync/status');
    if (status.running) {
      showToast('Sincronización inicial en progreso...', 'info', 8000);
      const dot = $('syncDot');
      dot.className = 'sync-dot syncing';
      $('syncLabel').textContent = 'Sincronizando...';
      const btn = $('btnSync');
      btn.disabled = true;
      btn.innerHTML = '<div class="spinner" style="width:16px;height:16px;border-width:2px;margin-right:.3rem"></div> Sincronizando...';
      pollSyncStatus();
    }
  } catch (_) {}
}

init();
