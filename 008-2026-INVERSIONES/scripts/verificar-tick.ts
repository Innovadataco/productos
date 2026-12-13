/**
 * Verifica el tick inferido de la historia (src/bolsa/tick.ts) contra los cierres guardados desde 2025-01-01:
 *   DATABASE_URL=<base> npx tsx scripts/verificar-tick.ts
 * Lee los cierres vigentes (no retirados) de `precio_cierre`, en pesos, y para cada rango imprime cuántos cierres enteros hay, qué
 * porcentaje es múltiplo del paso y el mcd (con tope de 1.000; «-» con menos de 3 cierres). Al final, los no enteros, los inválidos y la
 * fracción de cierres enteros sobre el total. SOLO conteos y porcentajes: nunca nombres de especies, precios ni
 * fechas, porque puede correr sobre datos reales. Solo lee: la lectura va en la foto de solo lectura (src/precios/cierres-tick.ts),
 * una transacción READ ONLY que la base misma obliga.
 * Salida: 0 hay cierres enteros y todos los rangos al 100 % · 3 algún rango baja del 100 % o no hay ningún cierre entero (SIN_DATOS) ·
 * 1 error (solo el nombre del error, nunca la URL de la base).
 */
import { PrismaClient } from "@prisma/client";
import { leerCierresDelTick } from "../src/precios/cierres-tick";
import { medirTick, reporteTick } from "../src/precios/medir-tick";

async function main(): Promise<number> {
  const db = new PrismaClient();
  try {
    const reporte = reporteTick(medirTick(await leerCierresDelTick(db)));
    for (const linea of reporte.lineas) console.log(linea);
    return reporte.codigoSalida;
  } finally {
    await db.$disconnect();
  }
}

main()
  .then((codigo) => process.exit(codigo))
  .catch((e: unknown) => {
    console.error(`❌ La verificación del tick falló: ${e instanceof Error ? e.name : "error"}`);
    process.exit(1);
  });
