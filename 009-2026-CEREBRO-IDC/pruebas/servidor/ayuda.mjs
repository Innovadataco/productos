// Ayudas de las pruebas del servidor de producción: temporales, peticiones crudas y encabezados esperados.
import { mkdtemp, mkdir, writeFile, rm, realpath, chmod } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { connect } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { arrancar, cerrar } from '../../servidor/servidor.mjs';
import { formatearAcceso } from '../../servidor/credenciales.mjs';

/** Credenciales claramente inventadas y N bajo para que las pruebas sean rápidas. */
export const USUARIO_PRUEBA = 'usuario-prueba';
export const CLAVE_PRUEBA = 'clave-de-prueba-inventada';
export const PARAMETROS_PRUEBA = Object.freeze({ N: 2 ** 14, r: 8, p: 1 });
export const basic = (usuario, clave) => `Basic ${Buffer.from(`${usuario}:${clave}`, 'utf8').toString('base64')}`;
export const AUTORIZACION = basic(USUARIO_PRUEBA, CLAVE_PRUEBA);

/** Escribe un archivo de acceso de prueba (modo 600 por omisión) y devuelve su ruta. */
export async function crearArchivoAcceso(dir, { modo = 0o600, texto } = {}) {
  const ruta = join(dir, 'acceso');
  const contenido = texto ?? `${await formatearAcceso(USUARIO_PRUEBA, CLAVE_PRUEBA, PARAMETROS_PRUEBA)}\n`;
  await rm(ruta, { force: true });
  await writeFile(ruta, contenido);
  await chmod(ruta, modo);
  return ruta;
}

const ESPERA_MAXIMA_MS = 8 * 1000;
export const RUTA_HEADERS = new URL('../../sitio/_headers', import.meta.url);
export const NOMBRES_OBLIGATORIOS = [
  'Content-Security-Policy',
  'X-Frame-Options',
  'Referrer-Policy',
  'X-Content-Type-Options',
  'X-Robots-Tag',
];

/** Encabezados esperados, leídos con un análisis mínimo e independiente del sitio/_headers real. */
export function encabezadosEsperados() {
  const lineas = readFileSync(RUTA_HEADERS, 'utf8').split('\n').slice(1).filter((l) => l.trim() !== '');
  return Object.fromEntries(lineas.map((l) => {
    const i = l.indexOf(':');
    return [l.slice(0, i).trim().toLowerCase(), l.slice(i + 1).trim()];
  }));
}

/** Crea una raíz temporal (ya resuelta: en macOS /var es enlace) con los archivos dados. */
export async function crearRaiz(archivos = {}) {
  const base = await realpath(await mkdtemp(join(tmpdir(), 'cerebro-srv-')));
  const raiz = join(base, 'raiz');
  await mkdir(raiz);
  for (const [ruta, contenido] of Object.entries(archivos)) {
    const destino = join(raiz, ruta);
    await mkdir(join(destino, '..'), { recursive: true });
    await writeFile(destino, contenido);
  }
  return { base, raiz, borrar: () => rm(base, { recursive: true, force: true }) };
}

/** Arranca un servidor sobre una raíz temporal y devuelve todo lo necesario para limpiar. */
export async function conServidor(archivos, opciones = {}) {
  const t = await crearRaiz(archivos);
  const acceso = opciones.acceso ?? await crearArchivoAcceso(t.base);
  const servidor = await arrancar({ raiz: t.raiz, puerto: 0, acceso, ...opciones });
  return {
    ...t,
    servidor,
    puerto: servidor.address().port,
    cerrar: async () => { await cerrar(servidor); await t.borrar(); },
  };
}

/** Envía bytes crudos y devuelve la respuesta analizada. */
export function pedirCrudo(puerto, texto) {
  return new Promise((resolver, rechazar) => {
    const trozos = [];
    const s = connect({ port: puerto, host: '127.0.0.1' }, () => s.write(texto));
    s.on('data', (d) => trozos.push(d));
    s.on('error', rechazar);
    s.on('close', () => resolver(analizar(Buffer.concat(trozos))));
    s.setTimeout(ESPERA_MAXIMA_MS, () => s.destroy(new Error('espera agotada')));
  });
}

function analizar(buf) {
  const corteBytes = buf.indexOf('\r\n\r\n');
  const texto = buf.toString('latin1');
  const corte = texto.indexOf('\r\n\r\n');
  const cabeza = corte < 0 ? texto : texto.slice(0, corte);
  const cuerpo = corteBytes < 0 ? '' : buf.subarray(corteBytes + 4).toString('utf8');
  const [linea, ...resto] = cabeza.split('\r\n');
  const encabezados = Object.fromEntries(resto.map((l) => {
    const i = l.indexOf(':');
    return [l.slice(0, i).toLowerCase(), l.slice(i + 1).trim()];
  }));
  return { estado: Number(linea.split(' ')[1]), linea, encabezados, cuerpo };
}

/** Pide una ruta cruda con el método dado, cerrando la conexión al terminar. */
export function pedir(puerto, ruta, metodo = 'GET', { autorizacion = AUTORIZACION } = {}) {
  const auth = autorizacion === null ? '' : `Authorization: ${autorizacion}\r\n`;
  return pedirCrudo(puerto, `${metodo} ${ruta} HTTP/1.1\r\nHost: x\r\n${auth}Connection: close\r\n\r\n`);
}
