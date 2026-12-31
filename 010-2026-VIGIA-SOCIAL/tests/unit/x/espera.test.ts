import { describe, expect, test } from "vitest";
import * as errores from "@/x/errores";
import { decidir } from "@/x/espera";
import { resolverAjustes } from "@/x/parametros";
import type { Intento } from "@/x/transporte";
import { AHORA } from "./apoyo/x-simulado";

const AJUSTES = resolverAjustes();
const enSegundos = (s: number) => String(Math.floor(AHORA.getTime() / 1000) + s);
const respuesta = (estado: number, cabeceras: Record<string, string> = {}, cuerpo: unknown = {}): Intento => ({
  clase: "respuesta",
  estado,
  cabeceras: new Headers(cabeceras),
  cuerpo,
});
const decide = (i: Intento, numero = 1, azar = 0.5) => decidir(i, numero, AHORA, azar, AJUSTES);
const error = (i: Intento, numero = 1) => {
  const d = decide(i, numero);
  if (d.accion !== "fallar") throw new Error("se esperaba un fallo");
  return d.error;
};
const espera = (i: Intento, numero = 1, azar = 0.5) => {
  const d = decide(i, numero, azar);
  if (d.accion !== "reintentar") throw new Error("se esperaba un reintento");
  return d.esperaMs;
};

describe("decidir ante un 429", () => {
  test("retry-after manda sobre x-rate-limit-reset", () => {
    expect(espera(respuesta(429, { "retry-after": "7", "x-rate-limit-reset": enSegundos(30) }))).toBe(7_000);
  });

  test("sin retry-after espera hasta el reset", () => {
    expect(espera(respuesta(429, { "x-rate-limit-reset": enSegundos(30) }))).toBe(30_000);
  });

  test("sin cabeceras, la espera crece y lleva azar", () => {
    expect(espera(respuesta(429), 1, 0)).toBe(1_000);
    expect(espera(respuesta(429), 2, 0)).toBe(2_000);
    expect(espera(respuesta(429), 2, 0.5)).toBe(2_500);
  });

  test.each<[Record<string, string>]>([
    [{ "retry-after": "0" }],
    [{ "retry-after": "-5" }],
    [{ "retry-after": "pronto" }],
    [{ "retry-after": "Wed, 02 Jan 2030 00:00:00 GMT" }],
    [{ "retry-after": "99999999999999999999" }],
    [{ "x-rate-limit-reset": "1" }],
    [{ "x-rate-limit-reset": "" }],
  ])("una cabecera que no vale no da espera cero: %j", (cabeceras) => {
    expect(espera(respuesta(429, cabeceras), 1, 0)).toBe(1_000);
  });

  test("por encima del tope no espera: dice cuándo volver", () => {
    const e = error(respuesta(429, { "retry-after": "900" }));
    expect(e).toBeInstanceOf(errores.ErrorXLimite);
    expect((e as errores.ErrorXLimite).volverEn).toEqual(new Date(AHORA.getTime() + 900_000));
  });

  test("al agotar los intentos dice cuándo volver", () => {
    const e = error(respuesta(429, { "retry-after": "7" }), 3);
    expect((e as errores.ErrorXLimite).volverEn).toEqual(new Date(AHORA.getTime() + 7_000));
  });

  test.each([
    [{ type: "https://api.x.com/2/problems/usage-capped" }],
    [{ errors: [{ type: "https://api.x.com/2/problems/usage-capped" }] }],
  ])("el tope de uso no se reintenta: %j", (cuerpo) => {
    expect(error(respuesta(429, {}, cuerpo))).toBeInstanceOf(errores.ErrorXSinCreditos);
  });

  test.each([[null], ["usage-capped"], [{ errors: "x" }], [{ errors: [null] }]])(
    "un cuerpo raro no se toma por tope de uso: %j",
    (cuerpo) => {
      expect(decide(respuesta(429, {}, cuerpo)).accion).toBe("reintentar");
    },
  );
});

describe("decidir ante una cuenta sin fondos", () => {
  const tipos = ["credits-depleted", "usage-capped", "spend-cap-reached"].map((t) => `https://api.x.com/2/problems/${t}`);
  const casos = tipos.flatMap((type) => [400, 403, 429].map((estado) => [estado, type] as const));

  test.each(casos)("un %s con %s no se reintenta ni se toma por falta de permiso", (estado, type) => {
    for (const cuerpo of [{ type }, { errors: [{ type }] }]) {
      expect(error(respuesta(estado, { "retry-after": "7" }, cuerpo))).toBeInstanceOf(errores.ErrorXSinCreditos);
    }
  });

  test("un 403 o un 429 corrientes siguen igual", () => {
    const cuerpo = { type: "https://api.x.com/2/problems/otro" };
    expect(error(respuesta(403, {}, cuerpo))).toBeInstanceOf(errores.ErrorXSinPermiso);
    expect(decide(respuesta(429, {}, cuerpo)).accion).toBe("reintentar");
  });

  test("fuera de 4xx el tipo no cambia nada", () => {
    expect(decide(respuesta(503, {}, { type: tipos[2] })).accion).toBe("reintentar");
  });
});

describe("decidir ante lo demás", () => {
  test.each([
    [401, errores.ErrorXTokenNoAceptado],
    [402, errores.ErrorXSinCreditos],
    [403, errores.ErrorXSinPermiso],
    [400, errores.ErrorXPeticionRechazada],
    [404, errores.ErrorXPeticionRechazada],
  ])("un %s falla sin reintentar", (estado, clase) => {
    expect(error(respuesta(estado))).toBeInstanceOf(clase);
  });

  test.each([
    respuesta(500),
    respuesta(503),
    { clase: "no_salio" } as const,
    { clase: "incierto" } as const,
  ])("se reintenta y al final es «no disponible»: %j", (intento) => {
    expect(espera(intento, 1, 0)).toBe(1_000);
    expect(error(intento, 3)).toBeInstanceOf(errores.ErrorXNoDisponible);
  });

  test("la espera creciente no pasa del tope", () => {
    const ajustes = resolverAjustes({ intentos: 20 });
    expect(decidir({ clase: "incierto" }, 15, AHORA, 0.9, ajustes)).toEqual({ accion: "reintentar", esperaMs: 60_000 });
  });

  test.each([30, 900])("en un 5xx x-rate-limit-reset (%i s) no cuenta", (s) => {
    expect(espera(respuesta(503, { "x-rate-limit-reset": enSegundos(s) }), 1, 0)).toBe(1_000);
  });

  test("en un 5xx retry-after sí se respeta", () => {
    expect(espera(respuesta(503, { "retry-after": "7" }))).toBe(7_000);
  });

  test("un 503 que pide esperar demasiado no se espera", () => {
    expect(error(respuesta(503, { "retry-after": "900" }))).toBeInstanceOf(errores.ErrorXNoDisponible);
  });

  test("un 200 ilegible no se reintenta: ya se cobró", () => {
    expect(error({ clase: "ilegible", estado: 200 })).toBeInstanceOf(errores.ErrorXRespuestaInvalida);
  });
});
