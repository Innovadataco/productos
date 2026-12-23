/**
 * INV-SPEC-18 · Recalcula los movimientos esperados (dividendos) de todas las especies con decreto.
 *   npx tsx scripts/recalcular-esperados.ts [--aplicar]
 * Sin --aplicar es ensayo: no escribe y dice qué haría; con --aplicar escribe, por el mismo camino que el guardado de un decreto (src/esperados/).
 * Idempotente: contenido igual no escribe. Imprime SOLO la huella (origen=cli, conteos y codigo=OK|<CODIGO>): nunca nemotécnicos, ids ni valores.
 * Usa DATABASE_URL. Sus lectores importan «server-only»: el primer módulo cargado (con-react-server) relanza el proceso con esa condición si falta.
 * Salida: 0 bien · 1 error (con codigo=<CODIGO>) · 2 uso.
 */
import "../src/cli/con-react-server";
import { PrismaClient } from "@prisma/client";
import { leerArgumentosRecalculo, salidaExito, salidaFallo, salidaUso, type SalidaRecalculo } from "../src/esperados/argumentos";
import { recalcularEsperados } from "../src/esperados/recalcular";

async function main(): Promise<SalidaRecalculo> {
  const a = leerArgumentosRecalculo(process.argv.slice(2));
  if (!a.ok) return salidaUso();
  const db = new PrismaClient();
  try {
    return salidaExito(await recalcularEsperados(db, { origen: "cli", aplicar: a.aplicar }), a.aplicar);
  } catch (error) {
    return salidaFallo(error);
  } finally {
    await db.$disconnect().catch(() => undefined);
  }
}

// exitCode y no exit(): en macOS stdout por tubería es asíncrono y exit() podría cortar la salida.
function emitir(s: SalidaRecalculo): void {
  for (const linea of s.lineas) console.log(linea);
  for (const linea of s.errores) console.error(linea);
  process.exitCode = s.codigoSalida;
}

main().then(emitir, (error: unknown) => emitir(salidaFallo(error)));
