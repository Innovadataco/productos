import { describe, expect, test } from "vitest";
import { clasificar } from "@/gasto/clasificar";
import { siguientePausa } from "@/gasto/pausa";
import * as errores from "@/x/errores";

const AHORA = new Date("2030-01-02T00:00:00.000Z");
const enMin = (min: number) => new Date(AHORA.getTime() + min * 60_000);
const DATOS = { ahora: AHORA, esperaCuentaMin: 45, conCursor: false };
const de = (error: unknown, conCursor = false) => clasificar(error, { ...DATOS, conCursor });

const falla = (motivo: string) => ({ tipo: "falla", motivo });
const espera = (motivo: string, min = 45) => ({ tipo: "espera", motivo, hasta: enMin(min) });
const NEUTRO = { tipo: "neutro" };

const CASOS: Record<string, [Error, unknown]> = {
  ErrorXNoDisponible: [new errores.ErrorXNoDisponible(), falla("caida")],
  ErrorXRespuestaInvalida: [new errores.ErrorXRespuestaInvalida(), falla("respuesta_invalida")],
  ErrorXPeticionRechazada: [new errores.ErrorXPeticionRechazada(400), falla("rechazo")],
  ErrorXLimite: [new errores.ErrorXLimite(enMin(12)), espera("limite", 12)],
  ErrorXSinCreditos: [new errores.ErrorXSinCreditos(), espera("sin_creditos")],
  ErrorXSinPermiso: [new errores.ErrorXSinPermiso(), espera("sin_permiso")],
  ErrorXTokenNoAceptado: [new errores.ErrorXTokenNoAceptado(), espera("sin_permiso")],
  ErrorXAutorizacionCaducada: [new errores.ErrorXAutorizacionCaducada(), espera("sin_permiso")],
  ErrorXAutorizacionRechazada: [new errores.ErrorXAutorizacionRechazada("denegada"), espera("sin_permiso")],
  ErrorXPermisosIndebidos: [new errores.ErrorXPermisosIndebidos(true), espera("sin_permiso")],
  ErrorXCanjeIncompleto: [new errores.ErrorXCanjeIncompleto(true), espera("sin_permiso")],
  ErrorXRenovacionIncompleta: [new errores.ErrorXRenovacionIncompleta(false), espera("sin_permiso")],
  ErrorXResultadoIncierto: [new errores.ErrorXResultadoIncierto("renovacion"), espera("sin_permiso")],
  ErrorXSinSaldo: [new errores.ErrorXSinSaldo(), NEUTRO],
  ErrorXCancelado: [new errores.ErrorXCancelado(), NEUTRO],
  ErrorXConfiguracion: [new errores.ErrorXConfiguracion(), NEUTRO],
  ErrorXPaginacionRepetida: [new errores.ErrorXPaginacionRepetida(), NEUTRO],
  ErrorX: [new errores.ErrorX("genérico"), NEUTRO],
};

describe("clasificar", () => {
  test("hay un caso por cada clase de src/x/errores.ts", () => {
    expect(Object.keys(CASOS).sort()).toEqual(Object.keys(errores).sort());
  });

  test.each(Object.entries(CASOS))("%s", (_nombre, [error, evento]) => {
    expect(de(error)).toEqual(evento);
  });

  test.each([[new Error("la base no responde")], ["texto"], [null], [undefined]])("lo desconocido es «interno»: %s", (e) => {
    expect(de(e)).toEqual(falla("interno"));
  });

  test("un rechazo con cursor no cuenta: lo trata el recorrido", () => {
    expect(de(new errores.ErrorXPeticionRechazada(400), true)).toEqual(NEUTRO);
    expect(de(new errores.ErrorXNoDisponible(), true)).toEqual(falla("caida"));
  });

  test("un «volver en» absurdo queda en la espera máxima", () => {
    const evento = de(new errores.ErrorXLimite(enMin(10_000_000)));
    const pausa = siguientePausa({ fallas: 0, hasta: null, motivo: null }, evento, AHORA, {
      fallas: 3,
      inicialMin: 30,
      maximaMin: 360,
    });
    expect(pausa.hasta).toEqual(enMin(360));
  });

  test.each([0, -1, 1.5])("una espera de cuenta de %s minutos lanza", (esperaCuentaMin) => {
    expect(() => clasificar(null, { ...DATOS, esperaCuentaMin })).toThrow(RangeError);
  });
});
