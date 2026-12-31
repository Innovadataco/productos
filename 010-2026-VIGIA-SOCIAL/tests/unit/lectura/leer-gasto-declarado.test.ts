/** Lo que el contador niega antes de empezar, y de qué concepto es cada reserva. */
import { describe, expect, test } from "vitest";
import type { ContadorGasto } from "@/x/contador";
import type { Concepto } from "@/lectura/concepto";
import { leerCliente } from "@/lectura/leer-cliente";
import { leerCifras } from "@/lectura/leer-cifras";
import { leerFuente } from "@/lectura/leer-fuente";
import { leerSeguidores } from "@/lectura/seguidores";
import { CON_RELECTURAS, montarCliente } from "./apoyo/montaje-cliente";
import { montarPieza } from "./apoyo/montaje-extras";

describe("sin gasto previo registrado", () => {
  test("no se llama a X, no se pide el permiso y el estado lo dice", async () => {
    const m = montarCliente({ gastoPrevio: null });
    let pedidos = 0;
    const d = m.deps();
    const permiso = { ...d.permiso, obtener: async () => ((pedidos += 1), d.permiso.obtener()) };
    const r = await leerCliente({ ...d, permiso });
    expect(r).toMatchObject({ resultado: "ciclo", ciclo: { resultado: "sin_gasto_previo" } });
    expect(r.resultado === "ciclo" && r.ciclo.situacion.motivo).toBe("sin_gasto_previo");
    expect([m.x.peticiones.length, pedidos, await m.ids()]).toEqual([0, 0, []]);
  });

  test("registrado el previo, se lee", async () => {
    const m = montarCliente({ gastoPrevio: null });
    await m.leer();
    m.ciclo.registrarPrevio(0);
    await m.leer();
    expect((await m.ids("mencion")).length).toBe(3);
  });
});

describe("cada reserva se declara propia o de menciones", () => {
  /** Lo declarado junto a cada reserva, en orden. */
  async function montar() {
    const m = await montarPieza({ lectura: CON_RELECTURAS });
    const contador = m.ciclo.deps.contador.para("normal");
    const declarado: Concepto[] = [];
    const de = (concepto: Concepto): ContadorGasto => ({
      reservar: (peor, clase) => (declarado.push(concepto), contador.reservar(peor, clase)),
    });
    return { ...m, de, declarado };
  }

  test("las menciones como tales; lo propio, los seguidores y las cifras como propio", async () => {
    const m = await montar();
    const d = await m.piezaDeps();
    await leerFuente(d, "menciones", "normal", m.de);
    expect(m.declarado.splice(0)).toEqual(["menciones"]);
    await leerFuente(d, "propias", "normal", m.de);
    await leerSeguidores(d, m.de);
    await leerCifras(d, m.de);
    expect(m.declarado).toEqual(["propio", "propio", "propio"]);
    expect(m.declarado).toHaveLength(m.x.peticiones.length - 1);
  });
});
