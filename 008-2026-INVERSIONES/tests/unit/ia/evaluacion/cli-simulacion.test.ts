/**
 * `ia:evaluar` con los casos de SIMULACION (frente D1), como proceso y SIN red: todo termina antes de tocarla. `--casos SIM-…`
 * los elige; SIM-04 (solo DESAPARECE) se acepta pero no llama al modelo; sin `--casos`, siguen los 42 de siempre.
 */
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { leerArgumentosEvaluacion } from "@/ia/evaluacion/argumentos";
import { comprobar, correr, entornoMinimo, POR_CLI_MS } from "../../../ayudas/cli";

const SCRIPT = "ia-evaluar.ts";

describe("argumentos", () => {
  it("--casos acepta los ids SIM-01 a SIM-14 junto con los de siempre", () => {
    const a = leerArgumentosEvaluacion(["casos", "--casos", "SIM-01,SIM-14,DIARIO-01"], {});
    expect(a).toMatchObject({ comando: "casos", casos: ["SIM-01", "SIM-14", "DIARIO-01"] });
  });

  it("el tope de ids cuenta los 14 de SIMULACION: 56 caben, 57 no", () => {
    const ids = [...Array.from({ length: 17 }, (_, i) => `DIARIO-${i + 1}`), ...Array.from({ length: 15 }, (_, i) => `REGLAS-${i + 1}`),
      ...Array.from({ length: 10 }, (_, i) => `ESCENARIOS-${i + 1}`), ...Array.from({ length: 14 }, (_, i) => `SIM-${i + 1}`)];
    expect(ids).toHaveLength(56);
    expect(() => leerArgumentosEvaluacion(["casos", "--casos", ids.join(",")], {})).not.toThrow();
    expect(() => leerArgumentosEvaluacion(["casos", "--casos", `${ids.join(",")},SIM-15`], {})).toThrow();
  });

  it("«lista» no es un nombre de modelo (es la fuente del paso 1 en el informe)", () => {
    expect(() => leerArgumentosEvaluacion(["correr", "--modelo", "lista", "--salida", "/x/r"], {})).toThrow();
  });
});

describe("ia-evaluar · SIMULACION, sin red", { timeout: 10 * POR_CLI_MS }, () => {
  it("casos --casos SIM-01,SIM-10: 0 y la línea con SIMULACION 2", () => {
    comprobar(correr(SCRIPT, ["casos", "--casos", "SIM-01,SIM-10"], entornoMinimo({})), 0, "✅ 2 casos (INVENTADOS): DIARIO 0 · REGLAS 0 · ESCENARIOS 0 · SIMULACION 2", ["FICTICIA"]);
  });

  it("casos sin --casos: los 42 de siempre, sin SIMULACION", () => {
    comprobar(correr(SCRIPT, ["casos"], entornoMinimo({})), 0, "✅ 42 casos (INVENTADOS): DIARIO 17 · REGLAS 15 · ESCENARIOS 10", ["SIMULACION"]);
  });

  it("SIM-04 se acepta pero no cuenta como caso con modelo; SIM-15 es CASO_DESCONOCIDO sin repetirse", () => {
    comprobar(correr(SCRIPT, ["casos", "--casos", "SIM-04,SIM-01"], entornoMinimo({})), 0, "✅ 1 casos (INVENTADOS)", []);
    comprobar(correr(SCRIPT, ["casos", "--casos", "SIM-15"], entornoMinimo({})), 2, "CASO_DESCONOCIDO", ["SIM-15"]);
  });

  it("correr solo con SIM-04: 2 SIN_CASOS_CON_IA, antes de tocar la red (sin destino ni nada)", () => {
    const salida = path.join(mkdtempSync(path.join(tmpdir(), "d-cli-")), "r");
    comprobar(correr(SCRIPT, ["correr", "--modelo", "ficticio-a:7b", "--salida", salida, "--casos", "SIM-04"], entornoMinimo({})), 2, "SIN_CASOS_CON_IA", []);
  });
});
