/**
 * Almacen del historial del Monitor de trabajo: `<estado>/historial/AAAA-MM-DD.json` (un archivo por dia de
 * Bogota) con `{version: 1, eventos: [...]}`, fuera del repo y de la entrega. La carpeta es modo 700 y se valida
 * como la de estado (`carpetaValida`: no es enlace, es del usuario, sin permisos para grupo ni otros); el archivo,
 * modo 600 y escritura atomica. Solo se escribe el archivo del dia, y solo si hay eventos nuevos.
 *
 * Cada evento es `{ms, proyecto, tipo, etapa, rol, titulo}` (sin sha, ruta ni id): pasa por `enmascararTexto` y por
 * `validarEventoHistorial` ANTES de escribir; el que no valida se descarta. Un dia que falta, esta corrupto o pasa
 * el tope (2000 eventos y 512 KiB) se ignora con la linea fija `aviso: historial ilegible` y se rehace desde la
 * memoria del proceso. La poda de mas de `RETENCION_DIAS` dias corre al arrancar y al cambiar de dia: solo nombres
 * exactos de archivos regulares del directorio, nunca un enlace. Un fallo del almacen no lanza: devuelve `ok: false`.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { carpetaValida } from './estado.mjs';
import { escribirAtomico } from './atomico.mjs';
import { abrirRegular } from './lectura.mjs';
import { enmascararTexto } from './direcciones.mjs';
import { generada, inicioDiaBogota, fechaValida } from './tiempo.mjs';
import { cortar } from './texto.mjs';
import { RETENCION_DIAS, DIA_MS } from './constantes.mjs';
import { validarEventoHistorial, validarHistorial } from '../sitio/esquema/validar-monitor.mjs';
import { HISTORIAL_EVENTOS_MAX, HISTORIAL_TAMANO_MAX_BYTES, HISTORIAL_VERSION, MONITOR_TOPE_TEXTO } from '../sitio/esquema/monitor-esquema.mjs';

/** La linea fija de un dia que no se pudo leer o de una carpeta que no vale. */
export const AVISO_HISTORIAL = 'aviso: historial ilegible';

const SUBCARPETA = 'historial';
const MODO_CARPETA = 0o700;
const MODO_ARCHIVO = 0o600;
const RE_ARCHIVO_DIA = /^([0-9]{4}-[0-9]{2}-[0-9]{2})\.json$/;
const FALLO = Object.freeze({ ok: false, escrito: false });

/** @returns {string} `AAAA-MM-DD` de Bogota */
const fechaDe = (ms) => generada(ms).slice(0, 10);

/** El evento con SOLO sus seis campos y el titulo enmascarado; `null` si no valida. */
function normalizar(e) {
  if (e === null || typeof e !== 'object') return null;
  const titulo = typeof e.titulo === 'string' ? cortar(enmascararTexto(e.titulo), MONITOR_TOPE_TEXTO) : null;
  const limpio = {
    ms: e.ms, proyecto: e.proyecto ?? null, tipo: e.tipo, etapa: e.etapa ?? null, rol: e.rol ?? null, titulo: titulo === '' ? null : titulo,
  };
  return validarEventoHistorial(limpio).ok ? limpio : null;
}

const claveDe = (e) => JSON.stringify([e.ms, e.proyecto, e.tipo, e.etapa, e.rol, e.titulo]);

/** La carpeta del historial: existe en modo 700 y vale, o se crea. @returns {Promise<boolean>} */
async function asegurarCarpeta(dir, carpeta) {
  if (!(await carpetaValida(dir))) return false;
  const st = await fs.lstat(carpeta).catch((err) => (err?.code === 'ENOENT' ? undefined : null));
  if (st === null) return false;
  if (st === undefined) {
    await fs.mkdir(carpeta, { mode: MODO_CARPETA });
    await fs.chmod(carpeta, MODO_CARPETA);
  }
  return carpetaValida(carpeta);
}

/** Borra los archivos de dia de mas de `RETENCION_DIAS`: solo nombres exactos, archivos regulares, nunca un enlace. */
async function podar(carpeta, ahoraMs) {
  const corte = fechaDe(inicioDiaBogota(ahoraMs) - RETENCION_DIAS * DIA_MS);
  const nombres = await fs.readdir(carpeta).catch(() => []);
  for (const nombre of nombres) {
    const m = RE_ARCHIVO_DIA.exec(nombre);
    if (m === null || m[1] >= corte) continue;
    const ruta = path.join(carpeta, nombre);
    const st = await fs.lstat(ruta).catch(() => null);
    if (st?.isFile() === true) await fs.rm(ruta, { force: true }).catch(() => {});
  }
}

/** @returns {Promise<{estado: 'ausente'|'bloqueado'|'ilegible'|'ok', eventos: object[]}>} el archivo del dia tal como esta en disco */
async function leerDia(ruta) {
  const st = await fs.lstat(ruta).catch((err) => (err?.code === 'ENOENT' ? undefined : null));
  if (st === undefined) return { estado: 'ausente', eventos: [] };
  if (st === null || !st.isFile()) return { estado: 'bloqueado', eventos: [] };
  const abierto = await abrirRegular(ruta);
  if (!abierto.ok) return { estado: 'ilegible', eventos: [] };
  const { manejador, st: abierta } = abierto.valor;
  try {
    if (abierta.size > HISTORIAL_TAMANO_MAX_BYTES) return { estado: 'ilegible', eventos: [] };
    const v = validarHistorial(await manejador.readFile({ encoding: 'utf8' }));
    return v.ok ? { estado: 'ok', eventos: [...v.historial.eventos] } : { estado: 'ilegible', eventos: [] };
  } catch {
    return { estado: 'ilegible', eventos: [] };
  } finally {
    await manejador.close().catch(() => {});
  }
}

/** El texto del archivo: los mas nuevos primero, hasta 2000 eventos y hasta 512 KiB. */
function serializar(eventos) {
  const ordenados = [...eventos].sort((a, b) => b.ms - a.ms).slice(0, HISTORIAL_EVENTOS_MAX);
  const base = Buffer.byteLength(JSON.stringify({ version: HISTORIAL_VERSION, eventos: [] }));
  let bytes = base;
  const quedan = [];
  for (const e of ordenados) {
    bytes += Buffer.byteLength(JSON.stringify(e)) + 1;
    if (bytes > HISTORIAL_TAMANO_MAX_BYTES) break;
    quedan.push(e);
  }
  return { texto: JSON.stringify({ version: HISTORIAL_VERSION, eventos: quedan }), quedan };
}

/**
 * @param {{dir: string, registrar?: (linea: string) => void}} datos `dir` es la carpeta de estado (`--estado`)
 * @returns {Readonly<{guardar: (datos: {eventos: ReadonlyArray<object>, ahoraMs: number}) => Promise<{ok: boolean, escrito: boolean}>}>}
 */
export function crearHistorial({ dir, registrar = () => {} }) {
  const carpeta = path.join(dir, SUBCARPETA);
  const memoria = { dia: null, eventos: new Map(), poda: null };
  const avisar = () => { try { registrar(AVISO_HISTORIAL); } catch { /* un aviso que falla no tumba nada */ } };

  async function guardarDia(eventos, ahoraMs) {
    const dia = fechaDe(ahoraMs);
    if (memoria.dia !== dia) Object.assign(memoria, { dia, eventos: new Map() });
    if (!(await asegurarCarpeta(dir, carpeta))) return avisarYFallar();
    if (memoria.poda !== dia) {
      await podar(carpeta, ahoraMs);
      memoria.poda = dia;
    }
    const inicio = inicioDiaBogota(ahoraMs);
    const nuevos = eventos.filter((e) => e?.ms >= inicio && e.ms < inicio + DIA_MS).map(normalizar).filter((e) => e !== null);
    for (const e of nuevos) memoria.eventos.set(claveDe(e), e);
    const ruta = path.join(carpeta, `${dia}.json`);
    const disco = await leerDia(ruta);
    if (disco.estado === 'bloqueado') return avisarYFallar();
    if (disco.estado === 'ilegible') avisar();
    const enDisco = new Set(disco.eventos.map(claveDe));
    const todos = new Map([...disco.eventos.map((e) => [claveDe(e), e]), ...memoria.eventos]);
    const { texto, quedan } = serializar([...todos.values()]);
    memoria.eventos = new Map(quedan.map((e) => [claveDe(e), e]));
    if (!quedan.some((e) => !enDisco.has(claveDe(e)))) return { ok: true, escrito: false };
    const r = await escribirAtomico({ dir: carpeta, nombre: `${dia}.json`, contenido: texto, modo: MODO_ARCHIVO });
    return r.ok ? { ok: true, escrito: true } : FALLO;
  }

  function avisarYFallar() {
    avisar();
    return FALLO;
  }

  return Object.freeze({
    async guardar(datos) {
      const { eventos, ahoraMs } = datos ?? {};
      if (!Array.isArray(eventos) || !fechaValida(ahoraMs)) return FALLO;
      try {
        return await guardarDia(eventos, ahoraMs);
      } catch {
        return FALLO;
      }
    },
  });
}
