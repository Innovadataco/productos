// @ts-check
/**
 * Capturas del Home, del Control de operación y del Mapa vivo (con la barra de tableros) en apaisado y en vertical, con datos inventados.
 * Uso: `PLAYWRIGHT_CORE=<carpeta> node pruebas/sitio/e2e/capturas-home.mjs <carpeta-de-salida>`.
 * La salida es una carpeta nueva y vacía, fuera del clon (los PNG no se versionan). Imprime el md5 de cada captura y cuánto se desplaza la página.
 */
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { abrirNavegador, reposo } from './navegador.mjs';
import { crearSalida, md5Archivo, raicesDelClon } from './salida.mjs';
import { ANCHO_APAISADO, ALTO_APAISADO, ANCHO_VERTICAL, ALTO_VERTICAL, ESPERA_MS, conTableros, hastaHomeListo, hastaBarraLista, medirPagina } from './tableros-apoyo.mjs';

const ESCALA = 2;
/** Las tres paginas: nombre del archivo, ruta y un id que solo ella tiene. */
const PAGINAS = Object.freeze([
  Object.freeze({ nombre: 'home', ruta: '/', id: 'home-saludo' }),
  Object.freeze({ nombre: 'operacion', ruta: '/index.html', id: 'titulo-pagina' }),
  Object.freeze({ nombre: 'mapa', ruta: '/monitor.html', id: 'mv-titulo' }),
]);
const TAMANOS = Object.freeze([[ANCHO_APAISADO, ALTO_APAISADO], [ANCHO_VERTICAL, ALTO_VERTICAL]]);

/**
 * @param {any} navegador
 * @param {string} carpeta
 * @param {typeof PAGINAS[number]} pag
 * @param {number} ancho
 * @param {number} alto
 * @returns {Promise<{archivo: string, desbordeY: number}>}
 */
async function capturar(navegador, carpeta, pag, ancho, alto) {
  const archivo = join(carpeta, `${pag.nombre}-${ancho}x${alto}.png`);
  return conTableros(navegador, { ancho, alto, escala: ESCALA }, async ({ page, ir }) => {
    await ir(pag.ruta);
    await page.waitForSelector(`#${pag.id}`, { timeout: ESPERA_MS });
    if (pag.nombre === 'home') await hastaHomeListo(page);
    else await hastaBarraLista(page);
    await reposo(page);
    if (pag.nombre === 'mapa') await page.waitForFunction(() => !document.body.classList.contains('mv-cargando'), null, { timeout: ESPERA_MS });
    await page.screenshot({ path: archivo });
    return { archivo, desbordeY: (await medirPagina(page)).desbordeY };
  });
}

/** @param {{salida: string}} o */
export async function capturasHome({ salida }) {
  const carpeta = crearSalida(salida, raicesDelClon(fileURLToPath(import.meta.url)));
  const navegador = await abrirNavegador();
  try {
    const hechos = [];
    for (const pag of PAGINAS) {
      for (const [ancho, alto] of TAMANOS) {
        const { archivo, desbordeY } = await capturar(navegador, carpeta, pag, ancho, alto);
        hechos.push({ archivo, md5: md5Archivo(archivo), desbordeY });
      }
    }
    return hechos;
  } finally {
    await navegador.close();
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const hechos = await capturasHome({ salida: String(process.argv[2]) });
  for (const h of hechos) process.stdout.write(`${h.md5}  ${h.archivo}  (desplazamiento vertical: ${h.desbordeY} px)\n`);
}
