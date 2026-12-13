/**
 * RECOMENDACION va por la puerta LOCAL (D-033): la tarea es de la configuración, corre con el mismo generador local que DIARIO y
 * SIMULACION (el modelo de la lista de PI y su digest) y NUNCA arma la nube: ni cliente, ni `fetch`, ni llave, en ningún modo.
 * Sin red: el `fetch` de Ollama y el SDK de la nube son dobles con espías. Datos inventados.
 */
import { describe, expect, it, vi } from "vitest";
import { configLocalDe, corridaDe, generadoresDeConfig } from "@/ia/config/cableado";
import type { ConfigIaVigente } from "@/ia/config/leer";
import { TAREAS_IA, TAREAS_OBLIGATORIAS } from "@/ia/config/parametros";
import { VARIABLE_LLAVE_NUBE } from "@/ia/nube/config";
import { crearClienteDoble } from "../nube/apoyo/cliente-doble";
import { mensajeFicticio } from "../nube/apoyo/datos.ficticio";
import { crearOllamaFalso, json, vigilarFalsos } from "../local/apoyo/ollama-falso";
import { VIGENTE_FICTICIA } from "../config/apoyo/config.ficticio";

vi.mock("@/ia/local/modelos", async (original) => {
  const real = await original<typeof import("@/ia/local/modelos")>();
  const { readFileSync } = await import("node:fs");
  const lista = real.leerModelosPermitidos(readFileSync(new URL("../../../fixtures/ia/modelos-ia-local-permitidos.ficticio.json", import.meta.url), "utf8"));
  const modelos = lista.estado === "LISTA" ? lista.modelos : [];
  return { ...real, modeloAprobado: (n: unknown) => modelos.find((m) => m.nombre === n) ?? null };
});

vigilarFalsos();

const LLAVE = { [VARIABLE_LLAVE_NUBE]: "llave-ficticia-nube-4613-37911-alfa" };
const recomendacion = (activo: boolean, modeloLocal: string | null) => Object.freeze({ activo, modeloLocal });
const con = (cambios: Partial<ConfigIaVigente>, tarea = recomendacion(true, "qwen2.5:14b")): ConfigIaVigente =>
  ({ ...VIGENTE_FICTICIA, ...cambios, tareas: { ...VIGENTE_FICTICIA.tareas, RECOMENDACION: tarea } }) as ConfigIaVigente;

describe("RECOMENDACION es una tarea de la configuración, a demanda y fuera de las diarias", () => {
  it("TAREAS_IA la trae al final y las obligatorias no cambian", () => {
    expect([...TAREAS_IA]).toEqual(["DIARIO", "REGLAS", "ESCENARIOS", "SIMULACION", "RECOMENDACION"]);
    expect([...TAREAS_OBLIGATORIAS]).toEqual(["DIARIO", "REGLAS", "ESCENARIOS"]);
  });
});

describe("corridaDe · RECOMENDACION corre solo por la puerta local", () => {
  it("con la local o la local y luego la nube: LISTA, siempre con el modo «local» y el modelo de la tarea", () => {
    expect(corridaDe(con({ modo: "local" }), "RECOMENDACION")).toEqual({ estado: "LISTA", tarea: "RECOMENDACION", modo: "local", limiteMs: 45_000, modeloLocal: "qwen2.5:14b" });
    expect(corridaDe(con({ modo: "local-luego-nube" }), "RECOMENDACION")).toEqual({ estado: "LISTA", tarea: "RECOMENDACION", modo: "local", limiteMs: 45_000, modeloLocal: "qwen2.5:14b" });
  });

  it("con solo la nube: apagada (no hay otra puerta), aunque haya llave", () => {
    expect(corridaDe(con({ modo: "nube" }), "RECOMENDACION")).toEqual({ estado: "APAGADO", motivo: "TAREA_INACTIVA" });
  });

  it("inactiva, sin configuración o con el modo apagado: APAGADO con su motivo", () => {
    expect(corridaDe(con({ modo: "local" }, recomendacion(false, null)), "RECOMENDACION")).toEqual({ estado: "APAGADO", motivo: "TAREA_INACTIVA" });
    expect(corridaDe(null, "RECOMENDACION")).toEqual({ estado: "APAGADO", motivo: "SIN_CONFIGURACION" });
    expect(corridaDe(con({ modo: "apagado" }), "RECOMENDACION")).toEqual({ estado: "APAGADO", motivo: "MODO_APAGADO" });
  });

  it("una configuración anterior, sin la tarea, la deja apagada", () => {
    const vieja = { ...VIGENTE_FICTICIA, modo: "local" as const, tareas: { DIARIO: VIGENTE_FICTICIA.tareas.DIARIO, REGLAS: VIGENTE_FICTICIA.tareas.REGLAS, ESCENARIOS: VIGENTE_FICTICIA.tareas.ESCENARIOS, SIMULACION: VIGENTE_FICTICIA.tareas.SIMULACION } };
    expect(corridaDe(vieja as unknown as ConfigIaVigente, "RECOMENDACION")).toEqual({ estado: "APAGADO", motivo: "TAREA_INACTIVA" });
  });

  it("no cambia lo de hoy: DIARIO sigue con su modo y SIMULACION sigue sin correr con solo la nube", () => {
    expect(corridaDe(VIGENTE_FICTICIA, "DIARIO")).toMatchObject({ estado: "LISTA", modo: "local-luego-nube" });
    const sim = { ...VIGENTE_FICTICIA, modo: "nube" as const, tareas: { ...VIGENTE_FICTICIA.tareas, SIMULACION: Object.freeze({ activo: true, modeloLocal: "qwen2.5:14b" }) } };
    expect(corridaDe(sim, "SIMULACION")).toEqual({ estado: "APAGADO", motivo: "TAREA_INACTIVA" });
  });
});

describe("configLocalDe y generadoresDeConfig · el mismo generador local, sin nube", () => {
  it("la config local de la tarea: el destino guardado, su modelo y la temperatura", () => {
    expect(configLocalDe(con({ temperaturaCentesimas: 20 }, recomendacion(true, "gemma2:27b")), "RECOMENDACION")).toMatchObject({ modelo: "gemma2:27b", temperaturaCentesimas: 20 });
    expect(configLocalDe(con({}, recomendacion(true, null)), "RECOMENDACION")).toBeNull();
  });

  it.each(["local", "local-luego-nube", "nube"] as const)("en el modo %s: solo el generador local (o ninguno); el cliente y el fetch de la nube nunca se tocan", async (modo) => {
    const ollama = crearOllamaFalso(() => json({}));
    const doble = crearClienteDoble(() => Promise.resolve(mensajeFicticio({ model: "claude-sonnet-5-5" })));
    const fetchNube = vi.fn<typeof fetch>(() => Promise.reject(new Error("la nube no se llama")));
    const generadores = generadoresDeConfig(con({ modo }), "RECOMENDACION", LLAVE, { fetchLocal: ollama.fetch, crearCliente: doble.crearCliente, fetchNube });
    expect(generadores.every((g) => g.puerta === "local")).toBe(true);
    expect(generadores.map((g) => g.puerta)).toEqual(["local"]);
    expect(doble.llamadas()).toHaveLength(0);
    expect(fetchNube).not.toHaveBeenCalled();
  });

  it("sin modelo o con un modelo fuera de la lista: ningún generador (no hay puerta que llamar), y tampoco nube", () => {
    const ollama = crearOllamaFalso(() => json({}));
    expect(generadoresDeConfig(con({ modo: "local" }, recomendacion(true, null)), "RECOMENDACION", LLAVE, { fetchLocal: ollama.fetch })).toEqual([]);
    expect(generadoresDeConfig(con({ modo: "local" }, recomendacion(true, "qwen2.5:32b")), "RECOMENDACION", LLAVE, { fetchLocal: ollama.fetch })).toEqual([]);
  });

  it("control: DIARIO sigue armando la nube con llave (el cambio es solo de RECOMENDACION)", () => {
    const ollama = crearOllamaFalso(() => json({}));
    expect(generadoresDeConfig(VIGENTE_FICTICIA, "DIARIO", LLAVE, { fetchLocal: ollama.fetch }).map((g) => g.puerta)).toEqual(["local", "nube"]);
  });
});
