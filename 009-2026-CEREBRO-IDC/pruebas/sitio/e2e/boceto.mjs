// @ts-check
/**
 * Capturas del boceto (FORMA §10): la página con la foto ficticia, en seis situaciones.
 * Uso: `PLAYWRIGHT_CORE=<carpeta> node pruebas/sitio/e2e/boceto.mjs [carpeta-de-salida]`.
 * La salida es obligatoria: el argumento (carpeta exacta) o la variable `CEREBRO_BOCETOS`
 * (carpeta base, a la que se agrega `f3-<AAAAMMDD-HHMM>` con la hora de Bogotá). Sin ninguna, falla.
 * La salida nunca puede estar dentro del clon, que se calcula desde la ubicación de este archivo.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { iniciarServidor } from '../servidor.mjs';
import { abrirNavegador, abrirPagina, reposo, crearProveedor } from './navegador.mjs';
import { crearSalida, md5Archivo, raicesDelClon, resolverDestino } from './salida.mjs';

const FOTO = readFileSync(new URL('../foto-pagina.ficticio.json', import.meta.url), 'utf8');

/** @param {string} generada @returns {string} */
const fotoGenerada = (generada) => JSON.stringify({ ...JSON.parse(FOTO), generada });

/** Situaciones del boceto: nombre del archivo, tamaño y cómo responde `/foto.json`. */
const SITUACIONES = Object.freeze([
  { archivo: '01-escritorio-nominal.png', ancho: 1280, alto: 800, foto: { estado: 200, cuerpo: FOTO } },
  { archivo: '02-escritorio-1024.png', ancho: 1024, alto: 768, foto: { estado: 200, cuerpo: FOTO } },
  { archivo: '03-foto-vieja.png', ancho: 1280, alto: 800, foto: { estado: 200, cuerpo: fotoGenerada('2026-12-17T09:46-05:00') } },
  { archivo: '04-sin-foto.png', ancho: 1280, alto: 800, foto: { estado: 404, cuerpo: '' } },
  { archivo: '05-cargando.png', ancho: 1280, alto: 800, foto: { estado: 200, cuerpo: FOTO }, retener: true },
  { archivo: '06-celular-375.png', ancho: 375, alto: 812, foto: { estado: 200, cuerpo: FOTO } },
]);

/**
 * @param {any} navegador
 * @param {string} carpeta
 * @param {typeof SITUACIONES[number]} s
 */
async function capturar(navegador, carpeta, s) {
  const ctl = crearProveedor(s.foto.cuerpo);
  ctl.estado = s.foto.estado;
  /** @type {() => void} */ let soltar = () => {};
  if ('retener' in s) ctl.compuerta = new Promise((ok) => { soltar = () => ok(undefined); });
  const servidor = await iniciarServidor({ foto: ctl.proveedor });
  const p = await abrirPagina(navegador, servidor, { ancho: s.ancho, alto: s.alto });
  try {
    await p.ir();
    if (!('retener' in s)) await reposo(p.page);
    const ruta = join(carpeta, s.archivo);
    await p.page.screenshot({ path: ruta, fullPage: true });
    return ruta;
  } finally {
    soltar();
    await p.contexto.close();
    await servidor.cerrar();
  }
}

/**
 * Genera las capturas en `salida` y devuelve cada archivo con su md5.
 * @param {{salida: string, prohibidas: string[], navegador?: any}} o
 * @returns {Promise<{archivo: string, md5: string}[]>}
 */
export async function generarBoceto({ salida, prohibidas, navegador }) {
  const carpeta = crearSalida(salida, prohibidas);
  const propio = navegador === undefined;
  const nav = navegador ?? await abrirNavegador();
  try {
    const resultados = [];
    for (const s of SITUACIONES) {
      const ruta = await capturar(nav, carpeta, s);
      resultados.push({ archivo: ruta, md5: md5Archivo(ruta) });
    }
    return resultados;
  } finally {
    if (propio) await nav.close();
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const salida = resolverDestino({ argumento: process.argv[2], entorno: process.env, ahoraMs: Date.now() });
  const prohibidas = raicesDelClon(fileURLToPath(import.meta.url));
  const hechos = await generarBoceto({ salida, prohibidas });
  for (const h of hechos) process.stdout.write(`${h.md5}  ${h.archivo}\n`);
}
