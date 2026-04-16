/**
 * Scraper para las webs oficiales del Concello de Vigo:
 * - https://hoxe.vigo.org/oconcello/economica23_subvencions.php?lang=cas
 * - https://sede.vigo.org/expedientes/tramites/tramitescat.jsp?id=197&lang=es
 * - https://transparencia.vigo.org/?id=115&tipo=ele&ita=0&lang=es
 */

const axios = require('axios');
const cheerio = require('cheerio');

const SOURCES = [
  {
    url: 'https://hoxe.vigo.org/oconcello/economica23_subvencions.php?lang=cas',
    name: 'hoxe.vigo.org - Subvenciones',
    parser: parseHoxeVigo,
  },
  {
    url: 'https://sede.vigo.org/expedientes/tramites/tramitescat.jsp?id=197&lang=es',
    name: 'sede.vigo.org - Trámites',
    parser: parseSede,
  },
  {
    url: 'https://transparencia.vigo.org/?id=115&tipo=ele&ita=0&lang=es',
    name: 'transparencia.vigo.org',
    parser: parseTransparencia,
  },
];

const client = axios.create({
  timeout: 20000,
  headers: {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/121.0.0.0 Safari/537.36',
    'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
    'Accept-Language': 'es-ES,es;q=0.9,gl;q=0.8',
    'Accept-Encoding': 'gzip, deflate, br',
    'Connection': 'keep-alive',
    'Upgrade-Insecure-Requests': '1',
  },
  maxRedirects: 5,
});

/**
 * Determina estado según fechas encontradas en texto
 */
function calcularEstado(fechaApertura, fechaCierre) {
  const hoy = new Date();
  hoy.setHours(0, 0, 0, 0);

  const parseLocalDate = (str) => {
    if (!str) return null;
    const m = str.match(/(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})/);
    if (m) return new Date(parseInt(m[3]), parseInt(m[2]) - 1, parseInt(m[1]));
    const m2 = str.match(/(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})/);
    if (m2) return new Date(parseInt(m2[1]), parseInt(m2[2]) - 1, parseInt(m2[3]));
    return null;
  };

  if (fechaCierre) {
    const cierre = parseLocalDate(fechaCierre);
    if (cierre && cierre < hoy) return 'cerrado';
  }
  if (fechaApertura) {
    const apertura = parseLocalDate(fechaApertura);
    if (apertura && apertura > hoy) return 'proximo';
  }
  if (fechaCierre || fechaApertura) return 'abierto';
  return 'desconocido';
}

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

function extractDates(text) {
  const dates = text.match(/\d{1,2}[\/\-]\d{1,2}[\/\-]\d{4}/g) || [];
  return dates;
}

function absoluteUrl(href, baseUrl) {
  if (!href) return null;
  if (href.startsWith('http')) return href;
  try {
    return new URL(href, baseUrl).toString();
  } catch (_) {
    return baseUrl;
  }
}

/**
 * Parser para hoxe.vigo.org/oconcello/economica23_subvencions.php
 */
function parseHoxeVigo(html, sourceUrl) {
  const $ = cheerio.load(html);
  const ayudas = [];

  // Buscar sección de subvenciones
  // Típicamente tablas o listas con datos de subvenciones
  $('table tr').each((i, row) => {
    if (i === 0) return; // Skip header
    const cells = $(row).find('td');
    if (cells.length < 2) return;

    const titulo = $(cells[0]).text().trim() || $(cells[0]).find('a').text().trim();
    if (!titulo || titulo.length < 5) return;

    const enlaceEl = $(cells[0]).find('a');
    const enlace = enlaceEl.attr('href');
    const texto = $(row).text();
    const dates = extractDates(texto);

    ayudas.push({
      titulo,
      descripcion: $(cells[1]).text().trim() || null,
      organismo: 'Concello de Vigo',
      importe_max: cells.length >= 3 ? $(cells[2]).text().trim() || null : null,
      fecha_apertura: dates[0] || null,
      fecha_cierre: dates[1] || dates[0] || null,
      estado: calcularEstado(dates[0], dates[1] || dates[0]),
      categoria: inferirCategoria(titulo),
      enlace_oficial: absoluteUrl(enlace, sourceUrl) || sourceUrl,
      fuente: 'concello',
      tags: ['Concello de Vigo', 'Subvención'],
    });
  });

  // Si no hay tabla, buscar artículos, divs o listas
  if (ayudas.length === 0) {
    $('article, .subvencion, .ayuda, .item, li').each((i, el) => {
      const item = $(el);
      const linkEl = item.find('a').first();
      const titulo = linkEl.text().trim() || item.find('h2, h3, h4, strong').first().text().trim();
      if (!titulo || titulo.length < 5) return;

      const texto = item.text();
      const dates = extractDates(texto);
      const enlace = linkEl.attr('href');

      ayudas.push({
        titulo,
        descripcion: item.find('p').first().text().trim() || null,
        organismo: 'Concello de Vigo',
        importe_max: null,
        fecha_apertura: dates[0] || null,
        fecha_cierre: dates[1] || dates[0] || null,
        estado: calcularEstado(dates[0], dates[1] || dates[0]),
        categoria: inferirCategoria(titulo),
        enlace_oficial: absoluteUrl(enlace, sourceUrl) || sourceUrl,
        fuente: 'concello',
        tags: ['Concello de Vigo', 'hoxe.vigo.org'],
      });
    });
  }

  // Fallback: extraer todos los enlaces con palabras clave
  if (ayudas.length === 0) {
    $('a').each((i, el) => {
      const link = $(el);
      const titulo = link.text().trim();
      const href = link.attr('href');

      if (!titulo || titulo.length < 10) return;
      const keywords = ['subvenc', 'axuda', 'ayuda', 'convoc', 'becas', 'bolsa', 'prestac'];
      if (!keywords.some(k => titulo.toLowerCase().includes(k))) return;

      ayudas.push({
        titulo,
        descripcion: null,
        organismo: 'Concello de Vigo',
        importe_max: null,
        fecha_apertura: null,
        fecha_cierre: null,
        estado: 'desconocido',
        categoria: inferirCategoria(titulo),
        enlace_oficial: absoluteUrl(href, sourceUrl) || sourceUrl,
        fuente: 'concello',
        tags: ['Concello de Vigo', 'hoxe.vigo.org'],
      });
    });
  }

  return ayudas;
}

/**
 * Parser para sede.vigo.org - Trámites categoría 197 (Subvenciones)
 */
function parseSede(html, sourceUrl) {
  const $ = cheerio.load(html);
  const ayudas = [];

  // La sede electrónica suele listar trámites en tabla o lista
  $('table tr, .tramite, .listado-tramites li, .resultado-busqueda').each((i, el) => {
    const item = $(el);
    const linkEl = item.find('a').first();
    const titulo = linkEl.text().trim() || item.find('h3, h4, strong, .nombre').text().trim();

    if (!titulo || titulo.length < 5) return;

    const texto = item.text();
    const dates = extractDates(texto);
    const enlace = linkEl.attr('href');

    // Extraer estado si aparece en texto
    let estadoTexto = 'desconocido';
    const textoLow = texto.toLowerCase();
    if (textoLow.includes('plazo abierto') || textoLow.includes('abierto') || textoLow.includes('en plazo')) estadoTexto = 'abierto';
    else if (textoLow.includes('plazo cerrado') || textoLow.includes('cerrado')) estadoTexto = 'cerrado';
    else if (textoLow.includes('próximo') || textoLow.includes('proximo') || textoLow.includes('previsto')) estadoTexto = 'proximo';
    else estadoTexto = calcularEstado(dates[0], dates[1] || dates[0]);

    ayudas.push({
      titulo,
      descripcion: item.find('.descripcion, .objeto, p').first().text().trim() || null,
      organismo: 'Concello de Vigo - Sede Electrónica',
      importe_max: null,
      fecha_apertura: dates[0] || null,
      fecha_cierre: dates[1] || dates[0] || null,
      estado: estadoTexto,
      categoria: inferirCategoria(titulo),
      enlace_oficial: absoluteUrl(enlace, sourceUrl) || sourceUrl,
      fuente: 'concello',
      tags: ['Concello de Vigo', 'Sede Electrónica', 'Trámite'],
    });
  });

  return ayudas;
}

/**
 * Parser para transparencia.vigo.org - Subvenciones
 */
function parseTransparencia(html, sourceUrl) {
  const $ = cheerio.load(html);
  const ayudas = [];

  // El portal de transparencia suele mostrar tablas de datos
  $('table tr').each((i, row) => {
    if (i === 0) return; // Skip header
    const cells = $(row).find('td');
    if (cells.length < 2) return;

    const titulo = $(cells[0]).text().trim();
    if (!titulo || titulo.length < 5) return;

    const enlaceEl = $(cells[0]).find('a');
    const enlace = enlaceEl.attr('href');
    const texto = $(row).text();
    const dates = extractDates(texto);

    // Buscar importe en alguna celda
    let importe = null;
    cells.each((j, cell) => {
      const txt = $(cell).text().trim();
      if (txt.match(/[\d.,]+\s*[€$]/)) {
        importe = txt;
        return false;
      }
    });

    ayudas.push({
      titulo,
      descripcion: cells.length >= 2 ? $(cells[1]).text().trim() || null : null,
      organismo: 'Concello de Vigo',
      importe_max: importe,
      fecha_apertura: dates[0] || null,
      fecha_cierre: dates[1] || dates[0] || null,
      estado: calcularEstado(dates[0], dates[1] || dates[0]),
      categoria: inferirCategoria(titulo),
      enlace_oficial: absoluteUrl(enlace, sourceUrl) || sourceUrl,
      fuente: 'concello',
      tags: ['Concello de Vigo', 'Transparencia'],
    });
  });

  // Buscar también en listas y bloques
  if (ayudas.length === 0) {
    $('ul li, .item-transparencia, .subvencion-item').each((i, el) => {
      const item = $(el);
      const linkEl = item.find('a').first();
      const titulo = linkEl.text().trim() || item.text().trim().substring(0, 100);

      if (!titulo || titulo.length < 5) return;
      const texto = item.text();
      const dates = extractDates(texto);
      const enlace = linkEl.attr('href');

      ayudas.push({
        titulo,
        descripcion: null,
        organismo: 'Concello de Vigo',
        importe_max: null,
        fecha_apertura: dates[0] || null,
        fecha_cierre: dates[1] || dates[0] || null,
        estado: calcularEstado(dates[0], dates[1] || dates[0]),
        categoria: inferirCategoria(titulo),
        enlace_oficial: absoluteUrl(enlace, sourceUrl) || sourceUrl,
        fuente: 'concello',
        tags: ['Concello de Vigo', 'Transparencia'],
      });
    });
  }

  return ayudas;
}

/**
 * Función principal: scraping de todas las fuentes del Concello
 */
async function scrapeConcello() {
  console.log('[Concello] Iniciando scraping de fuentes oficiales...');
  const allAyudas = [];
  const errors = [];

  for (const source of SOURCES) {
    try {
      console.log(`[Concello] Scraping: ${source.name} (${source.url})`);
      const response = await client.get(source.url);
      const html = response.data;

      const ayudas = source.parser(html, source.url);
      console.log(`[Concello] ${source.name}: ${ayudas.length} ayudas encontradas`);
      allAyudas.push(...ayudas);
    } catch (err) {
      const msg = `Error scraping ${source.name}: ${err.message}`;
      console.error(`[Concello] ${msg}`);
      errors.push(msg);
      // Continuar con la siguiente fuente
    }

    // Pausa entre peticiones
    await new Promise(r => setTimeout(r, 1500));
  }

  // Deduplicar por título
  const seen = new Set();
  const unique = allAyudas.filter(a => {
    const key = a.titulo.toLowerCase().trim();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });

  console.log(`[Concello] Total: ${unique.length} ayudas únicas (de ${allAyudas.length})`);
  return { ayudas: unique, errors };
}

module.exports = { scrapeConcello };
