/** La relectura de cifras propias: conector real contra un X de mentira. */
import { randomUUID } from "node:crypto";
import { describe, expect, test } from "vitest";
import type { Almacen } from "@/lectura/almacen";
import { leerCifras } from "@/lectura/leer-cifras";
import { ErrorXNoDisponible, ErrorXRespuestaInvalida } from "@/x/errores";
import { fuenteCon, HORA } from "./apoyo/ajustes";
import { CON_RELECTURAS, entradas, type Opciones } from "./apoyo/montaje-cliente";
import { montarPieza, TURNO } from "./apoyo/montaje-extras";

const AHORA = new Date("2030-01-02T00:00:00.000Z");
const json = (c: unknown, s = 200) => new Response(JSON.stringify(c), { status: s });
const HOY = "2030-01-02";

/** `n` propias creadas hace `horas`, ya guardadas por la lectura normal. */
const propiasDe = (n: number, horas: number, desde = 2_000) =>
  entradas(n, desde, new Date(AHORA.getTime() - (horas - 1) * HORA), "7");

async function montar(o: Opciones & { guardadas?: number; horas?: number; sinGuardar?: number } = {}) {
  const propias = propiasDe(o.guardadas ?? 2, o.horas ?? 2);
  const enX = [...propias, ...propiasDe(o.sinGuardar ?? 0, o.horas ?? 2, 5_000)];
  const m = await montarPieza({ lectura: CON_RELECTURAS, ...o, datos: { menciones: [], propias: enX } });
  const sobre = m.cifrador.cifrarTexto(randomUUID(), "inventado");
  const nuevas = propias.map((e) => ({
    fila: {
      id: randomUUID(),
      xId: e.id,
      origen: "propia" as const,
      autorXId: null,
      tipo: "original" as const,
      conversacionXId: null,
      respondeAXId: null,
      creadaEn: e.creadaEn,
      venceEn: null,
      textoSobre: sobre,
      llaveVersion: 1,
    },
    terceros: null,
    huella: m.cifrador.huella(e.id),
    huellaVenceEn: AHORA,
  }));
  const estado = fuenteCon("propias", { marca: "9000", marcaEn: AHORA });
  await m.memoria.almacen.guardarPagina(TURNO, { estado, nuevas, cifras: [] });
  const leer = async (almacen?: Almacen) => leerCifras(await m.piezaDeps(almacen), m.contador());
  return { ...m, leerCifras: leer, estadoRelectura: () => m.memoria.almacen.leerRelectura() };
}

describe("relectura a la hora", () => {
  test("agrega una fila por publicación con su hora y avanza hasta donde llegó", async () => {
    const m = await montar({ dueno: false });
    const antes = await m.memoria.volcar();
    const fuente = await m.memoria.almacen.leerEstado("propias");
    await m.leerCifras();
    const v = await m.memoria.volcar();
    expect(v.cifras.map((c) => [c.xId, c.leidaEn])).toEqual([
      ["2002", AHORA],
      ["2001", AHORA],
    ]);
    expect([v.filas, v.terceros]).toEqual([antes.filas, antes.terceros]);
    expect(await m.memoria.almacen.leerEstado("propias")).toEqual(fuente);
    expect((await m.estadoRelectura()).horaHasta).toEqual(new Date(AHORA.getTime() - HORA));
    const pedida = m.x.peticiones[0]!.searchParams;
    expect([pedida.get("start_time"), pedida.has("since_id"), pedida.get("max_results")]).toEqual([
      "2030-01-01T22:00:00Z",
      false,
      "20",
    ]);
  });

  test("no crea publicaciones aunque X traiga otras", async () => {
    const m = await montar({ dueno: false, sinGuardar: 3 });
    await m.leerCifras();
    expect(await m.ids()).toEqual(["2001", "2002"]);
    expect((await m.memoria.volcar()).cifras).toHaveLength(2);
  });

  test("sin pendientes no llama", async () => {
    const m = await montar({ dueno: false });
    await m.leerCifras();
    await m.leerCifras();
    expect(m.x.peticiones).toHaveLength(1);
  });

  test("cortada por el tope de páginas: no avanza y cuenta como falla", async () => {
    const m = await montar({ dueno: false });
    m.x.desviar((n) => json({ data: [], meta: { result_count: 0, next_token: `q${n}` } }));
    await expect(m.leerCifras()).rejects.toThrow(ErrorXRespuestaInvalida);
    expect((await m.estadoRelectura()).horaHasta).toBeNull();
    expect(m.x.peticiones).toHaveLength(2);
  });

  test("con la página repetida: no avanza y cuenta como falla", async () => {
    const m = await montar({ dueno: false, guardadas: 2 });
    m.x.desviar(() => json({ data: [], meta: { result_count: 0, next_token: "q1" } }));
    await expect(m.leerCifras()).rejects.toThrow(ErrorXRespuestaInvalida);
    expect((await m.estadoRelectura()).horaHasta).toBeNull();
  });

  test("si falla a mitad, lo pagado queda y se repite después", async () => {
    const m = await montar({ dueno: false, guardadas: 130 });
    m.x.desviar((_n, u) => (u.searchParams.has("pagination_token") ? json({}, 500) : undefined));
    await expect(m.leerCifras()).rejects.toThrow(ErrorXNoDisponible);
    expect((await m.memoria.volcar()).cifras).toHaveLength(100);
    expect((await m.estadoRelectura()).horaHasta).toBeNull();
  });
});

describe("relectura diaria", () => {
  const vieja = { horas: 30 };

  test("una vez al día UTC: 8 días, una sola página de 80", async () => {
    const m = await montar({ ...vieja, guardadas: 90 });
    await m.leerCifras();
    await m.leerCifras();
    expect(m.x.peticiones.map((u) => u.searchParams.get("max_results"))).toEqual(["80"]);
    expect((await m.memoria.volcar()).cifras).toHaveLength(80);
    expect(await m.estadoRelectura()).toMatchObject({ dia: HOY, horaHasta: null });
    m.pasarDias(1);
    await m.leerCifras();
    expect(m.x.peticiones).toHaveLength(2);
  });

  test("sin constancia de dueña no llama", async () => {
    const m = await montar({ ...vieja, dueno: false });
    await m.leerCifras();
    expect(m.x.peticiones).toHaveLength(0);
  });

  test("el intento se anota antes: si falla, ese día no se repite ni reintenta", async () => {
    const m = await montar(vieja);
    m.x.desviar(() => json({}, 500));
    await expect(m.leerCifras()).rejects.toThrow(ErrorXNoDisponible);
    await m.leerCifras();
    expect(m.x.peticiones).toHaveLength(1);
  });

  test("va antes que la de la hora: la que se intenta una vez al día no se queda sin turno", async () => {
    const m = await montar();
    m.x.desviar((_n, u) => (u.searchParams.get("max_results") === "20" ? json({}, 400) : undefined));
    await expect(m.leerCifras()).rejects.toThrow();
    expect(m.x.peticiones.map((u) => u.searchParams.get("max_results"))).toEqual(["80", "20"]);
  });
});

test("un token rechazado se renueva y se reintenta una vez", async () => {
  const m = await montar({ dueno: false });
  m.x.desviar((n) => (n === 1 ? json({}, 401) : undefined));
  await m.leerCifras();
  expect([m.permiso.pedidos, m.x.peticiones.length]).toEqual([["1"], 2]);
  expect((await m.memoria.volcar()).cifras).toHaveLength(2);
});
