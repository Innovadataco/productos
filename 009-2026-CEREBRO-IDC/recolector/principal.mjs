/**
 * Entrada de linea de comandos del recolector. No imprime nada: lo unico que sale
 * es el codigo de salida (config.mjs), que `scripts/recolectar.sh` traduce a la
 * plantilla fija del aviso. La unica linea que escribe, como programa y sin `--nombre-dueno`, es `AVISO_SIN_NOMBRE`
 * (una vez, por stderr). El validador de F2 se carga de `sitio/esquema/` en el momento de correr; si no se puede
 * cargar, es paso 2 ESQUEMA.
 */
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { leerConfig, SALIDAS } from './config.mjs';
import { recolectar, dependenciasReales } from './recolectar.mjs';
import { crearGit } from './git.mjs';
import { AVISO_SIN_NOMBRE } from './nombre-dueno.mjs';
import { reconstruirTokens } from './reconstruir-tokens.mjs';

/**
 * Con `--reconstruir-tokens AAAA-MM-DD` (y `--historia-tokens`) NO recolecta: arma la historia por dia de tokens desde esa fecha hasta ayer
 * (`reconstruir-tokens.mjs`) e imprime una sola linea de conteos; sale 0, 20 si falta `--historia-tokens` y 1 si no pudo reconstruir.
 * @param {string[]} argv opciones `--nombre valor`
 * @param {{ahoraMs?: number, git?: Function, cargarValidador?: () => Promise<{validarFoto?: unknown}>, escribir?: (linea: string) => void}} [opciones]
 * @returns {Promise<number>} codigo de salida del proceso
 */
export async function ejecutar(argv, {
  ahoraMs = Date.now(),
  git = crearGit(),
  cargarValidador = () => import('../sitio/esquema/validar.mjs'),
  escribir = (linea) => { process.stdout.write(`${linea}\n`); },
} = {}) {
  const config = leerConfig(argv);
  if (!config.ok) return SALIDAS.CONFIG;
  if (config.valor.reconstruirTokens !== undefined) return reconstruir(config.valor, ahoraMs, escribir);
  let validarFoto;
  try {
    ({ validarFoto } = await cargarValidador());
  } catch {
    return SALIDAS.ESQUEMA_FALLA;
  }
  if (typeof validarFoto !== 'function') return SALIDAS.ESQUEMA_FALLA;
  const deps = dependenciasReales({ config: config.valor, validarFoto, git });
  const r = await recolectar({ config: config.valor, ahoraMs, deps });
  return r.ok ? 0 : r.salida;
}

/** El comando aparte: solo conteos por la salida, ninguna ruta ni id. */
async function reconstruir(config, ahoraMs, escribir) {
  if (config.historiaTokens === undefined) return SALIDAS.CONFIG;
  const r = await reconstruirTokens({ config, ahoraMs });
  if (!r.ok) return 1;
  const horas = r.valor.horas === undefined ? '' : ` · horas: ${r.valor.horas}`;
  escribir(`tokens reconstruidos · días: ${r.valor.dias}${horas} · conversaciones: ${r.valor.conversaciones} · roles: ${r.valor.roles}`);
  return 0;
}

/** @returns {boolean} este archivo es el programa que se lanzo (y no una importacion) */
function esElPrograma() {
  try {
    return process.argv[1] !== undefined && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (esElPrograma()) {
  process.on('uncaughtException', () => process.exit(1));
  // Sin `--nombre-dueno` el nombre no se limpia: una linea fija por stderr, UNA vez por proceso (solo si la configuracion vale).
  const configurada = leerConfig(process.argv.slice(2));
  if (configurada.ok && configurada.valor.nombreDueno === null) process.stderr.write(`${AVISO_SIN_NOMBRE}\n`);
  ejecutar(process.argv.slice(2)).then((codigo) => process.exit(codigo), () => process.exit(1));
}
