/**
 * La tarea `series` del servicio inv-008-precios: revisa la frescura de las series oficiales y reescribe la huella
 * `series` (src/servicio-precios/huella-series.ts) que lee el vigía, que no toca la base. Corre DESPUÉS de `trm`, aunque
 * `trm` falle: así la huella dice hasta qué día llega la TRM que quedó guardada.
 *   node servicio-precios.mjs series      (sin argumentos; el directorio de estado es /estado o PRECIOS_ESTADO_DIR)
 * Solo SELECT (estadoSerie, de series/leer.ts) y sin red: el buscador fijo queda instalado pero no se usa. Imprime solo
 * fechas: nunca valores de las series ni la URL de la base. Como leer.ts importa "server-only", fuera de Next corre con
 * la condición react-server (el bundle de precios se arma con ella; con tsx: `tsx --conditions=react-server`).
 * Salida: 0 bien · 1 la base falló o no se pudo escribir la huella (la anterior queda como estaba) · 2 uso.
 */
import { PrismaClient } from "@prisma/client";
import { parseArgs } from "node:util";
import { estadoSerie } from "../src/datos-oficiales/series/leer";
import { ESTADO_DIR_POR_DEFECTO } from "../src/servicio-precios/estado";
import { ARCHIVO_SERIES, calcularHuellaSeries } from "../src/servicio-precios/huella-series";

const SERIES = [["TRM", "trm"], ["TPM", "tpm"], ["IBR_3M_EA", "ibr"], ["IPC_INDICE", "ipc"]] as const;

async function main(): Promise<number> {
  try {
    parseArgs({ strict: true, allowPositionals: false, options: {} });
  } catch {
    console.error("❌ Argumentos inválidos: este CLI no lleva opciones.");
    return 2;
  }
  const db = new PrismaClient();
  try {
    const r = await calcularHuellaSeries({
      dir: process.env.PRECIOS_ESTADO_DIR || ESTADO_DIR_POR_DEFECTO,
      estadoSerie: (codigo, hoy) => estadoSerie(db, codigo, hoy),
      ahora: new Date(),
    });
    if (!r.ok) {
      console.error(`❌ No se escribió la huella de las series (${ARCHIVO_SERIES}): ${r.codigo} · ${r.detalle}; queda la anterior.`);
      return 1;
    }
    const hastas = SERIES.map(([codigo, prefijo]) => `${codigo} ${String(r.campos[`${prefijo}_hasta`]) || "sin datos"}`);
    console.log(`✅ Series · huella ${ARCHIVO_SERIES} escrita · hasta: ${hastas.join(" · ")}`);
    return 0;
  } catch (e) {
    console.error(`❌ No se revisaron las series: ${e instanceof Error ? e.name : "error"}`);
    return 1;
  } finally {
    await db.$disconnect();
  }
}

main()
  .then((codigo) => {
    process.exitCode = codigo;
  })
  .catch((e: unknown) => {
    console.error(`❌ Error inesperado: ${e instanceof Error ? e.name : "error"}`);
    process.exitCode = 1;
  });
