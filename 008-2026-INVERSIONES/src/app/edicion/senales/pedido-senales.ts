/**
 * El pedido de /edicion/senales (D-039 F6): lo que manda el formulario, leído con EXACTAMENTE sus tres claves {umbrales, motivo, versionBase} y los seis umbrales con
 * EXACTAMENTE sus claves. Los rangos son los de `RANGOS_UMBRALES_SENALES` (una sola fuente, con su prueba espejo contra las CHECK de las migraciones). Los porcentajes
 * se escriben como en la ficha («1,5») o llegan como número JSON, y llevan hasta 2 decimales (la columna es DECIMAL(5,2): más se redondearían en silencio); los días,
 * enteros. Los errores llevan solo campo y código, nunca el valor ni las claves desconocidas. El autor NO viaja aquí: sale de la sesión. Puro.
 */
import { Prisma } from "@prisma/client";
import { Errores, objetoConClaves, texto } from "@/plan/edicion/comun";
import type { ErrorCampo } from "@/plan/errores";
import { leerMontoEs } from "@/plan/importar/valores-es";
import { RANGOS_UMBRALES_SENALES, validarUmbralesSenales, type CampoUmbralSenal, type ValoresUmbralesSenales } from "@/operar/senales/umbrales";

export type LecturaSenales =
  | { readonly ok: true; readonly umbrales: ValoresUmbralesSenales; readonly motivo: string; readonly versionBase: number }
  | { readonly ok: false; readonly errores: readonly ErrorCampo[] };

const CLAVES = ["umbrales", "motivo", "versionBase"] as const;
const CAMPOS = Object.keys(RANGOS_UMBRALES_SENALES) as readonly CampoUmbralSenal[];
const DECIMALES_PCT = 2;
const MAX_LARGO_NUMERO = 16;
/** La v1 la siembra la migración: la versión de partida es siempre ≥ 1. */
const MIN_VERSION_BASE = 1;
const MAX_VERSION = 1_000_000_000;

/** El motivo (hasta 2000 caracteres, 4 bytes cada uno) y lo demás de sobra. */
export const MAX_CUERPO_SENALES = 2000 * 4 + 1024;

/** Un número como texto de la ficha o como número JSON; null si no se puede leer. */
function leerNumero(v: unknown): Prisma.Decimal | null {
  if (typeof v === "number") return Number.isFinite(v) ? new Prisma.Decimal(v) : null;
  if (typeof v !== "string" || v.length > MAX_LARGO_NUMERO) return null;
  const leido = leerMontoEs(v, true);
  return leido === null ? null : new Prisma.Decimal(leido);
}

function numerico(e: Errores, campo: CampoUmbralSenal, v: unknown): number | undefined {
  const d = leerNumero(v);
  if (d === null) return e.anotar(campo, "FORMATO_INVALIDO");
  const { min, max, entero } = RANGOS_UMBRALES_SENALES[campo];
  if (entero && !d.isInteger()) return e.anotar(campo, "DEBE_SER_ENTERO");
  if (!entero && d.decimalPlaces() > DECIMALES_PCT) return e.anotar(campo, "DECIMALES_DE_MAS");
  return d.lt(min) || d.gt(max) ? e.anotar(campo, "FUERA_DE_RANGO") : d.toNumber();
}

function motivo(e: Errores, v: unknown): string | undefined {
  const t = texto(e, "motivo", v);
  if (t === undefined) return undefined;
  const limpio = t.trim();
  return limpio === "" ? e.anotar("motivo", "VACIO") : limpio;
}

const versionBaseDe = (v: unknown): number | null => (typeof v === "number" && Number.isSafeInteger(v) && v >= MIN_VERSION_BASE && v < MAX_VERSION ? v : null);

/** Los seis umbrales: lo que falta se dice por campo, lo que sobra se dice una vez («umbrales») sin su nombre; nada se rellena. */
function leerUmbrales(e: Errores, valor: unknown): Record<string, number | undefined> | undefined {
  if (typeof valor !== "object" || valor === null || Array.isArray(valor)) return e.anotar("umbrales", "FORMATO_INVALIDO");
  const crudo = valor as Record<string, unknown>;
  if (Object.keys(crudo).some((clave) => !(CAMPOS as readonly string[]).includes(clave))) e.anotar("umbrales", "CLAVES_DESCONOCIDAS");
  const leido: Record<string, number | undefined> = {};
  for (const campo of CAMPOS) leido[campo] = Object.hasOwn(crudo, campo) ? numerico(e, campo, crudo[campo]) : e.anotar(campo, "FALTA");
  return leido;
}

export function leerPedidoSenales(valor: unknown): LecturaSenales {
  const r = objetoConClaves(valor, CLAVES);
  if (r === null) return { ok: false, errores: [{ campo: "cuerpo", codigo: "FORMATO_INVALIDO" }] };
  const e = new Errores();
  const versionBase = versionBaseDe(r["versionBase"]) ?? e.anotar("versionBase", "FORMATO_INVALIDO");
  const leido = leerUmbrales(e, r["umbrales"]);
  const motivoLeido = motivo(e, r["motivo"]);
  if (e.hay || leido === undefined || versionBase === undefined || motivoLeido === undefined) return { ok: false, errores: e.lista };
  // La misma validación del dominio, como segunda guardia (los dos caminos no pueden discrepar).
  const final = validarUmbralesSenales(leido);
  if (!final.ok) return { ok: false, errores: [{ campo: "cuerpo", codigo: "FORMATO_INVALIDO" }] };
  return { ok: true, umbrales: Object.freeze(final.umbrales), motivo: motivoLeido, versionBase };
}
