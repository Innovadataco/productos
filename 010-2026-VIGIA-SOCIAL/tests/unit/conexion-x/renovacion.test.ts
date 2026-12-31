/** P4: un envío y, si queda incierto o el proceso muere, UN reintento. Nunca un tercero. */
import { describe, expect, test } from "vitest";
import type { DesenlaceRenovacion } from "@/conexion-x/desenlace";
import { AJUSTES_CONEXION } from "@/conexion-x/tipos";
import { pasoDeRenovacion, quedaDudaEnX, trasIntento } from "@/conexion-x/renovacion";

const AHORA = new Date("2030-01-02T00:00:00.000Z");
const VIVO = new Date(AHORA.getTime() + 1);

describe("antes de enviar", () => {
  test.each<[number, Date | null, Date | null, string]>([
    [0, null, null, "enviar"],
    [1, null, null, "enviar"],
    [1, AHORA, null, "enviar"],
    [1, VIVO, null, "esperar"],
    [0, VIVO, null, "esperar"],
    [0, null, VIVO, "esperar"],
    [0, null, AHORA, "enviar"],
    [2, VIVO, null, "esperar"],
    [2, AHORA, null, "cortar"],
    [2, null, VIVO, "cortar"],
  ])("con %i envíos, turno %s y espera %s: %s", (envios, turnoVenceEn, proximoEn, paso) => {
    expect(pasoDeRenovacion({ envios, turnoVenceEn, proximoEn }, AHORA)).toBe(paso);
  });
});

const cerrar = (motivo: "caducada" | "permisos" | "renovacion_incompleta", revisarEnX = false) =>
  ({ clase: "cerrar", motivo, revisarEnX }) as const;

describe("con el resultado del envío", () => {
  test.each<[string, number, DesenlaceRenovacion, object]>([
    ["primero, no salió", 1, { clase: "no_salio" }, { accion: "soltar", envios: 0, espera: "renovacion" }],
    ["primero, sin gasto", 1, { clase: "sin_gasto" }, { accion: "soltar", envios: 0, espera: "renovacion" }],
    ["primero, incierto", 1, { clase: "incierta" }, { accion: "soltar", envios: 1, espera: "reintento" }],
    ["primero, caducada", 1, cerrar("caducada"), { accion: "cerrar", motivo: "caducada", revisarEnX: false }],
    ["primero, permisos", 1, cerrar("permisos"), { accion: "cerrar", motivo: "permisos", revisarEnX: false }],
    // El reintento que no salió no se gastó: sigue debiéndose uno, no dos.
    ["reintento, no salió", 2, { clase: "no_salio" }, { accion: "soltar", envios: 1, espera: "renovacion" }],
    ["reintento, sin gasto (X lo rechaza)", 2, { clase: "sin_gasto" }, { accion: "cortar" }],
    ["reintento, incierto", 2, { clase: "incierta" }, { accion: "cortar" }],
    ["reintento, caducada (X lo rechaza)", 2, cerrar("caducada"), { accion: "cortar" }],
    ["reintento, permisos", 2, cerrar("permisos"), { accion: "cerrar", motivo: "permisos", revisarEnX: true }],
    [
      "reintento, incompleta",
      2,
      cerrar("renovacion_incompleta"),
      { accion: "cerrar", motivo: "renovacion_incompleta", revisarEnX: true },
    ],
  ])("%s", (_nombre, envios, desenlace, esperado) => {
    expect(trasIntento(envios, desenlace)).toEqual(esperado);
  });
});

describe("al cerrar, la duda se arrastra", () => {
  test.each<[boolean, number, boolean, boolean]>([
    [false, 0, false, false],
    [true, 0, false, true],
    [false, 1, false, true],
    [false, 2, false, true],
    [false, 0, true, true],
  ])("revisar %s, %i envíos sin resolver, sobrante %s → %s", (revisarEnX, envios, permisoSobrante, duda) => {
    expect(quedaDudaEnX({ revisarEnX, envios, permisoSobrante })).toBe(duda);
  });
});

describe("los plazos", () => {
  test("el reintento espera, y el acceso vigente cubre esa espera con holgura", () => {
    const { esperaReintentoMs, esperaRenovacionMs, margenRenovacionMs } = AJUSTES_CONEXION;
    expect(esperaReintentoMs).toBe(5 * 60_000);
    expect(esperaRenovacionMs).toBeGreaterThan(0);
    expect(margenRenovacionMs).toBeGreaterThanOrEqual(esperaReintentoMs + 10 * 60_000);
  });
});
