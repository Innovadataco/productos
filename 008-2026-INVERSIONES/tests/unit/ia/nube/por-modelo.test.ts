/**
 * E8: la puerta nube con el modelo y el esfuerzo de la configuración de la IA (no de las constantes), de forma ADITIVA:
 * sin ajustes, todo sigue como antes (opus y esfuerzo bajo). Sin tarifas ni tope (D-032).
 * Con el cliente del SDK inyectado (un doble): sin red ni llave real. Valores inventados.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CODIGOS_APAGADO_NUBE, LlaveNube, VARIABLE_LLAVE_NUBE, configNubeDesde, type ConfigNube } from "@/ia/nube/config";
import { crearGeneradorNube } from "@/ia/nube/generador-nube";
import { AJUSTES_NUBE_POR_OMISION, ESFUERZOS_NUBE, MAX_TOKENS_NUBE, MODELOS_NUBE, armarCuerpoNube, type AjustesNube } from "@/ia/nube/peticion";
import { DETALLES_NUBE, leerRespuesta } from "@/ia/nube/respuesta";
import { crearClienteDoble } from "./apoyo/cliente-doble";
import { LLAVE_FICTICIA, mensajeFicticio, pedidoFicticio } from "./apoyo/datos.ficticio";
import { fetchProhibido } from "./apoyo/fetch-falso";

const LLAVE = LlaveNube.desdeTexto(LLAVE_FICTICIA) as LlaveNube;
const SONNET: AjustesNube = { modelo: "claude-sonnet-5-5", esfuerzo: "medium" };
const HAIKU: AjustesNube = { modelo: "claude-haiku-5-5", esfuerzo: "low" };
const viva = (): AbortSignal => new AbortController().signal;

beforeEach(() => {
  vi.stubGlobal("fetch", fetchProhibido());
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("listas cerradas de la nube", () => {
  it("los tres modelos (opus por omisión) y los dos esfuerzos, congelados", () => {
    expect([...MODELOS_NUBE]).toEqual(["claude-opus-5-5", "claude-sonnet-5-5", "claude-haiku-5-5"]);
    expect([...ESFUERZOS_NUBE]).toEqual(["low", "medium"]);
    expect(AJUSTES_NUBE_POR_OMISION).toEqual({ modelo: "claude-opus-5-5", esfuerzo: "low" });
    for (const l of [MODELOS_NUBE, ESFUERZOS_NUBE, AJUSTES_NUBE_POR_OMISION]) expect(Object.isFrozen(l)).toBe(true);
  });
});

describe("armarCuerpoNube con ajustes", () => {
  it("sonnet con esfuerzo medio: el modelo y el esfuerzo elegidos, sin `speed` (el modo rápido es solo de opus)", () => {
    const r = armarCuerpoNube(pedidoFicticio().pedido, SONNET);
    if (!r.ok) throw new Error(r.detalle);
    expect(r.cuerpo.model).toBe("claude-sonnet-5-5");
    expect(r.cuerpo.output_config?.effort).toBe("medium");
    expect(r.cuerpo).not.toHaveProperty("speed");
    expect(r.cuerpo.service_tier).toBe("standard_only");
    expect(r.cuerpo.thinking).toEqual({ type: "adaptive" });
    expect(r.cuerpo.max_tokens).toBe(MAX_TOKENS_NUBE);
  });

  it("opus con esfuerzo medio conserva la velocidad estándar explícita", () => {
    const r = armarCuerpoNube(pedidoFicticio().pedido, { modelo: "claude-opus-5-5", esfuerzo: "medium" });
    if (!r.ok) throw new Error(r.detalle);
    expect(r.cuerpo).toMatchObject({ model: "claude-opus-5-5", speed: "standard", output_config: { effort: "medium" } });
  });

  it("sin ajustes, el mismo cuerpo que con los de omisión (regresión)", () => {
    const { pedido } = pedidoFicticio();
    expect(armarCuerpoNube(pedido)).toEqual(armarCuerpoNube(pedido, AJUSTES_NUBE_POR_OMISION));
  });

  it.each([
    ["un modelo que no es de la lista", { modelo: "claude-opus-5", esfuerzo: "low" }],
    ["un esfuerzo que no es de la lista", { modelo: "claude-opus-5-5", esfuerzo: "high" }],
    ["un campo de más", { modelo: "claude-opus-5-5", esfuerzo: "low", fallbacks: "default" }],
    ["nulo", null],
  ])("%s: no sale (AJUSTES_INVALIDOS), sin lanzar", (_n, ajustes) => {
    expect(armarCuerpoNube(pedidoFicticio().pedido, ajustes as unknown as AjustesNube)).toEqual({ ok: false, detalle: "AJUSTES_INVALIDOS" });
  });
});

describe("leerRespuesta con el modelo configurado", () => {
  it("el modelo es el pedido y el digest el que devolvió la API", () => {
    const r = leerRespuesta(mensajeFicticio({ model: "claude-haiku-5-5" }), 41, "claude-haiku-5-5");
    expect(r).toMatchObject({ ok: true, modelo: "claude-haiku-5-5", modeloDigest: "claude-haiku-5-5" });
  });

  it("AJUSTES_INVALIDOS está en la lista cerrada de detalles y de apagado", () => {
    expect(CODIGOS_APAGADO_NUBE).toContain("AJUSTES_INVALIDOS");
    expect(DETALLES_NUBE).toContain("AJUSTES_INVALIDOS");
  });
});

describe("configNubeDesde · la llave del entorno; el modelo y el esfuerzo de la configuración de la IA", () => {
  const entorno = { [VARIABLE_LLAVE_NUBE]: LLAVE_FICTICIA };

  it("lista con los ajustes de la configuración y sin la llave a la vista", () => {
    const c = configNubeDesde(entorno, SONNET);
    expect(c).toMatchObject({ lista: true, modelo: "claude-sonnet-5-5", esfuerzo: "medium" });
    expect(JSON.stringify(c)).not.toContain(LLAVE_FICTICIA);
  });

  it.each([
    ["sin llave", {}, SONNET, "SIN_LLAVE"],
    ["una llave con espacios", { [VARIABLE_LLAVE_NUBE]: "con espacio" }, SONNET, "LLAVE_INVALIDA"],
    ["un modelo que no es de la lista", entorno, { modelo: "claude-opus-5", esfuerzo: "low" }, "AJUSTES_INVALIDOS"],
  ])("%s → apagada · %s", (_n, env, ajustes, detalle) => {
    expect(configNubeDesde(env as Record<string, string>, ajustes as never)).toEqual({ lista: false, detalle });
  });
});

describe("crearGeneradorNube con el modelo de la configuración", () => {
  const configCon = (ajustes: AjustesNube): ConfigNube => ({ lista: true, llave: LLAVE, ...ajustes });

  it.each([[SONNET, "claude-sonnet-5-5", "medium"], [HAIKU, "claude-haiku-5-5", "low"]] as const)("llama con el modelo y el esfuerzo de la configuración (%j)", async (ajustes, modelo, esfuerzo) => {
    const doble = crearClienteDoble(() => Promise.resolve(mensajeFicticio({ model: modelo })));
    const generador = crearGeneradorNube(configCon(ajustes), { crearCliente: doble.crearCliente });
    const r = await generador.generar(pedidoFicticio().pedido, viva());
    expect(r).toMatchObject({ ok: true, puerta: "nube", modelo });
    expect(doble.llamadas()[0]?.cuerpo).toMatchObject({ model: modelo, output_config: { effort: esfuerzo } });
  });

  it.each([
    ["un modelo que no es de la lista", { modelo: "claude-opus-5", esfuerzo: "low" }],
    ["un esfuerzo que no es de la lista", { modelo: "claude-haiku-5-5", esfuerzo: "max" }],
  ])("%s: PUERTA_APAGADA · AJUSTES_INVALIDOS, sin cliente", async (_n, ajustes) => {
    const doble = crearClienteDoble(() => Promise.resolve(mensajeFicticio()));
    const g = crearGeneradorNube({ lista: true, llave: LLAVE, ...ajustes } as unknown as ConfigNube, { crearCliente: doble.crearCliente });
    expect(await g.generar(pedidoFicticio().pedido, viva())).toEqual({ ok: false, puerta: "nube", motivo: "PUERTA_APAGADA", detalle: "AJUSTES_INVALIDOS" });
    expect(doble.construcciones()).toHaveLength(0);
  });
});
