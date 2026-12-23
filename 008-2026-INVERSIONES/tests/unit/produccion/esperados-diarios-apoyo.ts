// Apoyo de las pruebas del puente diario de recalcular-esperados (INV-SPEC-23): el candado de texto con mutantes, la instalación y los contratos con
// inv-cargar. Prepara el entorno ficticio (clon dedicado, configuración 600, falsos de ssh), corre el script con /bin/bash y lee sus rastros.
// No es una prueba (no termina en .test.ts). Solo datos inventados. La prueba de comportamiento (esperados-diarios-mac.test.ts) trae su propia copia.
import { spawn } from "node:child_process";
import { chmodSync, copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { carpetaTemporal, clonGitLimpio, crearFalsos, entorno, ruta008, type Entorno, type Llamada } from "./falsos";

export const SCRIPT = ruta008("scripts/esperados-diarios-mac.sh");
export const FALSOS_SERIES = ruta008("tests/unit/produccion/falsos-series-mac");
export const CORREO = "dueno@ejemplo.ficticio.invalid";
export const DESTINO = "vps-ficticio";
export const RAIZ = "/srv/ficticio";
export const REMOTO = `${RAIZ}/repo/008-2026-INVERSIONES/scripts/cargar-prod.sh recalcular-esperados`;
export const BLOQUE = 4096;

export type Cifras = { nuevos: number; versiones: number; anulados: number; sinCambios: number; provisionales: number; revisar: number };
export const CON_CAMBIOS: Cifras = { nuevos: 2, versiones: 5, anulados: 0, sinCambios: 40, provisionales: 3, revisar: 0 };
export const SIN_CAMBIOS: Cifras = { ...CON_CAMBIOS, nuevos: 0, versiones: 0, sinCambios: 47, provisionales: 0 };
export const cambios = (c: Cifras) => c.nuevos + c.versiones + c.anulados;
export const huella = (c: Cifras) =>
  `[esperados] origen=cli nuevos=${c.nuevos} versiones=${c.versiones} anulados=${c.anulados} sin_cambios=${c.sinCambios} provisionales=${c.provisionales} revisar=${c.revisar} codigo=OK`;
export const salidaSeco = (c: Cifras) => `${huella(c)}\nEnsayo: no se escribió nada. Con --aplicar se escribirían ${cambios(c)} versiones de esperados.`;
export const salidaAplicar = (c: Cifras) => `${huella(c)}\nEscritas ${cambios(c)} versiones de esperados.`;
/** stdout de las llamadas 1, 2, 3 del falso ssh (una parte `undefined` = esa llamada no se configura). */
export const salidas = (...partes: Array<string | undefined>): Record<string, string> =>
  Object.fromEntries(partes.flatMap((t, i) => (t === undefined ? [] : [[`FALSO_SSH_OUT_${i + 1}`, t] as const])));
export const FLUJO_OK = salidas(salidaSeco(CON_CAMBIOS), salidaAplicar(CON_CAMBIOS), salidaSeco(SIN_CAMBIOS));

export type Prueba = ReturnType<typeof preparar>;
export type Resultado = { status: number | null; stdout: string; stderr: string };

export function preparar(opciones: { conf?: string; env?: Record<string, string> } = {}) {
  const base = carpetaTemporal("esperados-apoyo");
  chmodSync(base, 0o700);
  const falsos = crearFalsos(base);
  const clon = path.join(base, "clon");
  const scripts = path.join(clon, "008-2026-INVERSIONES", "scripts");
  mkdirSync(scripts, { recursive: true });
  for (const nombre of ["armar-sobre.sh", "produccion-comun.sh"]) {
    copyFileSync(ruta008(`scripts/${nombre}`), path.join(scripts, nombre));
    chmodSync(path.join(scripts, nombre), 0o755);
  }
  clonGitLimpio(clon);
  const [home, sobres, tmp] = ["home", "sobres", "tmp"].map((n) => {
    mkdirSync(path.join(base, n), { recursive: true });
    return path.join(base, n);
  }) as [string, string, string];
  const estado = path.join(base, "estado");
  const log = path.join(base, "logs", "esperados.log");
  const rutaConf = path.join(base, "esperados-diarios.conf");
  writeFileSync(
    rutaConf,
    opciones.conf ??
      [
        `INV_SSH_DESTINO=${DESTINO}`,
        `INV_RAIZ_VPS=${RAIZ}`,
        `INV_CLON_MAC=${clon}`,
        "INV_VPS_SUDO=no",
        `INV_ESPERADOS_EMAIL=${CORREO}`,
        `INV_ESPERADOS_ESTADO_DIR=${estado}`,
        `INV_ESPERADOS_LOG=${log}`,
        "",
      ].join("\n"),
  );
  chmodSync(rutaConf, 0o600);
  const env = entorno(falsos, {
    PATH: `${process.env.INV_PRUEBA_PATH_EXTRA ? `${process.env.INV_PRUEBA_PATH_EXTRA}:` : ""}${falsos.bin}:${FALSOS_SERIES}:${process.env.PATH ?? ""}`, // INV_PRUEBA_PATH_EXTRA: p. ej. falsos-gnu/ (un `stat` solo-GNU)
    HOME: home,
    TMPDIR: tmp,
    TZ: "UTC",
    FALSO_SERIES_DIR: sobres,
    INV_ESPERADOS_CONF: rutaConf,
    ...opciones.env,
  });
  return { base, falsos, clon, home, sobres, tmp, estado, log, rutaConf, env };
}

/** Corre un script (por omisión el real) con /bin/bash, sin bloquear el hilo de la prueba. */
export function correr(env: Entorno, args: string[] = [], script: string = SCRIPT): Promise<Resultado> {
  return new Promise((ok, fallo) => {
    const hijo = spawn("/bin/bash", [script, ...args], { env: env as NodeJS.ProcessEnv, stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    const reloj = setTimeout(() => hijo.kill("SIGKILL"), 50_000);
    hijo.stdout.on("data", (c: Buffer) => (stdout += c));
    hijo.stderr.on("data", (c: Buffer) => (stderr += c));
    hijo.on("error", (e) => {
      clearTimeout(reloj);
      fallo(e);
    });
    hijo.on("close", (status) => {
      clearTimeout(reloj);
      ok({ status, stdout, stderr });
    });
  });
}

export const llamadas = (p: Prueba): Llamada[] => p.falsos.llamadas();
export const ssh = (p: Prueba) => llamadas(p).filter((l) => l[0] === "ssh");
export const sobre = (p: Prueba, n: number) => readFileSync(path.join(p.sobres, `ssh-${n}.stdin`));
export const textoLog = (p: Prueba) => (existsSync(p.log) ? readFileSync(p.log, "utf8") : "");
