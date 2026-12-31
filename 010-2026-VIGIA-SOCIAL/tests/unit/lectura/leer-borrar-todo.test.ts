/** Borrar todo lo leído y volver a leer, por `leerCliente` entero. */
import { describe, expect, test, vi } from "vitest";
import type { EstadoCiclo } from "@/gasto/freno";
import { CON_RELECTURAS, entradas, montarCliente } from "./apoyo/montaje-cliente";

const AHORA = new Date("2030-01-02T00:00:00.000Z");
const TRES_DIAS = 3 * 24 * 60;
const montar = () => montarCliente({ lectura: CON_RELECTURAS });
const PROPIAS = ["2001", "2002"];

describe("borrar todo lo leído y volver a leer", () => {
  test("trae otra vez las propias recientes, con sus cifras y los seguidores", async () => {
    const m = montar();
    await m.leer();
    m.ciclo.avanzar(5);
    await m.memoria.borrarLoLeido();
    expect(await m.ids()).toEqual([]);
    await m.leer();
    expect(await m.ids("propia")).toEqual(PROPIAS);
    const v = await m.memoria.volcar();
    // Los seguidores ya se pidieron hoy: vuelven mañana.
    expect([v.seguidores.length, v.cifras.length > 0]).toEqual([0, true]);
    m.ciclo.avanzar(24 * 60);
    await m.leer();
    expect((await m.memoria.volcar()).seguidores).toHaveLength(1);
  });

  test("una propia borrada por id no vuelve, ni tras borrar todo", async () => {
    const m = montar();
    await m.leer();
    const enUnMes = new Date("2030-02-01T00:00:00.000Z");
    await m.memoria.olvidar({ xId: "2001", huella: m.cifrador.huella("2001") }, enUnMes);
    m.ciclo.avanzar(TRES_DIAS);
    await m.leer();
    expect(await m.ids("propia")).toEqual(["2002"]);
    await m.memoria.borrarLoLeido();
    await m.leer();
    expect(await m.ids("propia")).toEqual(["2002"]);
    expect((await m.memoria.volcar()).cifras.filter((c) => c.xId === "2001")).toEqual([]);
  });

  test("lo que tiene huella se aparta al leer: ni se cifra ni se manda a guardar", async () => {
    const m = montar();
    await m.memoria.olvidar({ xId: "2001", huella: m.cifrador.huella("2001") }, new Date("2030-02-01T00:00:00.000Z"));
    const guardar = vi.spyOn(m.memoria.almacen, "guardarPagina");
    await m.leer();
    const mandadas = guardar.mock.calls.flatMap(([, lote]) => lote.nuevas.map((n) => n.fila.xId));
    expect(mandadas).toContain("2002");
    expect(mandadas).not.toContain("2001");
  });

  test("una mención ya leída no vuelve ni alarga su plazo", async () => {
    const m = montar();
    await m.leer();
    expect(await m.ids("mencion")).toHaveLength(3);
    const plazos = (await m.memoria.volcar()).huellas;
    m.ciclo.avanzar(60);
    await m.memoria.borrarLoLeido();
    const antes = m.x.peticiones.length;
    await m.leer();
    expect(m.x.peticiones.slice(antes).some((u) => u.pathname.endsWith("mentions"))).toBe(true);
    expect(await m.ids("mencion")).toEqual([]);
    expect([plazos.length, (await m.memoria.volcar()).huellas]).toEqual([3, plazos]);
  });

  test("la pausa y el freno siguen igual", async () => {
    const hasta = new Date(AHORA.getTime() + 3_600_000);
    const estado: EstadoCiclo = {
      pausa: { fallas: 4, hasta, motivo: "caida" },
      freno: { dia: "2030-01-02", sondeos: 2, proximo: hasta },
    };
    const m = montarCliente({ estado });
    await m.memoria.borrarLoLeido();
    expect(m.ciclo.estado()).toEqual(estado);
    const r = await m.leer();
    expect(r.resultado === "ciclo" && r.ciclo.resultado).toBe("no_toca");
    expect(m.x.peticiones).toHaveLength(0);
  });
});

/** Se borra todo con la página ya pedida a X: lo que llegue no se guarda. */
describe("borrar todo con una lectura en curso", () => {
  const propias = entradas(2, 2_000, new Date("2030-01-02T00:00:00.000Z"), "7");

  test.each<[string, (u: URL) => boolean]>([
    ["las menciones", (u) => u.pathname.endsWith("mentions")],
    ["las propias", (u) => u.pathname.endsWith("tweets") && !u.searchParams.has("end_time")],
    ["los seguidores", (u) => u.pathname.endsWith("me")],
    ["las cifras del día", (u) => u.searchParams.get("max_results") === "80"],
  ])("al pedir %s: se pierde el turno y no se guarda nada más", async (_caso, cual) => {
    const m = montarCliente({ lectura: CON_RELECTURAS, datos: { propias } });
    m.x.desviar(async (_n, u) => {
      if (cual(u)) await m.memoria.borrarLoLeido();
      return undefined;
    });
    expect((await m.leer()).resultado).toBe("turno_perdido");
    const v = await m.memoria.volcar();
    expect([v.filas, v.terceros, v.cifras, v.seguidores]).toEqual([[], [], [], []]);
    const { horaHasta, diaAciertoEn } = await m.memoria.almacen.leerRelectura();
    expect([horaHasta, diaAciertoEn]).toEqual([null, null]);
    m.x.desviar(() => undefined);
    await m.leer();
    expect(await m.ids("propia")).toEqual(PROPIAS);
  });
});
