/**
 * La TRM de la SFC (datos.gov.co, 32sa-8pi3) hacia valor_serie_oficial: la tarea `trm` del servicio inv-008-precios.
 *   npx tsx scripts/actualizar-trm.ts        (sin argumentos: pide los últimos 35 días y la de mañana)
 * Todo el flujo vive en src/datos-oficiales/fuentes/actualizar-trm.ts (probado en proceso); aquí solo se cablea el
 * proceso: cliente de base, `fetch` global y el código de salida. Imprime solo conteos, códigos y fechas; nunca valores
 * de la TRM ni la URL de la base. Consulta un servicio externo: solo desde la máquina del dueño o el servidor.
 * Salida: 0 bien · 3 filas descartadas, días sin vigencia o un fallo al guardar · 1 la SFC falló, sin filas o error de la
 * base · 2 uso (esta tarea no lleva argumentos).
 */
import { PrismaClient } from "@prisma/client";
import { correrActualizarTrm } from "../src/datos-oficiales/fuentes/actualizar-trm";
import { detalleDeError } from "../src/precios/guardar";

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  const db = new PrismaClient();
  try {
    // Sin base no se sale a la red: la conexión se prueba antes de pedir nada a la SFC (un uso malo sale con 2 sin conectar).
    if (argv.length === 0) await db.$connect();
    // obtenerTrm pide con redirect: "error" (no sigue redirecciones), plazo total y tope de bytes (pedirBytesAcotado).
    process.exitCode = await correrActualizarTrm({
      argv,
      ahora: new Date(),
      buscar: fetch,
      db,
      salida: (linea) => console.log(linea),
      error: (linea) => console.error(linea),
    });
  } catch (e) {
    console.error(`❌ No se actualizó la TRM: ${detalleDeError(e)}`);
    process.exitCode = 1;
  } finally {
    await db.$disconnect();
  }
}

main().catch((e: unknown) => {
  console.error(`❌ Error inesperado: ${detalleDeError(e)}`);
  process.exitCode = 1;
});
