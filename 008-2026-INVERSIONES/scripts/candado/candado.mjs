// Candados de la guardia (pedido de Fábrica, 28-11): uno por recurso compartido del Mac, con el mismo código y rutas aparte.
//  - «e2e»: un solo Playwright a la vez. Dos Playwright de distintos worktrees
// resembraron la base e2e compartida y se la cortaron. Es la MISMA ruta y el MISMO protocolo que el script manual
// ~/INV-008-FABRICA/e2e-candado.sh (y integracion-candado.sh): un directorio creado con `mkdir` atómico y, adentro, un archivo `pid`.
// Nunca borra un candado ajeno: si es viejo y su dueño no vive, solo avisa (lo decide una persona).
// Es síncrono porque playwright.config.ts se carga sin esperas asíncronas y el candado debe tomarse antes del webServer.
import { mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";

export const ESPERA_MS = 30_000;
export const EDAD_AVISO_MS = 30 * 60_000;
export const VARIABLE_DUENO = "INV_E2E_CANDADO_PID";

/** Candados conocidos: nombre -> variable del script manual. Un nombre fuera de aquí se rechaza (no se arma una ruta con texto libre). */
const VARIABLES = { e2e: VARIABLE_DUENO, integracion: "INV_INTEGRACION_CANDADO_PID" };
const exigirNombre = (nombre) => {
  if (!Object.hasOwn(VARIABLES, nombre)) throw new Error(`candado desconocido: «${nombre}» (válidos: ${Object.keys(VARIABLES).join(", ")})`);
  return nombre;
};

/** Variable de entorno con la que el script manual avisa que ya tiene el candado. */
export const variableDueno = (nombre = "e2e") => VARIABLES[exigirNombre(nombre)];

/** Ruta común con el script manual. */
export const rutaCandado = (nombre = "e2e") => path.join(homedir(), ".cache", "inv-008", `${exigirNombre(nombre)}.lock`);

/** Por qué no se toma (CI, no macOS, vitest o un worker de Playwright); null si hay que tomarlo. */
export function motivoDeOmision({ env, platform }) {
  if (env.CI !== undefined) return "CI definido";
  if (platform !== "darwin") return `sistema ${platform}, no macOS`;
  if (env.VITEST !== undefined) return "dentro de vitest";
  if (env.TEST_WORKER_INDEX !== undefined) return "worker de Playwright";
  return null;
}

const dormirSincrono = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
const escribirStderr = (linea) => process.stderr.write(`${linea}\n`);
const pidDe = (dir) => {
  try {
    const n = Number.parseInt(readFileSync(path.join(dir, "pid"), "utf8").trim(), 10);
    return Number.isInteger(n) && n > 0 ? n : null;
  } catch {
    return null;
  }
};
const vive = (pid) => {
  if (pid === null) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return e.code === "EPERM"; // existe pero de otro usuario
  }
};
const edadMs = (dir, ahora) => {
  try {
    return ahora() - statSync(dir).mtimeMs;
  } catch {
    return 0; // se soltó mientras tanto
  }
};

/**
 * Toma el candado (espera si existe). Devuelve { tomado, soltar }.
 * `nombre` elige el candado ("e2e" por omisión, o "integracion"): su ruta, su variable del script manual y el prefijo del log.
 * `tomado` es false si se omite (motivoDeOmision) o si el script manual ya lo tiene (variableDueno(nombre) igual al pid de adentro).
 * `soltar` solo borra si el `pid` de adentro sigue siendo el suyo.
 */
export function tomarCandado({
  nombre = "e2e",
  dir = rutaCandado(nombre),
  env = process.env,
  platform = process.platform,
  pid = process.pid,
  esperaMs = ESPERA_MS,
  edadAvisoMs = EDAD_AVISO_MS,
  dormir = dormirSincrono,
  log = escribirStderr,
  ahora = Date.now,
} = {}) {
  const prefijo = `${exigirNombre(nombre)}-candado`;
  const ninguno = { tomado: false, soltar: () => {} };
  const motivo = motivoDeOmision({ env, platform });
  if (motivo !== null) return ninguno;
  const dueno = env[variableDueno(nombre)];
  if (dueno !== undefined && dueno !== "" && Number(dueno) === pidDe(dir)) {
    log(`${prefijo}: ya lo tiene el script manual (pid ${dueno}), no se vuelve a tomar`);
    return ninguno;
  }
  mkdirSync(path.dirname(dir), { recursive: true });
  let avisado = false;
  for (;;) {
    try {
      mkdirSync(dir); // sin `recursive` en el último nivel: es lo que lo hace atómico
      break;
    } catch (e) {
      if (e.code !== "EEXIST") throw e;
    }
    const duenoPid = pidDe(dir);
    const edad = edadMs(dir, ahora);
    if (!avisado && edad > edadAvisoMs && !vive(duenoPid)) {
      log(`${prefijo}: AVISO, el candado tiene ${Math.floor(edad / 60_000)} min y su dueño (pid ${duenoPid ?? "?"}) no vive; revíselo antes de borrarlo`);
      avisado = true;
    }
    log(`${prefijo}: espera, lo tiene el pid ${duenoPid ?? "?"}; reintenta en ${esperaMs / 1000} s`);
    dormir(esperaMs);
  }
  writeFileSync(path.join(dir, "pid"), `${pid}\n`);
  log(`${prefijo}: tomado (pid ${pid})`);
  let suelto = false;
  const soltar = () => {
    if (suelto) return;
    suelto = true;
    if (pidDe(dir) !== pid) return; // ya no es suyo: no se toca
    rmSync(dir, { recursive: true, force: true });
    log(`${prefijo}: soltado (pid ${pid})`);
  };
  return { tomado: true, soltar };
}

/**
 * Lo toma y lo suelta al salir el proceso (`exit`, así también si las pruebas fallan) y con SIGINT/SIGTERM.
 * Con una señal: si otro oyente (Playwright) la atiende, él cierra el proceso y `exit` suelta; si no hay otro, suelta y
 * se vuelve a enviar la señal para morir con su código normal.
 */
export function engancharCandado(opciones = {}) {
  const r = tomarCandado(opciones);
  if (!r.tomado) return r;
  process.on("exit", r.soltar);
  for (const senal of ["SIGINT", "SIGTERM"]) {
    const alSenal = () => {
      if (process.listenerCount(senal) > 1) return;
      r.soltar();
      process.removeListener(senal, alSenal);
      process.kill(process.pid, senal);
    };
    process.on(senal, alSenal);
  }
  return r;
}
