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
import { ESPERADOS_ERROR } from "@/esperados/textos";
import { leerTodosLosEsperadosUnidos } from "@/esperados/unidos";
import { HORIZONTES } from "./parametros";
import { aVistaDividendos } from "./serializar";
import { registrarDescartes } from "./registrar-descartes";
import { aVistaEsperados, type SeccionEsperadosVista } from "./serializar-esperados";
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

/** El código que deja el log cuando falla la lectura de los esperados: nunca el mensaje del sistema, ni ids ni valores. */
const CODIGO_FALLO_ESPERADOS = "ESPERADOS_LECTURA_FALLIDA";

/**
 * La sección «Esperado · estimado · no es caja»: SOLO los esperados unidos a su decreto vigente (src/esperados/unidos.ts), de todas las especies que los tienen.
 * Solo lectura y aparte de datosDividendos: un fallo de esta lectura es un ERROR con el texto fijo y no tumba la pantalla. Se llama después de exigir al dueño.
 */
export async function datosEsperados(db: PrismaClient, hoy: Date): Promise<SeccionEsperadosVista> {
  try {
    const unidos = await leerTodosLosEsperadosUnidos(db, hoy);
    registrarDescartes(unidos.descartados);
    const ids = [...new Set(unidos.unidos.map((u) => u.esperado.instrumentoId))];
    const instrumentos = ids.length === 0 ? [] : await db.instrumento.findMany({ where: { id: { in: ids } }, select: { id: true, nemotecnico: true } });
    const nemotecnicos = new Map(instrumentos.flatMap((i) => (i.nemotecnico === null ? [] : [[i.id, i.nemotecnico] as const])));
    return aVistaEsperados(unidos, nemotecnicos, hoy);
  } catch {
    console.error(`[dividendos] ${CODIGO_FALLO_ESPERADOS}`);
    return { tipo: "ERROR", texto: ESPERADOS_ERROR };
  }
}
