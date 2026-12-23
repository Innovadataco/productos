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
import { crearCandado } from './candado.mjs';

/** Salida de `--reconstruir-tokens` cuando el residente (o una corrida de `recolectar.sh`) tiene el candado. */
export const SALIDA_RESIDENTE_ACTIVO = 3;
const LINEA_RESIDENTE_ACTIVO = 'tokens no reconstruidos · el recolector esta en marcha (candado ocupado): detengalo y repita';
/** La fecha pedida no puede ser futura ni de mas de este numero de dias atras (lo que muestra la pagina: 60 dias). */
const DIAS_MAX_RECONSTRUIR = 60;
const LINEA_FECHA_FUERA = 'tokens no reconstruidos · la fecha pedida es futura o de mas de 60 dias atras';
/** Una linea fija por codigo de falla de la reconstruccion (nunca rutas ni ids). */
const MOTIVOS_FALLA = Object.freeze({
  CONFIG: 'tokens no reconstruidos · configuracion incompleta',
  SESIONES: 'tokens no reconstruidos · no se pudo leer sesiones.log',
  LECTURA: 'tokens no reconstruidos · lectura incompleta de las transcripciones (archivos sin leer o memoria)',
  HISTORIA: 'tokens no reconstruidos · no se pudo escribir la historia',
  OTRO: 'tokens no reconstruidos · falla no clasificada',
});
const LINEA_SIN_CANDADO = 'tokens no reconstruidos · no se pudo tomar el candado del recolector';

/**
 * Con `--reconstruir-tokens AAAA-MM-DD` (y `--historia-tokens`) NO recolecta: arma la historia por dia de tokens desde esa fecha hasta ayer
 * (`reconstruir-tokens.mjs`) e imprime una sola linea de conteos; sale 0, 20 si falta `--historia-tokens` y 1 si no pudo reconstruir.
 * ESCRITOR UNICO: se corre con el recolector DETENIDO (`launchctl bootout`). Toma el mismo candado del residente (`<estado>/recolector.candado`) sin
 * esperar: si lo tiene un residente o una corrida viva, no escribe nada, imprime una linea fija (sin rutas ni ids) y sale con `SALIDA_RESIDENTE_ACTIVO`;
 * un candado de un dueno muerto se reclama. Lo libera siempre al terminar, tambien si la reconstruccion falla.
 * @param {string[]} argv opciones `--nombre valor`
 * @param {{ahoraMs?: number, pid?: number, git?: Function, cargarValidador?: () => Promise<{validarFoto?: unknown}>, escribir?: (linea: string) => void}} [opciones]
 * @returns {Promise<number>} codigo de salida del proceso
 */
export async function ejecutar(argv, {
  ahoraMs = Date.now(),
  git = crearGit(),
  cargarValidador = () => import('../sitio/esquema/validar.mjs'),
  escribir = (linea) => { process.stdout.write(`${linea}\n`); },
  pid = process.pid,
} = {}) {
  const config = leerConfig(argv);
  if (!config.ok) return SALIDAS.CONFIG;
  if (config.valor.reconstruirTokens !== undefined) return reconstruir(config.valor, { ahoraMs, escribir, pid });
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
async function reconstruir(config, { ahoraMs, escribir, pid }) {
  if (config.historiaTokens === undefined) return SALIDAS.CONFIG;
  const hoy = new Date(ahoraMs - 5 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const piso = new Date(ahoraMs - 5 * 60 * 60 * 1000 - DIAS_MAX_RECONSTRUIR * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  if (config.reconstruirTokens > hoy || config.reconstruirTokens < piso) { escribir(LINEA_FECHA_FUERA); return SALIDAS.CONFIG; }
  const candado = crearCandado({ estado: config.estado, pid });
  const tomado = await candado.tomar();
  if (!tomado.ok) {
    escribir(tomado.codigo === 'OCUPADO' ? LINEA_RESIDENTE_ACTIVO : LINEA_SIN_CANDADO);
    return tomado.codigo === 'OCUPADO' ? SALIDA_RESIDENTE_ACTIVO : 1;
  }
  try {
    const r = await reconstruirTokens({ config, ahoraMs });
    if (!r.ok) { escribir(MOTIVOS_FALLA[r.codigo] ?? MOTIVOS_FALLA.OTRO); return 1; }
    const horas = r.valor.horas === undefined ? '' : ` · horas: ${r.valor.horas}`;
    escribir(`tokens reconstruidos · días: ${r.valor.dias}${horas} · conversaciones: ${r.valor.conversaciones} · roles: ${r.valor.roles}`);
    return 0;
  } finally {
    try { candado.liberar(); } catch { /* el candado ya no es suyo */ }
  }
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
