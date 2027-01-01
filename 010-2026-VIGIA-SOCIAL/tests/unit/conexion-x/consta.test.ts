import { describe, expect, test } from "vitest";
import { constaDeDetalle, constaDeFila, type FilaQueConsta } from "@/conexion-x/consta";

const HORA = "2030-01-02T00:00:00+00:00";
const fila = (cambios: Partial<FilaQueConsta>): FilaQueConsta => ({
  estado: "cerrada", revisarEnX: false, comprobacionEstado: 401, ...cambios,
});
const detalle = (cambios: Record<string, unknown> = {}) => ({
  autorizacion: "x", motivo: "baja", revisar_en_x: false, comprobacion_estado: 401, comprobacion_en: HORA, ...cambios,
});

describe("lo que consta de una fila", () => {
  test.each<[string, Partial<FilaQueConsta>, string]>([
    ["cerrada sin revisar y con 401", {}, "comprobado"],
    ["un 200 por retirar", { estado: "por_retirar", comprobacionEstado: 200 }, "vivo"],
    ["un 299 cerrada a revisar", { revisarEnX: true, comprobacionEstado: 299 }, "vivo"],
    ["un 200 aunque no pida revisar", { comprobacionEstado: 200 }, "vivo"],
    ["un 401 cerrado a revisar", { revisarEnX: true }, "no_se_sabe"],
    ["un 401 todavía por retirar", { estado: "por_retirar" }, "no_se_sabe"],
    ["cerrada sin revisar y sin comprobación", { comprobacionEstado: null }, "no_se_sabe"],
    ["un 503 a revisar", { revisarEnX: true, comprobacionEstado: 503 }, "no_se_sabe"],
  ])("%s", (_caso, cambios, consta) => {
    expect(constaDeFila(fila(cambios))).toBe(consta);
  });
});

describe("lo que consta en un detalle de auditoría", () => {
  test.each<[string, unknown, string]>([
    ["cierre comprobado", detalle(), "comprobado"],
    ["2xx a revisar", detalle({ revisar_en_x: true, comprobacion_estado: 200 }), "vivo"],
    ["401 a revisar", detalle({ revisar_en_x: true }), "no_se_sabe"],
    ["sin respuesta, con hora", detalle({ comprobacion_estado: null }), "no_se_sabe"],
    ["anterior a la 0053", { autorizacion: "x", motivo: "baja", revisar_en_x: true }, "no_se_sabe"],
    ["anterior y sin revisar", { autorizacion: "x", revisar_en_x: false }, "no_se_sabe"],
    ["un 200 sin hora", detalle({ comprobacion_estado: 200, comprobacion_en: undefined }), "no_se_sabe"],
    ["una hora que no se lee", detalle({ comprobacion_estado: 200, comprobacion_en: "ayer" }), "no_se_sabe"],
    ["el estado como texto", detalle({ comprobacion_estado: "200" }), "no_se_sabe"],
    ["un estado con decimales", detalle({ comprobacion_estado: 200.5 }), "no_se_sabe"],
    ["sin decir si hay que revisar", detalle({ revisar_en_x: undefined }), "no_se_sabe"],
    ["revisar como texto", detalle({ revisar_en_x: "false" }), "no_se_sabe"],
    ["nulo", null, "no_se_sabe"],
    ["una lista", [detalle()], "no_se_sabe"],
    ["un texto", "comprobado", "no_se_sabe"],
    ["nada", undefined, "no_se_sabe"],
  ])("%s", (_caso, valor, consta) => {
    expect(constaDeDetalle(valor)).toBe(consta);
  });
});
