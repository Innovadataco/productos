/** Una publicación que no puede guardarse se aparta y se cuenta; lo que falla por nuestra parte no aparta nada. */
import { describe, expect, test } from "vitest";
import { ErrorCifrado } from "@/cifrado/errores";
import { armarLote } from "@/lectura/armar-lote";
import { leerCliente } from "@/lectura/leer-cliente";
import { leerPagina, leerCuenta, type PublicacionX } from "@/x/esquema";
import { entradas, montarCliente } from "./apoyo/montaje-cliente";

const AHORA = new Date("2030-01-02T00:00:00.000Z");
/** Su huella vencería en el año 10000. */
const MALA = new Date("9999-12-31T00:00:00.000Z");
const conMala = (cuantas: number, mala: number, autor?: string) =>
  entradas(cuantas, autor ? 2_000 : 1_000, AHORA, autor).map((e, i) => (i === mala ? { ...e, creadaEn: MALA } : e));

type Montado = ReturnType<typeof montarCliente>;
const fuente = (m: Montado, f: "menciones" | "propias" = "menciones") => m.memoria.almacen.leerEstado(f);
const ids = async (m: Montado) => (await m.ids("mencion")).sort();

describe("una mala por el camino de la base", () => {
  test("entre buenas: las demás se guardan, el recorrido termina y se cuenta", async () => {
    const m = montarCliente({ datos: { menciones: conMala(3, 1), propias: [] } });
    await m.leer();
    expect(await ids(m)).toEqual(["1001", "1003"]);
    expect(await fuente(m)).toMatchObject({ marca: "1003", recorrido: null, apartadas: 1 });
    expect(m.ciclo.estado().pausa.fallas).toBe(0);
  });

  test("sola en la página también avanza: decide la clase, no cuántas fallan", async () => {
    const m = montarCliente({ datos: { menciones: conMala(1, 0), propias: [] } });
    await m.leer();
    expect(await ids(m)).toEqual([]);
    expect(await fuente(m)).toMatchObject({ marca: "1001", recorrido: null, apartadas: 1 });
  });

  test("el conteo de la primera página no se pierde al guardar las siguientes", async () => {
    // X entrega de la más nueva a la más vieja: la mala sale en la primera.
    const m = montarCliente({ datos: { menciones: conMala(12, 11), propias: [] }, lectura: { porPaginaHistoria: 5 } });
    await m.leer();
    expect(m.x.peticiones.filter((u) => u.pathname.endsWith("mentions")).length).toBeGreaterThan(1);
    expect((await fuente(m)).apartadas).toBe(1);
  });

  test("el sondeo no la cuenta: la cuenta la lectura normal que la vuelve a ver", async () => {
    const pausado = { pausa: { fallas: 3, hasta: AHORA, motivo: "caida" as const }, freno: null };
    const m = montarCliente({ estado: pausado, datos: { menciones: conMala(1, 0), propias: [] } });
    await m.leer();
    expect((await fuente(m)).apartadas).toBe(1);
  });

  test("en el registro van la clase y el conteo, nunca el texto ni el autor", async () => {
    const menciones = conMala(1, 0).map((e) => ({ ...e, texto: "secreto inventado", autorId: "987654" }));
    const m = montarCliente({ datos: { menciones, propias: [] } });
    await m.leer();
    const registro = m.lineas.join("");
    expect(registro).toContain("fecha_fuera_de_rango");
    expect(registro).not.toMatch(/secreto inventado|987654|1001/);
  });
});

describe("una mala por el camino del armado", () => {
  const de = (id: string): PublicacionX => ({
    id, autorId: "200", autor: null, conversacionId: null, creadaEn: AHORA, tipo: "original", respondeA: null,
    texto: "inventado", textoSinDestinatarios: "inventado", destinatarios: [], cifras: null,
  });

  test("un id que no vale se aparta antes de calcular su huella", async () => {
    const m = montarCliente();
    const lote = await armarLote(m.deps(), { fuente: "menciones", cuentaId: "7", ahora: AHORA }, [
      de("1"),
      de("1".repeat(20)),
    ]);
    expect([lote.nuevas.map((n) => n.fila.xId), lote.apartadas]).toEqual([["1"], ["id_invalido"]]);
  });

  test("una propia con un año que la base no tiene", async () => {
    const m = montarCliente();
    const propia = { ...de("5"), autorId: "7", creadaEn: new Date("0000-06-01T00:00:00Z") };
    const lote = await armarLote(m.deps(), { fuente: "propias", cuentaId: "7", ahora: AHORA }, [propia]);
    expect([lote.nuevas, lote.apartadas]).toEqual([[], ["fecha_fuera_de_rango"]]);
  });
});

/** Lo que no puede llegar desde X: el lector lo deja fuera antes. */
describe("caminos que el lector de X ya cierra", () => {
  const cruda = { id: "1", author_id: "200", created_at: "2030-01-02T00:00:00.000Z", text: "inventado" };
  const metricas = { impression_count: 1, like_count: 1, retweet_count: 1, quote_count: 1, reply_count: 1 };
  const leida = (cambios: object) => {
    const p = leerPagina({ data: [{ ...cruda, ...cambios }], meta: { result_count: 1 } }, { conCifras: true, conAutor: false, ahora: new Date("2030-01-02T00:00:00Z") });
    return p.valida ? p.publicaciones : null;
  };

  test("un id de más de 19 dígitos se descarta al leer", () => {
    expect(leida({ id: "1".repeat(20) })).toEqual([]);
  });

  test("unas cifras negativas no llegan a la base", () => {
    expect(leida({ public_metrics: { ...metricas, like_count: -1 } })?.[0]?.cifras).toBeNull();
    expect(leerCuenta({ data: { id: "7", username: "u", name: "n", public_metrics: { followers_count: -1 } } })?.seguidores).toBeNull();
  });

  test("un id de tercero que no vale queda nulo", () => {
    const referenced_tweets = [{ type: "replied_to", id: "x" }];
    expect(leida({ referenced_tweets, conversation_id: "1".repeat(20) })?.[0]).toMatchObject({
      respondeA: null,
      conversacionId: null,
    });
  });
});

describe("una falla nuestra no aparta nada ni avanza", () => {
  test.each(["la llave", "la base"])("si falla %s", async (cual) => {
    const m = montarCliente({ datos: { menciones: conMala(3, 9), propias: [] } });
    const deps = m.deps();
    const roto =
      cual === "la llave"
        ? { cifrador: { ...deps.cifrador, cifrarTexto: () => { throw new ErrorCifrado("inventado"); } } }
        : { almacen: { ...deps.almacen, guardarPagina: () => Promise.reject(new Error("sin base")) } };
    await expect(leerCliente({ ...deps, ...roto })).rejects.toThrow();
    expect(await ids(m)).toEqual([]);
    expect(await fuente(m)).toMatchObject({ marca: null, apartadas: 0 });
    expect(m.ciclo.estado().pausa.fallas).toBe(1);
  });
});
