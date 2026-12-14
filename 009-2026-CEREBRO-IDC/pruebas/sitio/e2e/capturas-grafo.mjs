// @ts-check
/**
 * Capturas del grafo (FORMA §9b) con la foto ficticia de textos largos (`../foto-grafo.mjs`).
 * Uso: `PLAYWRIGHT_CORE=<carpeta> node pruebas/sitio/e2e/capturas-grafo.mjs <carpeta-de-salida> [temprana|completa]`.
 * La salida es una carpeta nueva y vacía, fuera del clon. Imprime el md5 de cada captura.
 */
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { iniciarServidor } from '../servidor.mjs';
import { fotoGrafoTexto } from '../foto-grafo.mjs';
import { abrirNavegador, abrirPagina, reposo, crearProveedor } from './navegador.mjs';
import { crearSalida, md5Archivo, raicesDelClon } from './salida.mjs';

/** Tiempo real que tarda la hoja del panel en terminar de subir (el reloj de la página está detenido). */
const ESPERA_HOJA_MS = 600;

/** @typedef {{archivo: string, ancho: number, alto: number, completa?: boolean, texto130?: boolean, abrir?: string}} Situacion */

/** @type {Situacion[]} */
const TEMPRANAS = [
  { archivo: 'captura-375x812.png', ancho: 375, alto: 812 },
  { archivo: 'captura-375x812-pagina-completa.png', ancho: 375, alto: 812, completa: true },
  { archivo: 'captura-1280x800.png', ancho: 1280, alto: 800, completa: true },
];
/** @type {Situacion[]} */
const FINALES = [
  ...TEMPRANAS,
  { archivo: 'captura-320x640.png', ancho: 320, alto: 640, completa: true },
  { archivo: 'captura-390x844.png', ancho: 390, alto: 844 },
  { archivo: 'captura-375x812-texto130.png', ancho: 375, alto: 812, completa: true, texto130: true },
  { archivo: 'captura-375x812-panel-caja.png', ancho: 375, alto: 812, abrir: 'caja' },
  { archivo: 'captura-375x812-linea-encendida.png', ancho: 375, alto: 812, abrir: 'linea' },
];

/** @param {any} navegador @param {string} carpeta @param {Situacion} s */
async function capturar(navegador, carpeta, s) {
  const ctl = crearProveedor(fotoGrafoTexto());
  const servidor = await iniciarServidor({ foto: ctl.proveedor });
  const p = await abrirPagina(navegador, servidor, { ancho: s.ancho, alto: s.alto, escala: 2, sinCsp: s.texto130 === true });
  try {
    await p.ir();
    await reposo(p.page);
    if (s.texto130) await p.page.addStyleTag({ content: 'html{font-size:130%}' });
    if (s.abrir === 'caja') await p.page.locator('#grafo g.caja').nth(2).click();
    if (s.abrir === 'linea') await p.page.locator('#grafo .zona.viva').first().click({ force: true });
    if (s.abrir !== undefined) await new Promise((ok) => { setTimeout(ok, ESPERA_HOJA_MS); });
    const ruta = join(carpeta, s.archivo);
    await p.page.screenshot({ path: ruta, fullPage: s.completa === true });
    return ruta;
  } finally {
    await p.contexto.close();
    await servidor.cerrar();
  }
}

/** @param {{salida: string, modo?: 'temprana' | 'completa'}} o */
export async function capturasGrafo({ salida, modo = 'completa' }) {
  const carpeta = crearSalida(salida, raicesDelClon(fileURLToPath(import.meta.url)));
  const navegador = await abrirNavegador();
  try {
    const hechos = [];
    for (const s of modo === 'temprana' ? TEMPRANAS : FINALES) {
      const ruta = await capturar(navegador, carpeta, s);
      hechos.push({ archivo: ruta, md5: md5Archivo(ruta) });
    }
    return hechos;
  } finally {
    await navegador.close();
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const hechos = await capturasGrafo({ salida: String(process.argv[2]), modo: process.argv[3] === 'temprana' ? 'temprana' : 'completa' });
  for (const h of hechos) process.stdout.write(`${h.md5}  ${h.archivo}\n`);
}
