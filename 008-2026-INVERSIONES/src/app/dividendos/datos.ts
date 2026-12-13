import "server-only";
/**
 * Lo que arma /dividendos: lee (src/dividendos/leer.ts), calcula con las funciones puras de src/dividendos/ y deja la vista en texto
 * (serializar.ts). Solo lectura. Un fallo de la base se propaga: la página lo muestra como «No se pudo leer la base».
 * El `hoy` es el día de Colombia (medianoche UTC) que pone la página; aquí nadie lee el reloj.
 */
import type { PrismaClient } from "@prisma/client";
import { controlar, eventosVigentes } from "@/dividendos/controles";
import { leerEntradaPanel } from "@/dividendos/leer";
import { pagadoNeto } from "@/dividendos/pagado";
import { proyectar } from "@/dividendos/proyeccion";
import { rentabilidades } from "@/dividendos/rentabilidad";
import { HORIZONTES } from "./parametros";
import { aVistaDividendos } from "./serializar";
import type { ClaveHorizonte, VistaDividendos } from "./tipos";

export async function datosDividendos(db: PrismaClient, hoy: Date, horizonte: ClaveHorizonte): Promise<VistaDividendos> {
  const e = await leerEntradaPanel(db, hoy);
  const pagado = pagadoNeto(e.cobrados, hoy);
  return aVistaDividendos({
    hoy,
    nemotecnicos: e.nemotecnicos,
    pagado,
    rentabilidades: rentabilidades(pagado, e.costos),
    proyeccion: proyectar({ decretos: e.decretos, movimientos: e.movimientos }, hoy, HORIZONTES[horizonte].meses),
    controlados: controlar({ eventos: eventosVigentes(e.yahoo), cobrados: e.cobrados, decretos: e.decretos, movimientos: e.movimientos }),
    decretosEnUsd: e.decretosEnUsd,
    horizonte,
    sinCosto: e.sinCosto,
    avisos: e.avisos,
  });
}
