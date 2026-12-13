/**
 * La captura diaria del historial de dividendos de Yahoo `.CL` (`dividendo_yahoo`). Lo corre el servicio de precios como un proceso hijo del bundle
 * (`servicio-precios.mjs dividendos`), una vez al día de lunes a viernes a las 18:00 COT, después de `fondo`. No lleva opciones.
 * Pide 5 años de eventos de cada especie con posición o con regla en el plan vigente (a lo sumo 20 por corrida y 60 peticiones por día), los guarda
 * sin duplicar y sin sobrescribir (una corrección de Yahoo entra como fila nueva) y cuenta lo que Yahoo ya no publica (no se borra). Una vez por día:
 * la segunda corrida del mismo día de Colombia sale con 0 sin pedir nada (archivo `dividendos-dia` de la huella). El host de Yahoo y la pausa
 * salen de la configuración del intradía (INV_INTRADIA_HOST_YAHOO e INV_INTRADIA_PAUSA_MS; src/servicio-precios/intradia-configuracion.ts).
 * Imprime solo conteos, códigos y el id interno de la especie fallida: nunca valores ni nemotécnicos.
 * Salida: 0 bien (o ya hecho) · 3 alguna especie falló · 5 tope diario de peticiones · 7 bloqueo de Yahoo (429, 403, 401) · 1 error (la base, etc.) · 2 uso.
 * Sale con process.exit al terminar: una respuesta de error de Yahoo sin leer podría dejar un socket abierto y el proceso vivo.
 */
import { PrismaClient } from "@prisma/client";
import { parseArgs } from "node:util";
import { correrCapturaDividendos } from "../src/dividendos/captura/ciclo";
import { estadoEnArchivo } from "../src/dividendos/captura/estado";
import { reporteCaptura } from "../src/dividendos/captura/reporte";
import { leerConfigIntradia } from "../src/servicio-precios/intradia-configuracion";

async function main(): Promise<number> {
  try {
    parseArgs({ strict: true, allowPositionals: false, options: {} });
  } catch {
    console.error("❌ Argumentos inválidos: este CLI no lleva opciones.");
    return 2;
  }
  const db = new PrismaClient();
  try {
    const config = leerConfigIntradia(process.env);
    const estado = (await estadoEnArchivo(process.env.PRECIOS_ESTADO_DIR || undefined)) ?? undefined;
    const reporte = reporteCaptura(await correrCapturaDividendos(db, { buscar: fetch, ahora: new Date(), urlYahoo: config.urlYahoo, pausaMs: config.pausaMs, estado }));
    for (const linea of reporte.lineas) console.log(linea);
    return reporte.codigoSalida;
  } catch (e) {
    console.error(`❌ No se trajeron los dividendos: ${e instanceof Error ? e.name : "error"}`);
    return 1;
  } finally {
    await db.$disconnect();
  }
}

void main().then((codigo) => process.exit(codigo));
