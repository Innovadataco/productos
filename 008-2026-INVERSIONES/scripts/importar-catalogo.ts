/**
 * Crea en `instrumento` las acciones del catálogo de la BVC que aún no existen (E2b-Y, sin migración). En producción lo corre
 * inv-cargar con el temporal del sobre (`importar-catalogo`); en local:
 *   tsx scripts/importar-catalogo.ts --archivo <catalogo.txt> [--aplicar]
 * Un nemotécnico por línea. Valida la lista entera ANTES de abrir la base. Solo crea: nunca actualiza ni borra. Sin --aplicar es
 * un ensayo. Imprime solo conteos, códigos y números de línea; nunca nemotécnicos.
 * Salida: 0 bien · 2 uso o archivo ilegible · 1 lista rechazada o error.
 */
import { PrismaClient } from "@prisma/client";
import { ErrorArgumentosCarga } from "../src/cli/opciones";
import { leerArchivoAcotado } from "../src/lib/archivo-acotado";
import { MAX_BYTES_CATALOGO, importarCatalogo, leerCatalogo, reporteCatalogo } from "../src/precios/historia/catalogo";
import { leerArgumentosArchivo, type ArgumentosArchivo } from "../src/precios/historia/importar-historia";
import { reporteErroresCsv } from "../src/precios/reporte";

const USO = [
  "Uso: tsx scripts/importar-catalogo.ts --archivo <catalogo.txt> [--aplicar]",
  "  Crea las acciones de la lista (un nemotécnico por línea; «#» comenta) que aún no existen; nunca actualiza.",
  "  Sin --aplicar es un ensayo. Salida: 0 bien · 2 uso o archivo ilegible · 1 lista rechazada o error.",
].join("\n");

function argumentos(): ArgumentosArchivo | null {
  try {
    return leerArgumentosArchivo(process.argv.slice(2));
  } catch (e) {
    if (!(e instanceof ErrorArgumentosCarga)) throw e;
    console.error(`❌ ${e.message}\n${USO}`);
    return null;
  }
}

async function main(): Promise<number> {
  const a = argumentos();
  if (a === null) return 2;
  const leido = leerArchivoAcotado(a.archivo, MAX_BYTES_CATALOGO);
  if (!leido.ok && leido.codigo === "ARCHIVO_DEMASIADO_GRANDE") {
    console.error(`❌ CATALOGO_DEMASIADO_GRANDE · la lista pasa de ${MAX_BYTES_CATALOGO} bytes; no se guardó nada.`);
    return 1;
  }
  if (!leido.ok) {
    console.error(`❌ ${leido.codigo} · no se pudo leer la lista indicada (debe ser un archivo regular); no se tocó la base.`);
    return 2;
  }
  const lista = leerCatalogo(leido.bytes);
  if (!lista.ok) {
    for (const linea of reporteErroresCsv(lista, "CATALOGO_INVALIDO")) console.error(linea);
    return 1;
  }
  const db = new PrismaClient();
  try {
    const reporte = reporteCatalogo(await importarCatalogo(db, lista.nemos, { aplicar: a.aplicar }));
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
    console.error(`❌ La importación del catálogo falló: ${e instanceof Error ? e.name : "error"}`);
    process.exitCode = 1;
  });
