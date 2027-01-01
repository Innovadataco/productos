/** Los textos que salen, palabra por palabra. Ninguno recibe el nombre del cliente ni de terceros. */
import { diasDesde, fechaCorta, horaDeReloj, relojDe } from "@/ahora/tiempo";

/** Cuál frase va la decide la base al tomar el envío. */
export type DiceTope = "unica" | "una_cuenta" | "algunas_cuentas" | null;

const FRASES = {
  unica: "Hoy ya no le enviaré más mensajes. Abra Vigía para ver cómo sigue.",
  una_cuenta: "Hoy ya no le enviaré más mensajes sobre una de sus cuentas; sobre el resto, sí. Abra Vigía para ver cómo sigue.",
  algunas_cuentas: "Hoy ya no le enviaré más mensajes sobre algunas de sus cuentas; sobre el resto, sí. Abra Vigía para ver cómo sigue.",
} as const;

export const TEXTO_NUMERO_ANTERIOR =
  "Cambiaron los avisos de Vigía para este número. Si usted no lo pidió, llame a IDC.";

/** «las 09:05», y con la fecha si no es de hoy en la zona del cliente. */
function momento(desde: Date, ahora: Date, zona: string): string {
  const hora = horaDeReloj(relojDe(desde, zona)).padStart(5, "0");
  return diasDesde(desde, ahora, zona) === 0 ? `las ${hora}` : `las ${hora} del ${fechaCorta(desde, zona)}`;
}

export function textoDeAlerta(desde: Date, ahora: Date, zona: string, diceTope: DiceTope): string {
  const alerta = `Vigía ve una posible alerta desde ${momento(desde, ahora, zona)}. `
    + "Es una lectura automática y puede equivocarse. Ábralo para revisarla.";
  return diceTope === null ? alerta : `${alerta} ${FRASES[diceTope]}`;
}

export const textoDeCorte = (desde: Date, ahora: Date, zona: string): string =>
  `Vigía está desconectado de X desde ${momento(desde, ahora, zona)} y no lee menciones nuevas. `
  + "Ábralo si quiere volver a conectarlo.";

export const textoDeCodigo = (codigo: string): string =>
  `Su código de Vigía es ${codigo}. Vence en 10 minutos. No lo comparta.`;
