// Archivo de acceso (una línea, scrypt) y verificación de credenciales con tope global de fallos.
import { createHash, timingSafeEqual } from 'node:crypto';
import { constants } from 'node:fs';
import { lstat, open } from 'node:fs/promises';
import { isAbsolute } from 'node:path';
import { ACCESO, ESTADOS, LIMITE_FALLOS } from './constantes.mjs';
import { derivarClave } from './credenciales.mjs';

const ERROR_ACCESO = 'acceso inválido';
const ENTERO = /^[1-9][0-9]*$/;
const HEX = /^(?:[0-9a-f]{2})+$/;
const BITS_GRUPO_Y_OTROS = 0o077;
const ABRIR = constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK;

const sha256 = (texto) => createHash('sha256').update(texto, 'utf8').digest();

function entero(texto, minimo, maximo) {
  const n = ENTERO.test(texto) ? Number(texto) : NaN;
  if (!Number.isSafeInteger(n) || n < minimo || n > maximo) throw new Error(ERROR_ACCESO);
  return n;
}

function bytesHex(texto, minimo) {
  if (!HEX.test(texto) || texto.length / 2 < minimo || texto.length / 2 > ACCESO.bytesMax) throw new Error(ERROR_ACCESO);
  return Buffer.from(texto, 'hex');
}

/**
 * Analiza el contenido del archivo: una sola línea `usuario:scrypt$N$r$p$sal$hash`.
 * Lanza un error de mensaje fijo si algo no cumple. Devuelve un objeto congelado.
 */
export function parsearAcceso(contenido) {
  const linea = contenido.endsWith('\n') ? contenido.slice(0, -1) : contenido;
  const corte = linea.indexOf(':');
  const usuario = linea.slice(0, corte);
  const partes = linea.slice(corte + 1).split('$');
  if (corte < 0 || !ACCESO.usuario.test(usuario) || partes.length !== 6 || partes[0] !== 'scrypt') throw new Error(ERROR_ACCESO);
  const N = entero(partes[1], 2 ** ACCESO.log2NMin, 2 ** ACCESO.log2NMax);
  if (!Number.isInteger(Math.log2(N))) throw new Error(ERROR_ACCESO);
  const r = entero(partes[2], ACCESO.rMin, ACCESO.rMax);
  const p = entero(partes[3], ACCESO.pMin, ACCESO.pMax);
  return Object.freeze({ usuario, N, r, p, sal: bytesHex(partes[4], ACCESO.salMin), hash: bytesHex(partes[5], ACCESO.hashMin) });
}

function esAccesoSeguro(st) {
  return st.isFile() && st.uid === process.getuid() && (st.mode & BITS_GRUPO_Y_OTROS) === 0;
}

/**
 * Lee el archivo de acceso una vez: absoluto, regular, no enlace, del uid propio y sin bits de grupo ni otros.
 * Todo fallo lanza el mismo mensaje fijo, sin la ruta ni el contenido.
 */
export async function cargarAcceso(ruta) {
  let fh = null;
  try {
    if (typeof ruta !== 'string' || !isAbsolute(ruta) || !esAccesoSeguro(await lstat(ruta))) throw new Error(ERROR_ACCESO);
    fh = await open(ruta, ABRIR);
    const st = await fh.stat();
    if (!esAccesoSeguro(st) || st.size > ACCESO.tope) throw new Error(ERROR_ACCESO);
    return parsearAcceso((await fh.readFile({ encoding: 'utf8' })));
  } catch {
    throw new Error(ERROR_ACCESO);
  } finally {
    await fh?.close();
  }
}

/**
 * Crea el verificador de credenciales. `verificar({usuario, clave})` devuelve OK, NO_AUTORIZADO o DEMASIADOS.
 * - Ausente (null): NO_AUTORIZADO sin scrypt y sin contar.
 * - Presente: scrypt siempre; usuario y clave se combinan sin cortocircuito, en tiempo constante.
 * - El tope cuenta fallos cumplidos más reservas en vuelo; el cupo se reserva antes de calcular y en bloqueo
 *   manda el 429. Sin caché ni deduplicación: cada intento calcula. El reloj es monótono.
 */
export function crearVerificador(acceso, opciones = {}) {
  const {
    maxFallos = LIMITE_FALLOS.maxFallos, ventanaMs = LIMITE_FALLOS.ventanaMs,
    ahora = () => performance.now(), derivar = derivarClave,
  } = opciones;
  const hashUsuario = sha256(acceso.usuario);
  const estado = { fallos: [], enVuelo: 0 };

  async function comprobar({ usuario, clave }) {
    const calculado = await derivar(clave, acceso.sal, acceso.hash.length, acceso);
    const usuarioOk = timingSafeEqual(sha256(usuario), hashUsuario);
    const claveOk = calculado.length === acceso.hash.length && timingSafeEqual(calculado, acceso.hash);
    return (usuarioOk & claveOk) === 1;
  }

  async function calcular(credencial) {
    try {
      const bien = await comprobar(credencial);
      if (!bien) estado.fallos = [...estado.fallos, ahora()];
      return bien ? ESTADOS.OK : ESTADOS.NO_AUTORIZADO;
    } finally {
      estado.enVuelo -= 1;
    }
  }

  return async function verificar(credencial) {
    if (credencial === null || credencial === undefined) return ESTADOS.NO_AUTORIZADO;
    const t = ahora();
    estado.fallos = estado.fallos.filter((momento) => t - momento < ventanaMs);
    if (estado.fallos.length + estado.enVuelo >= maxFallos) return ESTADOS.DEMASIADOS;
    estado.enVuelo += 1;
    return calcular(credencial);
  };
}
