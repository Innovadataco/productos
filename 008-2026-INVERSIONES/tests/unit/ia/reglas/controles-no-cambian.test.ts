/**
 * Controles del arreglo de REGLAS (el código escribe el sujeto): DIARIO y ESCENARIOS no cambian. Igualdad de sus hashes de prompt
 * y del hash de lo que el validador hace con ellos: para los 27 casos inventados, la salida cruda real de un modelo y la plantilla sin
 * IA, el resultado completo (publica o rechaza, motivos, hallazgos, texto, citas y cifras) menos la versión del validador, que sí cambia.
 * Si una de estas pruebas se rompe, el arreglo de REGLAS tocó a otro tipo.
 */
import { describe, expect, it } from "vitest";
import { sha256Hex } from "@/ia/hash";
import { PROMPTS } from "@/ia/prompts/prompts";
import { salidaDePlantilla } from "@/ia/validador/plantilla";
import { validarSalida } from "@/ia/validador/validar";
import { idsDe, paqueteDelCaso, salidaV4 } from "./apoyo/salidas-v4.ficticio";

const HASH_PROMPT_DIARIO_V7 = "28c6f0843b00620be2771fb2f99d76a1f0b19f81cd113c951049b095a9768a2c";
const HASH_PROMPT_ESCENARIOS_V3 = "f3ea6626c67314fa2c9140f5033814b5dfcc171a83e9347121f8a64cda1cdd97";
const HASH_VALIDADOR_DIARIO = "c432ec0e796ddd8239c45679724d4b5c54e4af840877de70ead477bff3d98f37";
const HASH_VALIDADOR_ESCENARIOS = "256af4b394c48c18dab5cf51c6cee8f8266ed50dd0b6409c737ba864a65d2020";

/** Lo que el validador hace con cada caso, sin la versión (cambia con cada versión del validador, no la conducta). */
function conductaDe(tipo: "DIARIO" | "ESCENARIOS"): string {
  const filas = idsDe(tipo).flatMap((id) => {
    const paquete = paqueteDelCaso(id);
    return [["MODELO", salidaV4(id).salidaCruda], ["PLANTILLA", salidaDePlantilla(paquete)]].map(([fuente, cruda]) => {
      const r = validarSalida(cruda, paquete);
      if (!r.ok) return { id, fuente, ok: false, motivos: r.motivos, hallazgos: r.hallazgos };
      const { validadorVersion: _version, ...resumen } = r.resumen;
      return { id, fuente, ok: true, resumen };
    });
  });
  return sha256Hex(JSON.stringify(filas));
}

describe("DIARIO y ESCENARIOS no cambian con el arreglo de REGLAS", () => {
  it("los casos son los 17 de DIARIO y los 10 de ESCENARIOS", () => {
    expect(idsDe("DIARIO")).toHaveLength(17);
    expect(idsDe("ESCENARIOS")).toHaveLength(10);
  });

  it("el prompt de DIARIO es el v7 y el de ESCENARIOS, el v3, con sus hashes de siempre", () => {
    expect(PROMPTS.DIARIO).toMatchObject({ version: "resumen-diario-v7", hash: HASH_PROMPT_DIARIO_V7 });
    expect(PROMPTS.ESCENARIOS).toMatchObject({ version: "resumen-escenarios-v3", hash: HASH_PROMPT_ESCENARIOS_V3 });
  });

  it("el validador hace lo mismo con DIARIO (modelo y plantilla)", () => {
    expect(conductaDe("DIARIO")).toBe(HASH_VALIDADOR_DIARIO);
  });

  it("el validador hace lo mismo con ESCENARIOS (modelo y plantilla)", () => {
    expect(conductaDe("ESCENARIOS")).toBe(HASH_VALIDADOR_ESCENARIOS);
  });
});
