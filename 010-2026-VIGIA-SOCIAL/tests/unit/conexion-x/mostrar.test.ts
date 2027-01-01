import { describe, expect, test } from "vitest";
import { conexionPara } from "@/conexion-x/mostrar";
import type { FilaVisible } from "@/conexion-x/tipos";

const AHORA = new Date("2030-01-02T00:00:00.000Z");
const DESPUES = new Date(AHORA.getTime() + 60_000);
const CUENTA = { id: "123456", usuario: "cuenta_inventada", nombre: "Cuenta Inventada" };
const MOSTRADA = { usuario: CUENTA.usuario, nombre: CUENTA.nombre };

const fila = (cambios: Partial<FilaVisible> = {}): FilaVisible => ({
  id: "f1",
  estado: "canjeando",
  motivo: null,
  iniciadaPor: "u1",
  creadaEn: AHORA,
  venceEn: DESPUES,
  confirmadaEn: null,
  cuenta: null,
  revisarEnX: false,
  ...cambios,
});
const ver = (cambios: Partial<FilaVisible>, usuario = "u1", ahora = AHORA) => conexionPara(fila(cambios), usuario, ahora);

describe("lo que ve la pantalla", () => {
  test("sin filas no hay conexión", () => {
    expect(conexionPara(null, "u1", AHORA)).toEqual({ situacion: "sin_conectar" });
  });

  // Solo se ofrece rechazar cuando de verdad funcionaría: en «canjeando» la web no tiene ese paso.
  test.each([
    ["canjeando", "u1", false],
    ["canjeando", "u2", false],
    ["identificando", "u1", true],
    ["identificando", "u2", false],
  ] as const)("%s, visto por %s: comprobando y puede rechazar %s", (estado, usuario, puedeRechazar) => {
    expect(ver({ estado }, usuario)).toEqual({ situacion: "comprobando", id: "f1", puedeRechazar, revisarEnX: false });
  });

  test.each([
    ["u1", true],
    ["u2", false],
  ])("por confirmar, visto por %s: puede confirmar %s", (usuario, puede) => {
    expect(ver({ estado: "por_confirmar", cuenta: CUENTA }, usuario)).toEqual({
      situacion: "por_confirmar",
      id: "f1",
      cuenta: MOSTRADA,
      venceEn: DESPUES.toISOString(),
      puedeConfirmar: puede,
      revisarEnX: false,
    });
  });

  test("vigente: conectada desde la confirmación, sin el id de la cuenta", () => {
    const vista = ver({ estado: "vigente", venceEn: null, confirmadaEn: DESPUES, cuenta: CUENTA });
    const esperada = { situacion: "conectada", id: "f1", cuenta: MOSTRADA, desde: DESPUES.toISOString() };
    expect(vista).toEqual(esperada);
    expect(JSON.stringify(vista)).not.toContain(CUENTA.id);
  });

  test("por retirar y cerrada dicen su motivo", () => {
    expect(ver({ estado: "por_retirar", motivo: "pedido" })).toEqual({
      situacion: "retirando",
      motivo: "pedido",
      revisarEnX: false,
    });
    expect(ver({ estado: "cerrada", motivo: "caducada", revisarEnX: true })).toEqual({
      situacion: "desconectada",
      motivo: "caducada",
      revisarEnX: true,
    });
  });

  // Sin barrer todavía: se muestra como quedará cuando el agente pase.
  test("canjeando vencida: desconectada y a revisar", () => {
    expect(ver({}, "u1", DESPUES)).toEqual({ situacion: "desconectada", motivo: "canje_incierto", revisarEnX: true });
  });

  test.each(["identificando", "por_confirmar"] as const)("%s vencida: retirando", (estado) => {
    const esperada = { situacion: "retirando", motivo: "sin_respuesta", revisarEnX: false };
    expect(ver({ estado, cuenta: CUENTA }, "u1", DESPUES)).toEqual(esperada);
  });

  test.each([
    { estado: "identificando" },
    { estado: "por_confirmar", cuenta: CUENTA },
    { estado: "por_retirar", motivo: "pedido" },
  ] as const)("$estado arrastra «revisar en X»", (cambios) => {
    expect(ver({ ...cambios, revisarEnX: true })).toMatchObject({ revisarEnX: true });
  });

  test("conectada no lleva «revisar en X»: quitar la app tumbaría la conexión nueva", () => {
    const vista = ver({ estado: "vigente", venceEn: null, confirmadaEn: AHORA, cuenta: CUENTA, revisarEnX: true });
    expect(vista).not.toHaveProperty("revisarEnX");
  });

  test.each<[string, Partial<FilaVisible>]>([
    ["por_confirmar sin cuenta", { estado: "por_confirmar" }],
    ["vigente sin confirmación", { estado: "vigente", cuenta: CUENTA }],
    ["cerrada sin motivo", { estado: "cerrada" }],
  ])("una fila incoherente (%s) no se muestra como buena", (_nombre, cambios) => {
    expect(() => ver(cambios)).toThrow("incompleta");
  });
});
