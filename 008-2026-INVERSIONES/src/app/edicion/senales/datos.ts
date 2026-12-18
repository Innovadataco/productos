/**
 * Qué lee /edicion/senales: la versión vigente por el lector de siempre (`leerUmbralesSenales`, la de mayor número: contra ella se crea la nueva) y las
 * últimas versiones como historia. Sin ninguna fila no hay vigente: el formulario no se pinta (la v1 la siembra la migración y el código no trae valores por
 * omisión). Solo lectura.
 */
import "server-only";
import type { PrismaClient } from "@prisma/client";
import { leerUmbralesSenales, type ValoresUmbralesSenales } from "@/operar/senales/umbrales";
import { fecha } from "../../tablero/formato";
import type { DatosEdicionSenales, ValoresSenales, VersionSenalVista } from "./tipos-senales";

const HISTORIA = 20;
const VERSION = /^[1-9][0-9]{0,8}$/;
const DESFASE_BOGOTA_MS = 5 * 3_600_000;

const coma = (n: number): string => String(n).replace(".", ",");

/** Los seis valores como los escribe el dueño en la ficha («1,5»). */
export function valoresDe(u: ValoresUmbralesSenales): ValoresSenales {
  return {
    dividendoDiasAviso: coma(u.dividendoDiasAviso),
    comisionPctAviso: coma(u.comisionPctAviso),
    historiaDistanciaPctAviso: coma(u.historiaDistanciaPctAviso),
    puntasDiferenciaPctAviso: coma(u.puntasDiferenciaPctAviso),
    puntasBandaPct: coma(u.puntasBandaPct),
    puntasBandaToleranciaPct: coma(u.puntasBandaToleranciaPct),
  };
}

/** «Dividendo 20 días · Comisión 1,5 % · …»: lo que quedó fijado en esa versión. */
export function resumenDe(u: ValoresUmbralesSenales): string {
  return [
    `Dividendo ${coma(u.dividendoDiasAviso)} días`,
    `Comisión ${coma(u.comisionPctAviso)} %`,
    `Historia ${coma(u.historiaDistanciaPctAviso)} %`,
    `Puntas ${coma(u.puntasDiferenciaPctAviso)} %`,
    `Banda ${coma(u.puntasBandaPct)} %`,
    `Tolerancia ${coma(u.puntasBandaToleranciaPct)} %`,
  ].join(" · ");
}

/** «17-mar-2027 18:41», en hora de Colombia. */
function fechaHora(instante: Date): string {
  const bogota = new Date(instante.getTime() - DESFASE_BOGOTA_MS).toISOString();
  return `${fecha(bogota.slice(0, 10))} ${bogota.slice(11, 16)}`;
}

const SELECCION_HISTORIA = {
  version: true, creadaEn: true, motivo: true, dividendoDiasAviso: true, comisionPctAviso: true, historiaDistanciaPctAviso: true,
  puntasDiferenciaPctAviso: true, puntasBandaPct: true, puntasBandaToleranciaPct: true,
} as const;

export async function datosEdicionSenales(db: Pick<PrismaClient, "umbralSenalVersion">, guardada: string | string[] | undefined): Promise<DatosEdicionSenales> {
  const vigente = await leerUmbralesSenales(db);
  const filas = await db.umbralSenalVersion.findMany({ orderBy: { version: "desc" }, take: HISTORIA, select: SELECCION_HISTORIA });
  const historia: VersionSenalVista[] = filas.map((f) => ({
    version: f.version,
    creada: fechaHora(f.creadaEn),
    motivo: f.motivo,
    resumen: resumenDe({
      dividendoDiasAviso: f.dividendoDiasAviso,
      comisionPctAviso: f.comisionPctAviso.toNumber(),
      historiaDistanciaPctAviso: f.historiaDistanciaPctAviso.toNumber(),
      puntasDiferenciaPctAviso: f.puntasDiferenciaPctAviso.toNumber(),
      puntasBandaPct: f.puntasBandaPct.toNumber(),
      puntasBandaToleranciaPct: f.puntasBandaToleranciaPct.toNumber(),
    }),
  }));
  const n = typeof guardada === "string" && VERSION.test(guardada) ? Number(guardada) : null;
  return {
    vigente: vigente === null ? null : { version: vigente.version, valores: valoresDe(vigente) },
    historia,
    guardada: n !== null && historia.some((h) => h.version === n) ? n : null,
  };
}
