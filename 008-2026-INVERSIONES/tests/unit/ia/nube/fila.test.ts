/**
 * Una llamada a la vez por instancia: el turno cubre la llamada. La espera del turno se puede abortar (el límite del orquestador corre mientras espera) y el
 * turno se libera pase lo que pase.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ResultadoGeneracion } from "@/ia/generador";
import { LlaveNube, type ConfigNube } from "@/ia/nube/config";
import { crearGeneradorNube, type DependenciasNube } from "@/ia/nube/generador-nube";
import { crearClienteDoble, diferida, esperarTurnos, type Diferida } from "./apoyo/cliente-doble";
import { LLAVE_FICTICIA, mensajeFicticio, pedidoFicticio } from "./apoyo/datos.ficticio";

const LLAVE = LlaveNube.desdeTexto(LLAVE_FICTICIA) as LlaveNube;
const pedido = () => pedidoFicticio().pedido;

const CONFIG: ConfigNube = { lista: true, llave: LLAVE };

function montarConDiferidas() {
  const respuestas: Diferida<unknown>[] = [];
  const eventos: string[] = [];
  const doble = crearClienteDoble((_l, indice) => {
    eventos.push(`create-${indice}`);
    const d = diferida<unknown>();
    respuestas.push(d);
    return d.promesa;
  });
  const generador = crearGeneradorNube(CONFIG, { crearCliente: doble.crearCliente } satisfies DependenciasNube);
  return { generador, doble, eventos, respuestas };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("una llamada a la vez", () => {
  it("la segunda no llama hasta que la primera termina; en orden", async () => {
    const m = montarConDiferidas();
    const primera = m.generador.generar(pedido(), new AbortController().signal);
    const segunda = m.generador.generar(pedido(), new AbortController().signal);
    const tercera = m.generador.generar(pedido(), new AbortController().signal);
    await esperarTurnos();
    expect(m.eventos).toEqual(["create-0"]);
    m.respuestas[0]?.resolver(mensajeFicticio());
    await esperarTurnos();
    expect(m.eventos).toEqual(["create-0", "create-1"]);
    m.respuestas[1]?.rechazar(new Error("fallo ficticio"));
    await esperarTurnos();
    expect(m.eventos).toEqual(["create-0", "create-1", "create-2"]);
    m.respuestas[2]?.resolver(mensajeFicticio());
    const resultados: ResultadoGeneracion[] = await Promise.all([primera, segunda, tercera]);
    expect(resultados.map((r) => r.ok)).toEqual([true, false, true]);
  });

  it("abortar mientras espera el turno: ABORTADO sin llamada, y la fila sigue con la siguiente", async () => {
    const m = montarConDiferidas();
    const primera = m.generador.generar(pedido(), new AbortController().signal);
    const control = new AbortController();
    const segunda = m.generador.generar(pedido(), control.signal);
    const tercera = m.generador.generar(pedido(), new AbortController().signal);
    await esperarTurnos();
    control.abort();
    expect(await segunda).toEqual({ ok: false, puerta: "nube", motivo: "TIEMPO_AGOTADO", detalle: "ABORTADO" });
    expect(m.eventos).toEqual(["create-0"]);
    m.respuestas[0]?.resolver(mensajeFicticio());
    await esperarTurnos();
    expect(m.eventos).toEqual(["create-0", "create-1"]);
    m.respuestas[1]?.resolver(mensajeFicticio());
    expect((await primera).ok && (await tercera).ok).toBe(true);
  });

  it("el turno se libera después de una excepción en la llamada misma", async () => {
    const doble = crearClienteDoble((_l, indice) => {
      if (indice === 0) throw new Error("fallo síncrono ficticio");
      return Promise.resolve(mensajeFicticio());
    });
    const generador = crearGeneradorNube(CONFIG, { crearCliente: doble.crearCliente });
    expect(await generador.generar(pedido(), new AbortController().signal)).toMatchObject({ ok: false, detalle: "EXCEPCION_INTERNA" });
    expect(await generador.generar(pedido(), new AbortController().signal)).toMatchObject({ ok: true });
  });
});
