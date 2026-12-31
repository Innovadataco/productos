import { inspect } from "node:util";
import { describe, expect, test } from "vitest";
import { ErrorMostrable } from "@/errores";
import * as errores from "@/x/errores";

const VOLVER = new Date("2030-01-02T03:04:05.000Z");

const todos = (): readonly errores.ErrorX[] => [
  new errores.ErrorXAutorizacionRechazada("denegada"),
  new errores.ErrorXPermisosIndebidos(true),
  new errores.ErrorXPermisosIndebidos(false),
  new errores.ErrorXCanjeIncompleto(true),
  new errores.ErrorXCanjeIncompleto(false),
  new errores.ErrorXRenovacionIncompleta(true),
  new errores.ErrorXRenovacionIncompleta(false),
  new errores.ErrorXResultadoIncierto("canje"),
  new errores.ErrorXResultadoIncierto("renovacion"),
  new errores.ErrorXAutorizacionCaducada(),
  new errores.ErrorXConfiguracion(),
  new errores.ErrorXTokenNoAceptado(),
  new errores.ErrorXSinPermiso(),
  new errores.ErrorXSinSaldo(),
  new errores.ErrorXSinCreditos(),
  new errores.ErrorXLimite(VOLVER),
  new errores.ErrorXPeticionRechazada(400),
  new errores.ErrorXNoDisponible(),
  new errores.ErrorXCancelado(),
  new errores.ErrorXRespuestaInvalida(),
  new errores.ErrorXPaginacionRepetida(),
];

describe("errores de X", () => {
  test("cada uno es un ErrorX mostrable, con nombre propio y mensaje", () => {
    for (const error of todos()) {
      expect(error).toBeInstanceOf(errores.ErrorX);
      expect(error).toBeInstanceOf(ErrorMostrable);
      expect(error.name).toBe(error.constructor.name);
      expect(error.message.length).toBeGreaterThan(10);
    }
  });

  test("ninguno lleva cause ni campos fuera de la lista cerrada", () => {
    const permitidos = ["name", "motivo", "retirados", "operacion", "volverEn", "estado"];
    for (const error of todos()) {
      expect(error.cause).toBeUndefined();
      expect("cause" in error).toBe(false);
      for (const campo of Object.keys(error)) expect(permitidos).toContain(campo);
      expect(inspect(error)).not.toContain("[cause]");
    }
  });

  test("conservan el dato que necesita quien llama", () => {
    expect(new errores.ErrorXAutorizacionRechazada("estado_ajeno").motivo).toBe("estado_ajeno");
    expect(new errores.ErrorXPermisosIndebidos(false).retirados).toBe(false);
    expect(new errores.ErrorXResultadoIncierto("renovacion").operacion).toBe("renovacion");
    expect(new errores.ErrorXLimite(VOLVER).volverEn).toEqual(VOLVER);
    expect(new errores.ErrorXPeticionRechazada(404).estado).toBe(404);
  });

  test("la autorización caducada pide volver a autorizar, sin culpar al ejecutivo", () => {
    const mensaje = new errores.ErrorXAutorizacionCaducada().message;
    expect(mensaje).toContain("volver a autorizar");
    expect(mensaje).not.toMatch(/retir/i);
  });
});
