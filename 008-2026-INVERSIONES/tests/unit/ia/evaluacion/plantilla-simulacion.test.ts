/**
 * La plantilla de la evaluación con casos de SIMULACION (frente D1): cada registro guarda además la lista del paso 1, que es
 * la fuente «lista» de los pares. Los casos de los tres tipos de hoy no la llevan (su archivo no cambia).
 */
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { escribirPlantilla, leerPlantilla } from "@/ia/evaluacion/archivos";
import { casosInventados, casosSimulacion } from "@/ia/evaluacion/casos";
import { abrirCarpeta } from "@/ia/evaluacion/salida";

const carpeta = () => abrirCarpeta(path.join(mkdtempSync(path.join(tmpdir(), "d-plantilla-")), "r"), { raicesProhibidas: [] });

describe("plantilla.jsonl", () => {
  it("un caso de SIMULACION guarda su lista; uno de DIARIO no lleva el campo", () => {
    const c = carpeta();
    const sim = casosSimulacion().slice(0, 2);
    escribirPlantilla(c, sim, "INVENTADOS");
    const leida = leerPlantilla(c);
    expect(leida.registros.map((r) => r.caso)).toEqual(["SIM-01", "SIM-02"]);
    for (const [i, r] of leida.registros.entries()) expect(r.lista).toBe(sim[i]!.lista);
    const d = carpeta();
    escribirPlantilla(d, casosInventados().slice(0, 1), "INVENTADOS");
    expect(Object.keys(leerPlantilla(d).registros[0]!)).not.toContain("lista");
  });
});
