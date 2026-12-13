// Frente R (R2, D-032): la nube sale con solo la llave y el modelo. Sin dependencia de gasto, sin tope y sin reserva: un fallo
// con posible cobro no endurece nada para la llamada siguiente. Siguen el turno, el aborto, los errores y maxRetries: 0.
import { APIConnectionError } from "@anthropic-ai/sdk";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LlaveNube, configNubeDesde, type ConfigNube } from "@/ia/nube/config";
import { crearGeneradorNube, type DependenciasNube } from "@/ia/nube/generador-nube";
import { crearClienteDoble, type ConductaCliente } from "./apoyo/cliente-doble";
import { LLAVE_FICTICIA, SALIDA_FICTICIA, mensajeFicticio, pedidoFicticio } from "./apoyo/datos.ficticio";
import { fetchProhibido } from "./apoyo/fetch-falso";

const LLAVE = LlaveNube.desdeTexto(LLAVE_FICTICIA) as LlaveNube;
// Las formas nuevas (sin tope ni gasto) se pasan con un molde: así la prueba compila antes y después del retiro.
const configSoloLlave = { lista: true, llave: LLAVE } as unknown as ConfigNube;
const montar = (conducta: ConductaCliente) => {
  const doble = crearClienteDoble(conducta);
  const dependencias = { crearCliente: doble.crearCliente } as unknown as DependenciasNube;
  return { doble, generador: crearGeneradorNube(configSoloLlave, dependencias) };
};
const viva = (): AbortSignal => new AbortController().signal;

beforeEach(() => {
  vi.stubGlobal("fetch", fetchProhibido());
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("la nube sin control de gasto", () => {
  it("con la llave sola, la llamada sale y trae la salida y los tokens de la fila", async () => {
    const m = montar(() => Promise.resolve(mensajeFicticio()));
    const r = await m.generador.generar(pedidoFicticio().pedido, viva());
    expect(r).toMatchObject({ ok: true, puerta: "nube", salidaCruda: SALIDA_FICTICIA, tokensEntrada: 5561, tokensSalida: 379 });
    expect(m.doble.llamadas()).toHaveLength(1);
    expect(m.doble.llamadas()[0]?.opciones).toMatchObject({ maxRetries: 0 });
  });

  it("un corte con posible cobro NO deja reserva: la llamada siguiente sale igual", async () => {
    const m = montar((_l, i) => (i === 0 ? Promise.reject(new APIConnectionError({ message: "corte ficticio" })) : Promise.resolve(mensajeFicticio())));
    const primera = await m.generador.generar(pedidoFicticio().pedido, viva());
    expect(primera).toMatchObject({ ok: false, puerta: "nube" });
    const segunda = await m.generador.generar(pedidoFicticio().pedido, viva());
    expect(segunda).toMatchObject({ ok: true });
    expect(m.doble.llamadas()).toHaveLength(2);
  });

  it("configNubeDesde da la nube lista con la llave, el modelo y el esfuerzo, sin tope", () => {
    const entorno = { INV_IA_NUBE_LLAVE: LLAVE_FICTICIA };
    for (const topeMicroUsd of [null, undefined]) {
      const c = configNubeDesde(entorno, { topeMicroUsd, modelo: "claude-opus-5-5", esfuerzo: "low" } as never);
      expect(c).toMatchObject({ lista: true, modelo: "claude-opus-5-5", esfuerzo: "low" });
    }
    expect(configNubeDesde({}, { modelo: "claude-opus-5-5", esfuerzo: "low" } as never)).toEqual({ lista: false, detalle: "SIN_LLAVE" });
  });
});
