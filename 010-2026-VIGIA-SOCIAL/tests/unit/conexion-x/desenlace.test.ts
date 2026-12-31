import { describe, expect, test } from "vitest";
import { trasCanje, trasRenovar } from "@/conexion-x/desenlace";
import * as e from "@/x/errores";

const VOLVER = new Date("2030-01-02T00:15:00.000Z");

describe("tras canjear", () => {
  test.each<[string, unknown, string, boolean]>([
    ["código rechazado", new e.ErrorXAutorizacionRechazada("codigo_rechazado"), "codigo_rechazado", false],
    ["no salió", new e.ErrorXNoDisponible(), "x_no_disponible", false],
    ["límite", new e.ErrorXLimite(VOLVER), "x_no_disponible", false],
    ["petición rechazada", new e.ErrorXPeticionRechazada(403), "x_no_disponible", false],
    ["configuración", new e.ErrorXConfiguracion(), "configuracion", false],
    ["permisos retirados", new e.ErrorXPermisosIndebidos(true), "permisos", false],
    ["permisos sin retirar", new e.ErrorXPermisosIndebidos(false), "permisos", true],
    ["incompleto retirado", new e.ErrorXCanjeIncompleto(true), "canje_incompleto", false],
    ["incompleto sin retirar", new e.ErrorXCanjeIncompleto(false), "canje_incompleto", true],
    ["incierto", new e.ErrorXResultadoIncierto("canje"), "canje_incierto", true],
    ["un error cualquiera", new Error("centinela"), "canje_incierto", true],
    ["algo que no es error", undefined, "canje_incierto", true],
  ])("%s", (_nombre, error, motivo, revisarEnX) => {
    const cierre = trasCanje(error);
    expect(cierre).toEqual({ motivo, revisarEnX });
    expect(Object.isFrozen(cierre)).toBe(true);
  });
});

describe("tras renovar", () => {
  test.each<[string, unknown, object]>([
    ["no salió", new e.ErrorXNoDisponible(), { clase: "no_salio" }],
    ["límite", new e.ErrorXLimite(VOLVER), { clase: "sin_gasto", volverEn: VOLVER }],
    ["petición rechazada", new e.ErrorXPeticionRechazada(400), { clase: "sin_gasto" }],
    ["configuración", new e.ErrorXConfiguracion(), { clase: "sin_gasto" }],
    ["caducada", new e.ErrorXAutorizacionCaducada(), { clase: "cerrar", motivo: "caducada", revisarEnX: false }],
    ["permisos retirados", new e.ErrorXPermisosIndebidos(true), { clase: "cerrar", motivo: "permisos", revisarEnX: false }],
    ["permisos sin retirar", new e.ErrorXPermisosIndebidos(false), { clase: "cerrar", motivo: "permisos", revisarEnX: true }],
    [
      "incompleta retirada",
      new e.ErrorXRenovacionIncompleta(true),
      { clase: "cerrar", motivo: "renovacion_incompleta", revisarEnX: false },
    ],
    [
      "incompleta sin retirar",
      new e.ErrorXRenovacionIncompleta(false),
      { clase: "cerrar", motivo: "renovacion_incompleta", revisarEnX: true },
    ],
    ["incierto", new e.ErrorXResultadoIncierto("renovacion"), { clase: "incierta" }],
    ["un error cualquiera", new Error("centinela"), { clase: "incierta" }],
    ["algo que no es error", null, { clase: "incierta" }],
  ])("%s", (_nombre, error, esperado) => {
    const d = trasRenovar(error);
    expect(d).toEqual(esperado);
    expect(Object.isFrozen(d)).toBe(true);
    expect(JSON.stringify(d)).not.toContain("centinela");
  });
});
