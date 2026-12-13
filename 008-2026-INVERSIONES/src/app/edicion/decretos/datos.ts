/**
 * Qué lee /edicion/decretos: las especies (acciones registradas), el historial de versiones con sus textos ya formateados
 * (etiqueta, chip, valor en es-CO, fechas en hora de Colombia, «Por»), el decreto que abre ?cargar= (sus cuotas vigentes con la
 * versión de partida) y lo que se puede anular. Solo lectura, con `select` explícito (nunca la fila cruda).
 */
import "server-only";
import type { Prisma, PrismaClient } from "@prisma/client";
import { leerHistorial, type VersionLeida } from "@/datos-oficiales/decretos/historial";
import { estadoDe } from "@/datos-oficiales/decretos/historial-estado";
import { dolares } from "@/datos-oficiales/decretos/moneda";
import { dia, diaColombia, horaColombia } from "../../_plan/serializar";
import { fecha } from "../../tablero/formato";
import { TEXTOS_DECRETOS as T } from "./textos-decretos";
import type { CuotaAnulable, CuotaEditable, DatosEdicionDecretos, DecretoEditable, EspecieDecreto, TipoDecretoEditable, VersionVista } from "./tipos-decretos";

export interface ConsultaDecretos {
  readonly guardada?: string | string[] | undefined;
  readonly cargar?: string | string[] | undefined;
}

/** «ESPECIE|TIPO|AAAA-MM-DD»: el decreto que abre el formulario. */
const CARGAR = /^([A-Z0-9]{2,20})\|(ORDINARIO|EXTRAORDINARIO)\|(\d{4}-\d{2}-\d{2})$/;
const MILES = /\B(?=(\d{3})+(?!\d))/g;
const PRIMERA_CUOTA: CuotaEditable = { cuota: 1, valor: "", fechaEx: "", fechaPago: "", versionBase: 0 };
const VACIO: DecretoEditable = { especie: "", tipo: "ORDINARIO", fechaAnuncio: "", moneda: "COP", referencia: "", nota: "", cuotas: [PRIMERA_CUOTA], reservadas: [], existente: false };

/** «1234.5» → «1.234,5» (como se escribe en la ficha): miles con punto, decimales con coma, sin ceros de sobra. */
function valorEs(d: Prisma.Decimal): string {
  const [entero = "0", fraccion] = d.toFixed().split(".");
  const conMiles = entero.replace(MILES, ".");
  return fraccion ? `${conMiles},${fraccion}` : conMiles;
}

const claveDeCarga = (v: VersionLeida): string => `${v.nemotecnico}|${v.tipo}|${dia(v.fechaAnuncio)}`;
const vigente = (v: VersionLeida): boolean => v.reemplazadoEn === null;
const etiquetaDe = (v: VersionLeida): string => `${v.nemotecnico} ${v.tipo === "ORDINARIO" ? "ord." : "extra."} ${v.cuota} · v${v.version}`;
const porDe = (rol: string | null): string => (rol === "DUENO" ? T.POR_DUENO : rol === "FAMILIA" ? T.POR_FAMILIA : T.SIN_DATO);
/** «12-ene-2027 09:10», hora de Colombia. */
const registrada = (d: Date): string => `${fecha(diaColombia(d))} ${horaColombia(d).slice(11)}`;

function aVersionVista(v: VersionLeida): VersionVista {
  const estado = estadoDe(v);
  return {
    id: v.id,
    etiqueta: etiquetaDe(v),
    estado: estado.tipo,
    reemplazadaEl: estado.tipo === "REEMPLAZADA" ? fecha(diaColombia(estado.el)) : null,
    valor: v.moneda === "USD" ? dolares(v.valorPorAccion.toFixed()) : `$ ${valorEs(v.valorPorAccion)}`,
    fechaEx: fecha(dia(v.fechaEx)),
    registrada: registrada(v.registradoEn),
    por: porDe(v.por),
    nota: v.nota,
    cargar: estado.tipo === "VIGENTE" ? claveDeCarga(v) : null,
  };
}

const aCuota = (v: VersionLeida): CuotaEditable => ({ cuota: v.cuota, valor: valorEs(v.valorPorAccion), fechaEx: dia(v.fechaEx), fechaPago: dia(v.fechaPago), versionBase: v.version });

/** Las cuotas vigentes (sin anular) que se pueden anular. */
function aAnulable(v: VersionLeida): CuotaAnulable {
  return {
    id: v.id,
    etiqueta: etiquetaDe(v),
    decreto: { especie: v.nemotecnico, tipo: v.tipo as TipoDecretoEditable, fechaAnuncio: dia(v.fechaAnuncio), moneda: v.moneda, referencia: v.referenciaOficial },
    cuota: aCuota(v),
  };
}

/** El decreto pedido con ?cargar=, con sus cuotas vigentes; vacío si el texto no es de un decreto guardado. */
function formularioDe(historial: readonly VersionLeida[], cargar: string | string[] | undefined): DecretoEditable {
  const partes = typeof cargar === "string" ? CARGAR.exec(cargar) : null;
  if (!partes) return VACIO;
  const vigentes = historial.filter((v) => claveDeCarga(v) === cargar && vigente(v)).sort((a, b) => a.cuota - b.cuota);
  const activas = vigentes.filter((v) => !v.anulada);
  const primera = activas[0];
  if (!primera) return VACIO;
  return {
    especie: primera.nemotecnico,
    tipo: primera.tipo,
    fechaAnuncio: dia(primera.fechaAnuncio),
    moneda: primera.moneda,
    referencia: primera.referenciaOficial,
    nota: primera.nota ?? "",
    cuotas: activas.map(aCuota),
    reservadas: vigentes.filter((v) => v.anulada).map((v) => v.cuota),
    existente: true,
  };
}

async function leerEspeciesDecretos(db: Pick<PrismaClient, "instrumento">): Promise<EspecieDecreto[]> {
  const filas = await db.instrumento.findMany({ where: { tipo: "ACCION", nemotecnico: { not: null } }, select: { id: true, nemotecnico: true }, orderBy: { nemotecnico: "asc" } });
  return filas.map((f) => ({ id: f.id, nemotecnico: f.nemotecnico ?? "" }));
}

const guardadaDe = (g: string | string[] | undefined): DatosEdicionDecretos["guardada"] => (g === "1" ? "GUARDADA" : g === "sin-cambios" ? "SIN_CAMBIOS" : null);

export async function datosEdicionDecretos(db: Pick<PrismaClient, "dividendoDecretado" | "instrumento">, consulta: ConsultaDecretos): Promise<DatosEdicionDecretos> {
  const [especies, versiones] = await Promise.all([leerEspeciesDecretos(db), leerHistorial(db)]);
  return {
    especies,
    formulario: formularioDe(versiones, consulta.cargar),
    historial: versiones.map(aVersionVista),
    anulables: versiones.filter((v) => vigente(v) && !v.anulada).map(aAnulable),
    guardada: guardadaDe(consulta.guardada),
  };
}
