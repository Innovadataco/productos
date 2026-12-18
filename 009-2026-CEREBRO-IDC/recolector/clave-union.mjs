/**
 * Clave secreta de la union de mensajes entre sesiones: 32 bytes al azar por instalacion, en hex, con la que se calculan
 * las huellas (HMAC-SHA256) del cuerpo de cada mensaje. Vive en `<estado>/clave-union`, aparte de `sesiones.json`, con modo
 * 600, escrita de forma atomica y leida sin seguir enlaces; la carpeta de estado debe ser real, del usuario y cerrada a los
 * demas. Nunca va a la foto, a la entrega ni a un log. Si falta o esta corrupta se crea otra (y la union se rehace desde las
 * transcripciones). Sin carpeta valida no hay clave (`null`) y no se escribe nada.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { abrirRegular } from './lectura.mjs';
import { escribirAtomico } from './atomico.mjs';

export const ARCHIVO_CLAVE = 'clave-union';
const BYTES_CLAVE = 32;
const RE_CLAVE = /^[0-9a-f]{64}$/;
const MAXIMO_LECTURA = 256;
const SIN_OTROS = 0o077;

async function carpetaValida(dir) {
  if (typeof dir !== 'string' || !path.isAbsolute(dir)) return false;
  const st = await fs.lstat(dir).catch(() => null);
  return st !== null && st.isDirectory() && st.uid === process.getuid() && (st.mode & SIN_OTROS) === 0;
}

async function leerClave(dir) {
  const abierto = await abrirRegular(path.join(dir, ARCHIVO_CLAVE));
  if (!abierto.ok) return null;
  const { manejador, st } = abierto.valor;
  try {
    if (st.size > MAXIMO_LECTURA || (st.mode & SIN_OTROS) !== 0) return null;
    const texto = (await manejador.readFile({ encoding: 'utf8' })).trim();
    return RE_CLAVE.test(texto) ? texto : null;
  } catch {
    return null;
  } finally {
    await manejador.close().catch(() => {});
  }
}

/**
 * @param {string} dir carpeta de estado
 * @returns {Promise<{clave: string|null, nueva: boolean}>} `nueva`: se acaba de crear (las huellas guardadas con otra clave no sirven)
 */
export async function cargarClaveUnion(dir) {
  if (!(await carpetaValida(dir))) return { clave: null, nueva: false };
  const existente = await leerClave(dir);
  if (existente !== null) return { clave: existente, nueva: false };
  const clave = crypto.randomBytes(BYTES_CLAVE).toString('hex');
  const r = await escribirAtomico({ dir, nombre: ARCHIVO_CLAVE, contenido: `${clave}\n`, modo: 0o600 }).catch(() => ({ ok: false }));
  return r.ok === true ? { clave, nueva: true } : { clave: null, nueva: false };
}
