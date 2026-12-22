/**
 * Hace que un CLI corra con la condición `react-server` de Node, la que «server-only» necesita fuera de Next (sin ella, importarlo lanza). Se importa
 * PRIMERO en el script: si la condición falta, el proceso se vuelve a lanzar a sí mismo con ella (mismos argumentos y banderas, mismo entorno) y sale
 * con el código de su hijo; si está, no hace nada. Por qué existe: los lectores de los que depende el recálculo de los esperados (series, decretos,
 * lotes) importan «server-only», y las pruebas y la vía B lanzan los CLI con `tsx` a secas. La marca INV_REACT_SERVER evita el bucle.
 */
import { spawnSync } from "node:child_process";

const CONDICION = "react-server";
const MARCA = "INV_REACT_SERVER";

/** ¿Estas banderas de Node (`--conditions=x`, `--conditions x`, `-C x`, `-Cx`) piden la condición? */
function pideLaCondicion(banderas: readonly string[]): boolean {
  return banderas.some((b, i) => [`--conditions=${CONDICION}`, `-C=${CONDICION}`, `-C${CONDICION}`].includes(b) || (["--conditions", "-C"].includes(b) && banderas[i + 1] === CONDICION));
}

const enNodeOptions = (): readonly string[] => (process.env.NODE_OPTIONS ?? "").split(/\s+/).filter((t) => t !== "");

if (!pideLaCondicion(process.execArgv) && !pideLaCondicion(enNodeOptions()) && process.env[MARCA] === undefined) {
  const hijo = spawnSync(process.execPath, [...process.execArgv, `--conditions=${CONDICION}`, ...process.argv.slice(1)], {
    stdio: "inherit",
    env: { ...process.env, [MARCA]: "1" },
  });
  process.exit(hijo.status ?? 1);
}
