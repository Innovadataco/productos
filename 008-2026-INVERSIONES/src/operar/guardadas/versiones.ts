/**
 * D-038 · con qué se calculó la simulación guardada: lo necesario para reproducirla o explicarla. Puro salvo por `process.env.APP_VERSION`.
 * - El motor es el sha de 40 hex del despliegue (Dockerfile; el mismo de /api/salud). Sin la variable es «local»; mal formada lanza.
 * - La caja (VB del Líder): saldo escrito ⇒ ESCRITA; vacío con certificación de A&V ⇒ AV con SOLO su id y su fecha de corte; vacío sin
 *   certificación ⇒ SIN_CERTIFICACION. Nunca fondos, carga ni nombre de archivo.
 * - La fila de la tarifa va por lado; sin tarifa vigente de un lado, null.
 */
import { VERSION_PUNTOS } from "@/analisis/puntos/tipos";
import { VERSION_VEREDICTO } from "@/operar/decision/parametros";
import type { TarifaSimulada, TarifasVigentes } from "@/operar/simulador/tipos";
import type { UmbralesSenales } from "@/operar/senales/umbrales";
import { copiarVersionesDueno, type VersionesDueno } from "./dto-dueno";
import type { CajaGuardada, VersionTarifaGuardada, VersionesGuardadas } from "./tipos";

/** La certificación de A&V de la caja citada: SOLO su id y su fecha de corte. */
export interface CertificacionCitada {
  readonly id: string;
  readonly fechaCorte: Date;
}

export interface EntradaVersiones {
  /** El instante del cálculo. */
  readonly instanteCalculo: Date;
  /** El día de Colombia (medianoche UTC). */
  readonly hoy: Date;
  readonly cierre: { readonly fecha: Date; readonly fuente?: string | undefined; readonly traidoEn?: Date | undefined } | null;
  readonly tarifas: TarifasVigentes;
  readonly plan: { readonly id: string; readonly version: number; readonly vigenteDesde: Date } | null;
  /** El saldo que escribió el dueño (texto); null si lo dejó vacío. */
  readonly saldo: string | null;
  /** La certificación de A&V de donde sale la caja: SOLO su id y su fecha de corte; null si no hay. */
  readonly certificacion: CertificacionCitada | null;
  readonly semilla: number;
  readonly trayectorias: number;
}

/** D-039 fase 2 (G2) · lo que necesita la fila del DUEÑO: sin plan, sin saldo y sin certificación (no cita la caja ni el plan). */
export type EntradaVersionesDueno = Omit<EntradaVersiones, "plan" | "saldo" | "certificacion">;

const MOTOR_SHA = /^[0-9a-f]{40}$/;
const MOTOR_LOCAL = "local";
const dia = (d: Date): string => d.toISOString().slice(0, 10);

/** El motor: el sha horneado en la imagen; «local» sin la variable; una variable mal formada lanza (sin repetir su valor). */
function motorDe(valor: string | undefined): string {
  if (valor === undefined) return MOTOR_LOCAL;
  if (!MOTOR_SHA.test(valor)) throw new RangeError("APP_VERSION no es un sha de 40 hex.");
  return valor;
}

function tarifaDe(t: TarifaSimulada | undefined): VersionTarifaGuardada | null {
  return t === undefined ? null : { version: t.version, comisionista: t.comisionista, vigenteDesde: dia(t.vigenteDesde) };
}

function cajaDe(saldo: string | null, certificacion: CertificacionCitada | null): CajaGuardada {
  if (saldo !== null) return { fuenteCaja: "ESCRITA" };
  if (certificacion === null) return { fuenteCaja: "SIN_CERTIFICACION" };
  return { fuenteCaja: "AV", certificacionId: certificacion.id, fechaCorte: dia(certificacion.fechaCorte) };
}

export function versionesDe(e: EntradaVersiones): VersionesGuardadas {
  return {
    instanteCalculo: e.instanteCalculo.toISOString(),
    hoy: dia(e.hoy),
    cierre: e.cierre === null ? null : { fecha: dia(e.cierre.fecha), fuente: e.cierre.fuente ?? null, traidoEn: e.cierre.traidoEn?.toISOString() ?? null },
    tarifaCompra: tarifaDe(e.tarifas.COMPRA),
    tarifaVenta: tarifaDe(e.tarifas.VENTA),
    plan: e.plan === null ? null : { id: e.plan.id, version: e.plan.version, vigenteDesde: dia(e.plan.vigenteDesde) },
    veredicto: VERSION_VEREDICTO,
    puntos: VERSION_PUNTOS,
    motor: motorDe(process.env.APP_VERSION),
    reproduccion: { semilla: e.semilla, trayectorias: e.trayectorias },
    ...cajaDe(e.saldo, e.certificacion),
  };
}

/** D-039 fase 2 (G2, type-design M6) · las versiones de la fila del DUEÑO: caja `NO_APLICA` (sin id ni corte) y plan null, sin banderas: el tipo no deja pasar saldo, certificación ni plan. E3' T5b · `umbrales` es la fila MARCADA de las señales (de `umbralesDeSenales`), o null sin fila: la fila guardada cita su {id, version}. */
export function versionesDeDueno(e: EntradaVersionesDueno, umbrales: UmbralesSenales | null): VersionesDueno {
  return copiarVersionesDueno({ ...versionesDe({ ...e, plan: null, saldo: null, certificacion: null }), fuenteCaja: "NO_APLICA" }, umbrales);
}
