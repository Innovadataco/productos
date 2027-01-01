/** Los textos de §3.6 del plan, palabra por palabra. */
import { expect, test } from "vitest";
import { textoDeAlerta, textoDeCodigo, textoDeCorte, TEXTO_NUMERO_ANTERIOR } from "@/agente/aviso-envio/textos";

const ZONA = "America/Bogota";
const AHORA = new Date("2027-01-03T20:00:00Z");
const HOY = new Date("2027-01-03T14:05:00Z");
const ALERTA = "Vigía ve una posible alerta desde las 09:05. Es una lectura automática y puede equivocarse. Ábralo para revisarla.";
const CORTE = "Vigía está desconectado de X desde las 09:05 y no lee menciones nuevas. Ábralo si quiere volver a conectarlo.";

test("la alerta, sin tope", () => {
  expect(textoDeAlerta(HOY, AHORA, ZONA, null)).toBe(ALERTA);
});

test("la alerta con las tres frases del tope", () => {
  expect(textoDeAlerta(HOY, AHORA, ZONA, "unica"))
    .toBe(`${ALERTA} Hoy ya no le enviaré más mensajes. Abra Vigía para ver cómo sigue.`);
  expect(textoDeAlerta(HOY, AHORA, ZONA, "una_cuenta"))
    .toBe(`${ALERTA} Hoy ya no le enviaré más mensajes sobre una de sus cuentas; sobre el resto, sí. Abra Vigía para ver cómo sigue.`);
  expect(textoDeAlerta(HOY, AHORA, ZONA, "algunas_cuentas"))
    .toBe(`${ALERTA} Hoy ya no le enviaré más mensajes sobre algunas de sus cuentas; sobre el resto, sí. Abra Vigía para ver cómo sigue.`);
});

test("el corte", () => {
  expect(textoDeCorte(HOY, AHORA, ZONA)).toBe(CORTE);
});

test("si no es de hoy en la zona del cliente, lleva la fecha", () => {
  const manana = new Date("2027-01-04T15:00:00Z");
  expect(textoDeCorte(HOY, manana, ZONA)).toContain("desde las 09:05 del 3 de enero y no lee");
  expect(textoDeAlerta(HOY, manana, ZONA, null)).toContain("desde las 09:05 del 3 de enero. Es");
  // Las 23:30 del 3 en Bogotá ya son del 4 en Madrid.
  const tarde = new Date("2027-01-04T04:30:00Z");
  expect(textoDeCorte(tarde, new Date("2027-01-04T05:30:00Z"), ZONA)).toContain("desde las 23:30 del 3 de enero");
  expect(textoDeCorte(tarde, new Date("2027-01-04T05:30:00Z"), "Europe/Madrid")).toContain("desde las 05:30 y no lee");
});

test("el código y el número anterior", () => {
  expect(textoDeCodigo("004211")).toBe("Su código de Vigía es 004211. Vence en 10 minutos. No lo comparta.");
  expect(TEXTO_NUMERO_ANTERIOR).toBe("Cambiaron los avisos de Vigía para este número. Si usted no lo pidió, llame a IDC.");
});
