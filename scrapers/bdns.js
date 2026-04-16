/**
 * Scraper para la Base de Datos Nacional de Subvenciones (BDNS)
 * URL base: https://www.infosubvenciones.es/bdnstrans/GE/es/convocatorias
 *
 * La API devuelve JSON con paginación. Filtramos por concedentes
 * que contengan "Vigo" o "Concello de Vigo".
 */

const axios = require('axios');
const cheerio = require('cheerio');

const BASE_URL = 'https://www.infosubvenciones.es/bdnstrans/GE/es/convocatorias';

// Axios con headers de navegador real para evitar bloqueos
const client = axios.create({
  timeout: 30000,
  headers: {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/121.0.0.0 Safari/537.36',
    'Accept': 'application/json, text/html, */*',
    'Accept-Language': 'es-ES,es;q=0.9',
    'Referer': 'https://www.infosubvenciones.es/',
  },
  maxRedirects: 5,
});

/**
 * Determina el estado de una ayuda según sus fechas
 */
function calcularEstado(fechaApertura, fechaCierre) {
  const hoy = new Date();
  hoy.setHours(0, 0, 0, 0);

  if (fechaCierre) {
    const cierre = parseDate(fechaCierre);
    if (cierre && cierre < hoy) return 'cerrado';
  }
  if (fechaApertura) {
    const apertura = parseDate(fechaApertura);
    if (apertura && apertura > hoy) return 'proximo';
  }
  if (fechaCierre || fechaApertura) return 'abierto';
  return 'desconocido';
}

function parseDate(dateStr) {
  if (!dateStr) return null;
  // Formatos posibles: DD/MM/YYYY, YYYY-MM-DD, DD-MM-YYYY
  const formats = [
    /^(\d{2})\/(\d{2})\/(\d{4})$/,  // DD/MM/YYYY
    /^(\d{4})-(\d{2})-(\d{2})$/,    // YYYY-MM-DD
    /^(\d{2})-(\d{2})-(\d{4})$/,    // DD-MM-YYYY
  ];

  for (const fmt of formats) {
    const m = dateStr.match(fmt);
    if (m) {
      if (fmt === formats[0]) return new Date(m[3], m[2] - 1, m[1]);
      if (fmt === formats[1]) return new Date(m[1], m[2] - 1, m[3]);
      if (fmt === formats[2]) return new Date(m[3], m[2] - 1, m[1]);
    }
  }
  return null;
}

/**
 * Infiere categorías a partir del título/descripción
 */
function inferirCategoria(texto) {
  if (!texto) return 'General';
  const t = texto.toLowerCase();
  if (t.includes('empleo') || t.includes('traballo') || t.includes('emprego') || t.includes('contratac')) return 'Empleo';
  if (t.includes('cultura') || t.includes('cultural') || t.includes('arte')) return 'Cultura';
  if (t.includes('deporte') || t.includes('sport') || t.includes('atletism')) return 'Deporte';
  if (t.includes('educac') || t.includes('formac') || t.includes('beca') || t.includes('estudio')) return 'Educación';
  if (t.includes('social') || t.includes('dependencia') || t.includes('discapac') || t.includes('mayor')) return 'Servicios Sociales';
  if (t.includes('empresa') || t.includes('pyme') || t.includes('autónomo') || t.includes('negocio') || t.includes('comercio')) return 'Empresas y Autónomos';
  if (t.includes('medio ambiente') || t.includes('ecolog') || t.includes('sostenib') || t.includes('clima')) return 'Medio Ambiente';
  if (t.includes('vivienda') || t.includes('habitab') || t.includes('rehabilit')) return 'Vivienda';
  if (t.includes('turismo') || t.includes('hostelería') || t.includes('hostal')) return 'Turismo';
  if (t.includes('innovac') || t.includes('tecnolog') || t.includes('digital') || t.includes('i+d')) return 'Innovación';
  if (t.includes('agric') || t.includes('ganader') || t.includes('pesca') || t.includes('marisq')) return 'Agricultura y Pesca';
  return 'General';
}

/**
 * Extrae el importe de un texto libre
 */
function normalizarImporte(texto) {
  if (!texto) return null;
  // Busca patrones como "50.000 €", "50.000,00€", "50000 euros"
  const match = texto.match(/[\d.,]+\s*[€$]?(?:\s*euros?)?/i);
  return match ? match[0].trim() : texto.trim();
}

/**
 * Intenta parsear la respuesta como JSON (la API BDNS puede devolver JSON o HTML)
 */
async function fetchBDNSPage(pageNumber = 0, pageSize = 50) {
  const params = new URLSearchParams({
    vpd: 'GE',
    tipoBeneficiario: '1',
    pageSize: String(pageSize),
    pageNumber: String(pageNumber),
    ordenacion: 'fechaFinPresentacion,DESC',
  });

  const url = `${BASE_URL}?${params.toString()}`;
  console.log(`[BDNS] Fetching page ${pageNumber}: ${url}`);

  const response = await client.get(url, {
    headers: {
      Accept: 'application/json, text/javascript, */*',
      'X-Requested-With': 'XMLHttpRequest',
    },
  });

  const contentType = response.headers['content-type'] || '';

  // Intentar parsear como JSON directamente
  if (typeof response.data === 'object' && response.data !== null) {
    return { type: 'json', data: response.data };
  }

  const text = typeof response.data === 'string' ? response.data : JSON.stringify(response.data);

  // Intentar parse manual de JSON
  try {
    const parsed = JSON.parse(text);
    return { type: 'json', data: parsed };
  } catch (_) {
    // Si falla, devolver como HTML
    return { type: 'html', data: text };
  }
}

/**
 * Parsea una página JSON de la BDNS
 */
function parseJsonResponse(data) {
  const ayudas = [];

  // La BDNS puede devolver distintas estructuras
  let items = [];
  if (Array.isArray(data)) {
    items = data;
  } else if (data.convocatorias) {
    items = data.convocatorias;
  } else if (data.content) {
    items = data.content;
  } else if (data.data) {
    items = Array.isArray(data.data) ? data.data : [data.data];
  } else if (data.listConvocatorias) {
    items = data.listConvocatorias;
  }

  for (const item of items) {
    // Filtrar por Vigo
    const concedente = (item.nombreConcedente || item.concedente || item.organismo || item.organo || '').toLowerCase();
    const titulo = item.titulo || item.denominacion || item.descripcion || item.nombre || '';

    if (!concedente.includes('vigo') && !titulo.toLowerCase().includes('vigo')) continue;

    const fechaApertura = item.fechaInicioSolicitud || item.fechaApertura || item.fechaInicio || null;
    const fechaCierre = item.fechaFinSolicitud || item.fechaCierre || item.fechaFin || null;

    ayudas.push({
      titulo: titulo,
      descripcion: item.objeto || item.descripcion || item.observaciones || null,
      organismo: item.nombreConcedente || item.concedente || item.organismo || 'Concello de Vigo',
      importe_max: normalizarImporte(item.importeTotal || item.presupuesto || item.dotacion || item.importe || null),
      fecha_apertura: fechaApertura,
      fecha_cierre: fechaCierre,
      estado: calcularEstado(fechaApertura, fechaCierre),
      categoria: inferirCategoria(titulo),
      enlace_oficial: item.urlBdns || item.url || item.enlace || `https://www.infosubvenciones.es/bdnstrans/GE/es/convocatorias`,
      fuente: 'bdns',
      tags: ['BDNS', 'Subvención'],
    });
  }

  const totalPages = data.totalPages || data.totalPaginas || data.numPages || null;
  const totalElements = data.totalElements || data.total || data.totalRegistros || null;

  return { ayudas, totalPages, totalElements };
}

/**
 * Parsea una página HTML de la BDNS usando Cheerio
 */
function parseHtmlResponse(html) {
  const $ = cheerio.load(html);
  const ayudas = [];

  // Intentar extraer tabla de convocatorias
  $('table tr, .convocatoria, .ayuda-item, article').each((i, el) => {
    const row = $(el);
    const texto = row.text().trim();

    if (!texto || texto.length < 10) return;

    // Buscar filas con texto relacionado con Vigo
    if (!texto.toLowerCase().includes('vigo') && !texto.toLowerCase().includes('pontevedra')) return;

    const titulo = row.find('td:first-child, .titulo, h3, h4, a').first().text().trim() ||
      row.find('a').first().text().trim();
    if (!titulo) return;

    const enlace = row.find('a').first().attr('href');
    const fechas = texto.match(/\d{2}\/\d{2}\/\d{4}/g) || [];

    ayudas.push({
      titulo,
      descripcion: row.find('.descripcion, .objeto, td:nth-child(2)').text().trim() || null,
      organismo: row.find('.concedente, td:nth-child(3)').text().trim() || 'BDNS',
      importe_max: normalizarImporte(row.find('.importe, td:nth-child(4)').text().trim()) || null,
      fecha_apertura: fechas[0] || null,
      fecha_cierre: fechas[1] || fechas[0] || null,
      estado: calcularEstado(fechas[0], fechas[1] || fechas[0]),
      categoria: inferirCategoria(titulo),
      enlace_oficial: enlace ? (enlace.startsWith('http') ? enlace : `https://www.infosubvenciones.es${enlace}`) : BASE_URL,
      fuente: 'bdns',
      tags: ['BDNS', 'Subvención'],
    });
  });

  return { ayudas, totalPages: null, totalElements: null };
}

/**
 * Intenta diferentes estrategias de búsqueda en BDNS
 */
async function fetchWithFallback() {
  const allAyudas = [];
  const errors = [];

  // Estrategia 1: Búsqueda paginada estándar
  try {
    let page = 0;
    let maxPages = 3; // Limitar para no sobrecargar

    while (page < maxPages) {
      const result = await fetchBDNSPage(page, 50);

      let parsed;
      if (result.type === 'json') {
        parsed = parseJsonResponse(result.data);
      } else {
        parsed = parseHtmlResponse(result.data);
      }

      allAyudas.push(...parsed.ayudas);

      if (parsed.totalPages !== null) {
        maxPages = Math.min(parsed.totalPages, 3);
      }

      if (parsed.ayudas.length === 0) break;
      page++;

      // Pequeña pausa para no sobrecargar el servidor
      await new Promise(r => setTimeout(r, 1000));
    }
  } catch (err) {
    errors.push(`Estrategia 1 fallida: ${err.message}`);
    console.error('[BDNS] Error en estrategia 1:', err.message);
  }

  // Estrategia 2: Búsqueda directa por nombre "Vigo"
  if (allAyudas.length === 0) {
    try {
      const params = new URLSearchParams({
        vpd: 'GE',
        concedente: 'Vigo',
        pageSize: '50',
        pageNumber: '0',
      });
      const response = await client.get(`${BASE_URL}?${params}`);
      const data = typeof response.data === 'string' ? response.data : JSON.stringify(response.data);

      try {
        const parsed = parseJsonResponse(JSON.parse(data));
        allAyudas.push(...parsed.ayudas);
      } catch (_) {
        const parsed = parseHtmlResponse(data);
        allAyudas.push(...parsed.ayudas);
      }
    } catch (err) {
      errors.push(`Estrategia 2 fallida: ${err.message}`);
      console.error('[BDNS] Error en estrategia 2:', err.message);
    }
  }

  // Estrategia 3: API alternativa de BDNS con beneficiarios personas físicas
  if (allAyudas.length === 0) {
    try {
      const altParams = new URLSearchParams({
        vpd: 'GE',
        tipoBeneficiario: '3', // personas jurídicas
        pageSize: '50',
        pageNumber: '0',
      });
      const response = await client.get(`${BASE_URL}?${altParams}`);
      const text = typeof response.data === 'string' ? response.data : JSON.stringify(response.data);

      let parsed;
      try {
        parsed = parseJsonResponse(JSON.parse(text));
      } catch (_) {
        parsed = parseHtmlResponse(text);
      }

      // Filtrar sólo los que mencionen Vigo
      const vigItems = parsed.ayudas.filter(a =>
        (a.organismo || '').toLowerCase().includes('vigo') ||
        (a.titulo || '').toLowerCase().includes('vigo')
      );
      allAyudas.push(...vigItems);
    } catch (err) {
      errors.push(`Estrategia 3 fallida: ${err.message}`);
      console.error('[BDNS] Error en estrategia 3:', err.message);
    }
  }

  return { ayudas: allAyudas, errors };
}

/**
 * Función principal exportada
 */
async function scrapeBDNS() {
  console.log('[BDNS] Iniciando scraping...');
  const { ayudas, errors } = await fetchWithFallback();
  console.log(`[BDNS] Encontradas ${ayudas.length} ayudas de Vigo`);
  if (errors.length > 0) {
    console.warn('[BDNS] Errores encontrados:', errors);
  }
  return { ayudas, errors };
}

module.exports = { scrapeBDNS };
