/**
 * Importa el CSV de la historia que escribió `exportar-historia` en el Mac (vía B, E2b-Y). En producción lo corre inv-cargar con
 * el temporal del sobre (`importar-historia`); en local:
 *   tsx scripts/importar-historia.ts --archivo <historia.csv> [--aplicar]
 * Lee un archivo REGULAR con tope, valida el CSV entero ANTES de abrir la base (todo o nada) y guarda por `guardarHistoria`, que
 * solo inserta en días vacíos. Sin --aplicar es un ensayo. Imprime conteos, códigos, números de línea e ids internos; nunca
 * nemotécnicos ni precios. Salida: 0 bien · 3 con avisos · 2 uso o archivo ilegible · 1 CSV rechazado o error.
 */
import { PrismaClient } from "@prisma/client";
import { ErrorArgumentosCarga } from "../src/cli/opciones";
import { leerArchivoAcotado } from "../src/lib/archivo-acotado";
import { MAX_BYTES_CSV, leerCsvCierres } from "../src/precios/csv-cierres";
import { USO_IMPORTAR_HISTORIA, importarHistoria, leerArgumentosArchivo, reporteImportacionHistoria, type ArgumentosArchivo } from "../src/precios/historia/importar-historia";
import { reporteErroresCsv } from "../src/precios/reporte";

const DEMASIADO_GRANDE = `❌ CSV_DEMASIADO_GRANDE · el archivo pasa de ${MAX_BYTES_CSV} bytes; no se guardó nada.`;

function argumentos(): ArgumentosArchivo | null {
  try {
    return leerArgumentosArchivo(process.argv.slice(2));
  } catch (e) {
    if (!(e instanceof ErrorArgumentosCarga)) throw e;
    console.error(`❌ ${e.message}\n${USO_IMPORTAR_HISTORIA}`);
    return null;
  }
}

async function main(): Promise<number> {
  const a = argumentos();
  if (a === null) return 2;
  const leido = leerArchivoAcotado(a.archivo, MAX_BYTES_CSV);
  if (!leido.ok && leido.codigo === "ARCHIVO_DEMASIADO_GRANDE") {
    console.error(DEMASIADO_GRANDE);
    return 1;
  }
  if (!leido.ok) {
    console.error(`❌ ${leido.codigo} · no se pudo leer el CSV indicado (debe ser un archivo regular); no se tocó la base.`);
    return 2;
  }
  const csv = leerCsvCierres(leido.bytes);
  if (!csv.ok) {
    for (const linea of csv.codigo === "CSV_DEMASIADO_GRANDE" ? [DEMASIADO_GRANDE] : reporteErroresCsv(csv)) console.error(linea);
    return 1;
  }
  const db = new PrismaClient();
  try {
    const reporte = reporteImportacionHistoria(await importarHistoria(db, csv, { ahora: new Date(), aplicar: a.aplicar }));
    for (const linea of reporte.lineas) console.log(linea);
    return reporte.codigoSalida;
  } finally {
    await db.$disconnect();
  }
}

// Sin process.exit(): la salida termina de escribirse antes de que el proceso acabe.
main()
  .then((codigo) => {
    process.exitCode = codigo;
  })
  .catch((e: unknown) => {
    console.error(`❌ La importación de la historia falló: ${e instanceof Error ? e.name : "error"}`);
    process.exitCode = 1;
  });
