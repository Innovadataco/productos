/** Lo propio tiene su tope: al detenerse, las menciones siguen, el estado lo dice y no cuenta como falla. */
import { describe, expect, test, vi } from "vitest";
import { vigilarLoPropio } from "@/lectura/lo-propio";
import { CON_RELECTURAS, montarCliente } from "./apoyo/montaje-cliente";

/** Menor que el peor caso de una página de propias. */
const CORTO = 1;

const pedidas = (m: ReturnType<typeof montarCliente>, fin: string) =>
  m.x.peticiones.filter((u) => u.pathname.endsWith(fin)).length;

async function leido(m: ReturnType<typeof montarCliente>) {
  const r = await m.leer();
  if (r.resultado !== "ciclo") throw new Error(r.resultado);
  return [r.ciclo.resultado, r.ciclo.situacion.motivo, m.ciclo.estado().pausa.fallas];
}

describe("sin gasto previo registrado", () => {
  test("no se llama a X, no se pide el permiso y el estado lo dice", async () => {
    const m = montarCliente({ gastoPrevio: null });
    const obtener = vi.spyOn(m.permiso.pieza, "obtener");
    expect((await leido(m)).slice(0, 2)).toEqual(["sin_gasto_previo", "sin_gasto_previo"]);
    expect([m.x.peticiones.length, obtener.mock.calls.length, await m.ids()]).toEqual([0, 0, []]);
  });
});

describe("lo propio detenido", () => {
  test.each([
    ["tope_propio", { topePropioMicroUsd: CORTO }],
    ["tope_propio_mal_puesto", { topePropioMicroUsd: 22_000_000 }],
  ])("%s: se leen las menciones, nada propio, y no es falla", async (motivo, opciones) => {
    const m = montarCliente({ ...opciones, lectura: CON_RELECTURAS });
    for (let i = 0; i < 3; i += 1) {
      expect(await leido(m)).toEqual(["leido", motivo, 0]);
      m.ciclo.avanzar();
    }
    expect([pedidas(m, "mentions"), pedidas(m, "tweets"), pedidas(m, "me")]).toEqual([3, 0, 0]);
    expect((await m.ids("mencion")).length).toBe(3);
    // Sin intento anotado, tampoco salta después el aviso de cifras o de seguidores.
    const releido = await m.memoria.almacen.leerRelectura();
    expect([releido.seguidoresDia, releido.horaDia, releido.dia]).toEqual([null, null, null]);
    expect(m.ciclo.apuntes.map((a) => a.clase)).toEqual(["menciones", "menciones", "menciones"]);
  });

  test("las menciones que salen bien borran las fallas de antes: no se acumulan sueltas", async () => {
    const m = montarCliente({ topePropioMicroUsd: CORTO });
    let caido = true;
    m.x.desviar(() => (caido ? new Response("{}", { status: 500 }) : undefined));
    await m.leer();
    expect(m.ciclo.estado().pausa.fallas).toBe(1);
    caido = false;
    m.ciclo.avanzar(60);
    expect((await leido(m))[2]).toBe(0);
  });

  test("con el tope del ciclo agotado manda ese, no el de lo propio", async () => {
    const m = montarCliente({ topeMicroUsd: 1, topePropioMicroUsd: 0 });
    expect((await leido(m)).slice(0, 2)).toEqual(["tope_de_gasto", "tope_de_gasto"]);
  });

  test("sin detenerse, el estado no dice nada y cada reserva lleva su clase", async () => {
    const m = montarCliente({ lectura: CON_RELECTURAS });
    expect(await leido(m)).toEqual(["leido", null, 0]);
    const clases = m.x.peticiones.map((u) => (u.pathname.endsWith("mentions") ? "menciones" : "propio"));
    expect(m.ciclo.apuntes.map((a) => a.clase)).toEqual(clases);
  });
});

describe("la vigilancia del contador", () => {
  test.each([
    ["tope_propio", "tope_propio"],
    ["tope_propio_mal_puesto", "tope_propio_mal_puesto"],
    ["tope", null],
    ["freno", null],
  ] as const)("una negativa %s deja %s", async (negada, detenido) => {
    const base = { reservar: async () => null, negadaPor: () => negada };
    const v = vigilarLoPropio({ para: () => base } as never);
    expect(await v.contador.para("normal").reservar(1, "propio")).toBeNull();
    expect([v.detenido(), v.contador.para("normal").negadaPor()]).toEqual([detenido, negada]);
  });
});
