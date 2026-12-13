import "server-only";
/**
 * Lo que lee /operar (frente operar-informe). Solo lectura: reusa los lectores de las otras pantallas, sin cambiarlos.
 * - Los próximos ex-dividendos (`leerProximos`, en su transacción de solo lectura) van primero y solos: así no compiten
 *   por el pool de conexiones con el resto.
 * - Después, en paralelo, el resumen del tablero (`obtenerResumen`, con `calcularTablero`), las versiones del plan y el
 *   calendario de la BVC; la versión que rige hoy (`vigenteEn`, la regla de /plan), sus reglas y el último cierre de
 *   cada especie de las reglas (`ultimosCierres`, la fuente de /plan).
 * - No hay una foto común: una carga que confirme entre dos lecturas puede dejar la referencia del tablero y el cierre
 *   de una regla de momentos distintos (como en /plan). Con el criterio de «al día» (cierre ≥ referencia) eso nunca
 *   vuelve «al día» un cierre viejo; al recargar, cuadra.
 * Un fallo de la base se propaga: la página lo muestra como «No se pudo leer la base».
 */
import type { PrismaClient } from "@prisma/client";
import { leerProximos, leerProximosEnUsd } from "@/datos-oficiales/decretos/leer";
import { armarInforme } from "@/operar/informe/armar";
import type { EntradasInforme } from "@/operar/informe/tipos";
import { aYahooVista, precioYahooDelDia, type YahooVista } from "@/operar/pantalla/precio-yahoo";
import { leerVigentesDelDia } from "@/precios/intradia/vigente";
import { calendarioBvc, leerReglas, leerVersiones, ultimosCierres } from "@/plan/lectura";
import type { Tablero } from "@/tablero/calculo";
import { obtenerResumen } from "@/tablero/datos";
import { vigenteEn } from "../plan/vista";
import { especiesSimulables } from "./serializar-simulacion";
import { aVistaOperar } from "./serializar";
import type { VistaOperar } from "./tipos";

/** Las entradas del armador con el día de Colombia `hoy` (medianoche UTC). */
export async function leerEntradas(db: PrismaClient, hoy: Date): Promise<EntradasInforme> {
  const proximos = await leerProximos(db, hoy);
  const proximosUsd = await leerProximosEnUsd(db, hoy);
  const [resumen, versiones, calendario] = await Promise.all([obtenerResumen(db), leerVersiones(db), calendarioBvc(db)]);
  const vigente = vigenteEn(versiones, hoy);
  const reglas = vigente ? await leerReglas(db, vigente.id) : [];
  const cierresDeReglas = await ultimosCierres(db, reglas.flatMap((r) => (r.instrumentoId === null ? [] : [r.instrumentoId])));
  return {
    tablero: resumen.tablero,
    incompletas: resumen.incompletas,
    calendario,
    plan: vigente ? { numero: vigente.version, vigenteDesde: vigente.vigenteDesde, reglas } : null,
    cierresDeReglas,
    proximos,
    proximosUsd,
  };
}

/**
 * El precio de Yahoo del día por especie (solo el dueño; la lectura es opcional: si falla, el campo queda vacío y al registro va solo
 * el nombre del error). `hoy` es el día de Colombia (medianoche UTC) y `ahora` el reloj, para decidir el «dato viejo».
 */
async function yahooPorEspecie(db: PrismaClient, ids: readonly string[], hoy: Date, ahora: Date): Promise<ReadonlyMap<string, YahooVista>> {
  try {
    const filas = await Promise.all(ids.map(async (id) => {
      const precio = precioYahooDelDia(await leerVigentesDelDia(db, id, hoy), ahora);
      return [id, precio === null ? null : aYahooVista(precio)] as const;
    }));
    return new Map(filas.flatMap(([id, v]) => (v === null ? [] : [[id, v] as const])));
  } catch (error) {
    console.error(`[operar] el precio de Yahoo no se pudo leer; el campo queda vacío (${error instanceof Error ? error.name : "desconocido"})`);
    return new Map();
  }
}

/** Con `conYahoo` (solo el dueño) cada especie trae el precio de Yahoo del día para prellenar el simulador. */
export interface OpcionesOperar {
  readonly conYahoo?: boolean;
  readonly ahora?: Date;
}

/**
 * Lo que devuelve `datosDeOperar`: la vista (que va a la pantalla) y el tablero que se leyó para armarla. El tablero NO es de la vista (trae Decimal y no se serializa): la
 * página lo separa y se lo pasa a la hoja de vida, para que su análisis no lo lea de nuevo.
 */
export type DatosDeOperar = VistaOperar & { readonly tablero: Tablero };

/** El informe y las especies del simulador «¿Y si…?» (las filas del tablero que ya se leyeron, vivas y cerradas), y ese tablero. */
export async function datosDeOperar(db: PrismaClient, hoy: Date, opciones: OpcionesOperar = {}): Promise<DatosDeOperar> {
  const entradas = await leerEntradas(db, hoy);
  const simulables = especiesSimulables([...entradas.tablero.filas, ...entradas.tablero.cerradas]);
  const yahoo = opciones.conYahoo === true ? await yahooPorEspecie(db, simulables.map((e) => e.id), hoy, opciones.ahora ?? new Date()) : new Map<string, YahooVista>();
  const especies = simulables.map((e) => { const y = yahoo.get(e.id); return y === undefined ? e : { ...e, yahoo: y }; });
  return { ...aVistaOperar(armarInforme(entradas, hoy)), especies, tablero: entradas.tablero };
}
