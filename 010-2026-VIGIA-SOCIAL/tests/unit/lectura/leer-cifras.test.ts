/** La relectura de cifras propias: conector real contra un X de mentira. */
import { randomUUID } from "node:crypto";
import { describe, expect, test } from "vitest";
import { ErrorTurnoPerdido, type Almacen } from "@/lectura/almacen";
import { leerCifras } from "@/lectura/leer-cifras";
import { fuenteCon, HORA } from "./apoyo/ajustes";
import { CON_RELECTURAS, entradas, type Opciones } from "./apoyo/montaje-cliente";
import { montarPieza, TURNO } from "./apoyo/montaje-extras";

const AHORA = new Date("2030-01-02T00:00:00.000Z");
const UNA_DESPUES = new Date(AHORA.getTime() + 3_600_000);
const OCHO_DESPUES = new Date(AHORA.getTime() + 8 * 3_600_000);
const DOS_HORAS_DESPUES = new Date(AHORA.getTime() + 7_200_000);
const json = (c: unknown, s = 200) => new Response(JSON.stringify(c), { status: s });
/** `n` propias creadas desde `AHORA`, una por segundo: `end_time` no distingue menos. */
const propiasDe = (n: number, desde = 2_000) =>
  entradas(n, desde, new Date(AHORA.getTime() + HORA), "7").map((e, i) => ({
    ...e,
    creadaEn: new Date(AHORA.getTime() + i * 1_000),
  }));

async function montar(o: Opciones & { guardadas?: number; horas?: number; sinGuardar?: number } = {}) {
  const propias = propiasDe(o.guardadas ?? 2);
  const enX = [...propias, ...propiasDe(o.sinGuardar ?? 0, 5_000)];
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
  // Se guardaron al publicarse; lo que se prueba pasa `horas` después.
  m.ciclo.avanzar((o.horas ?? 2) * 60);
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
      ["2002", DOS_HORAS_DESPUES],
      ["2001", DOS_HORAS_DESPUES],
    ]);
    expect([v.filas, v.terceros]).toEqual([antes.filas, antes.terceros]);
    expect(await m.memoria.almacen.leerEstado("propias")).toEqual(fuente);
    expect((await m.estadoRelectura()).horaHasta).toEqual(UNA_DESPUES);
    const pedida = m.x.peticiones[0]!.searchParams;
    expect([pedida.get("start_time"), pedida.has("since_id"), pedida.get("max_results")]).toEqual([
      "2030-01-02T00:00:00Z",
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

  test("la espera se anota antes de llamar y se quita al terminar, con hasta dónde llegó", async () => {
    const m = await montar({ dueno: false });
    let alLlamar: unknown;
    m.x.desviar(async () => {
      alLlamar = await m.estadoRelectura();
      return undefined;
    });
    await m.leerCifras();
    expect(alLlamar).toMatchObject({ horaNoAntesDe: OCHO_DESPUES, horaHasta: null });
    expect(await m.estadoRelectura()).toMatchObject({ horaNoAntesDe: null, horaHasta: UNA_DESPUES });
  });

  test("si no se puede anotar la espera, no se llama", async () => {
    const m = await montar({ dueno: false });
    const roto = { ...m.memoria.almacen, guardarRelectura: async () => Promise.reject(new Error("no entra")) };
    await m.leerCifras(roto);
    expect(m.x.peticiones).toHaveLength(0);
  });

  test.each<[string, () => Response, string]>([
    ["un rechazo", () => json({}, 400), "ErrorXPeticionRechazada"],
    ["una respuesta ilegible", () => json({}), "ErrorXRespuestaInvalida"],
    ["una página repetida", () => json({ data: [], meta: { result_count: 0, next_token: "q1" } }), "ErrorXPaginacionRepetida"],
    ["una caída", () => json({}, 500), "ErrorXNoDisponible"],
    ["un límite", () => new Response("{}", { status: 429 }), "ErrorXLimite"],
    ["un permiso negado", () => json({}, 403), "ErrorXSinPermiso"],
  ])("con %s no lanza, queda en el registro y espera 6 horas; después lo recupera", async (_caso, mala, clase) => {
    const m = await montar({ dueno: false });
    m.x.desviar(mala);
    await m.leerCifras();
    expect(m.lineas.join("")).toContain(clase);
    expect((await m.estadoRelectura()).horaHasta).toBeNull();
    const pedidas = m.x.peticiones.length;
    m.x.desviar(() => undefined);
    m.ciclo.avanzar(359);
    await m.leerCifras();
    expect(m.x.peticiones).toHaveLength(pedidas);
    m.ciclo.avanzar(1);
    await m.leerCifras();
    expect((await m.memoria.volcar()).cifras).toHaveLength(2);
    expect((await m.estadoRelectura()).horaNoAntesDe).toBeNull();
  });

  test("un solo intento: ni reintentos del conector", async () => {
    const m = await montar({ dueno: false });
    m.x.desviar(() => json({}, 500));
    await m.leerCifras();
    expect(m.x.peticiones).toHaveLength(1);
  });

  test("cortada por el tope de páginas: no avanza, espera y queda en el registro", async () => {
    const m = await montar({ dueno: false });
    m.x.desviar((n) => json({ data: [], meta: { result_count: 0, next_token: `q${n}` } }));
    await m.leerCifras();
    expect(await m.estadoRelectura()).toMatchObject({ horaHasta: null, horaNoAntesDe: OCHO_DESPUES });
    expect(m.lineas.join("")).toContain("cortada");
  });

  test("si falla a mitad, lo pagado queda", async () => {
    const m = await montar({ dueno: false, guardadas: 30 });
    m.x.desviar((_n, u) => (u.searchParams.has("pagination_token") ? json({}, 500) : undefined));
    await m.leerCifras();
    expect((await m.memoria.volcar()).cifras).toHaveLength(20);
  });

  test("un token rechazado en la página 2 reanuda desde ahí: nada se paga ni se guarda dos veces", async () => {
    const m = await montar({ dueno: false, guardadas: 50 });
    let rechazos = 0;
    m.x.desviar((_n, u) => (u.searchParams.has("pagination_token") && rechazos++ === 0 ? json({}, 401) : undefined));
    await m.leerCifras();
    const pedidas = m.x.peticiones.map((u) => u.searchParams.get("pagination_token"));
    expect(pedidas).toEqual([null, "p20", "p20", "p40"]);
    const ids = (await m.memoria.volcar()).cifras.map((c) => c.xId);
    expect([ids.length, new Set(ids).size]).toEqual([50, 50]);
    expect(m.x.entregas.reduce((total, e) => total + e.recursos, 0)).toBe(50);
  });

  test("con el turno perdido o cancelada sí sube", async () => {
    const m = await montar({ dueno: false });
    await m.memoria.almacen.soltarTurno(TURNO);
    await expect(m.leerCifras()).rejects.toThrow(ErrorTurnoPerdido);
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
    expect(await m.estadoRelectura()).toMatchObject({ dia: "2030-01-03", horaHasta: null });
    m.pasarDias(1);
    await m.leerCifras();
    expect(m.x.peticiones).toHaveLength(2);
  });

  test("sin constancia de dueña no llama", async () => {
    const m = await montar({ ...vieja, dueno: false });
    await m.leerCifras();
    expect(m.x.peticiones).toHaveLength(0);
  });

  test("el intento se anota antes: si falla no lanza y ese día no se repite", async () => {
    const m = await montar(vieja);
    m.x.desviar(() => json({}, 500));
    await m.leerCifras();
    await m.leerCifras();
    expect(m.x.peticiones).toHaveLength(1);
  });

  test("lo que cubrió no se pide otra vez a la hora", async () => {
    const m = await montar();
    await m.leerCifras();
    await m.leerCifras();
    expect(m.x.peticiones.map((u) => u.searchParams.get("max_results"))).toEqual(["80"]);
    expect((await m.estadoRelectura()).horaHasta).toEqual(UNA_DESPUES);
  });

  test("si falla, la de la hora se pide igual", async () => {
    const m = await montar();
    m.x.desviar((_n, u) => (u.searchParams.has("end_time") ? undefined : json({}, 500)));
    await m.leerCifras();
    expect((await m.memoria.volcar()).cifras).toHaveLength(2);
  });

  test("cortada: cubre lo más nuevo, la de la hora pide solo lo de antes y se registra cuántas quedan fuera", async () => {
    const m = await montar({ guardadas: 90 });
    await m.leerCifras();
    const cifras = (await m.memoria.volcar()).cifras.map((c) => c.xId);
    expect(new Set(cifras).size).toBe(90);
    expect(cifras.length).toBeLessThanOrEqual(92);
    expect(m.lineas.join("")).toMatch(/fuera de la relectura diaria.*"fuera":10/);
  });
});

test("un token rechazado se renueva y se reintenta una vez", async () => {
  const m = await montar({ dueno: false });
  m.x.desviar((n) => (n === 1 ? json({}, 401) : undefined));
  await m.leerCifras();
  expect([m.permiso.pedidos, m.x.peticiones.length]).toEqual([["1"], 2]);
  expect((await m.memoria.volcar()).cifras).toHaveLength(2);
});
