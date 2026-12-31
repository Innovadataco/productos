import { describe, expect, test } from "vitest";
import { ErrorXCancelado, ErrorXPaginacionRepetida, ErrorXRespuestaInvalida } from "@/x/errores";
import { conversacion, menciones, publicacionesPropias, type PaginaLeida } from "@/x/leer";
import { hoja, montarLector, recoger } from "./apoyo/leer-montaje";

const cursores = (x: ReturnType<typeof montarLector>) =>
  x.peticiones.map((p) => p.url.searchParams.get("pagination_token"));

/** Recorre hasta el error y devuelve lo entregado antes. */
async function hastaFallar(paginas: AsyncIterable<PaginaLeida>) {
  const entregadas: PaginaLeida[] = [];
  const error = await (async () => {
    for await (const pagina of paginas) entregadas.push(pagina);
  })().then(
    () => null,
    (e: unknown) => e,
  );
  return { entregadas, error };
}

describe("paginación", () => {
  test("sigue tras una página vacía y termina solo cuando X no manda next_token", async () => {
    const x = montarLector([hoja(["1"], "a"), hoja([], "b"), hoja(["2"])]);
    const paginas = await recoger(menciones(x.lector, "7"));
    expect(paginas.map((p) => [p.publicaciones.map((u) => u.id), p.siguiente, p.fin])).toEqual([
      [["1"], "a", "sigue"],
      [[], "b", "sigue"],
      [["2"], null, "x_no_da_mas"],
    ]);
    expect(cursores(x)).toEqual([null, "a", "b"]);
    expect(x.resumen()).toEqual([5_000, 0, 5_000]);
  });

  test("entrega descartadas y errores parciales", async () => {
    const paso = hoja(["1", "mal"], undefined, { errors: [{}, {}] });
    const x = montarLector([paso], { cuentaPropia: { id: "7" } });
    const [pagina] = await recoger(publicacionesPropias(x.lector, "7"));
    expect(pagina).toMatchObject({ descartadas: 1, erroresParciales: 2 });
  });

  test.each<[string, number | undefined, number | undefined, number, string]>([
    ["omisión de los ajustes", undefined, undefined, 5, "e"],
    ["ajuste cambiado", 1, undefined, 1, "a"],
    ["opción, que manda", 1, 2, 2, "b"],
  ])("tope de páginas por %s", async (_nombre, ajuste, topePaginas, total, siguiente) => {
    const x = montarLector(
      ["a", "b", "c", "d", "e", "f"].map((t) => hoja(["1"], t)),
      { ajustes: { paginasPorLectura: ajuste } },
    );
    const paginas = await recoger(menciones(x.lector, "7", { topePaginas }));
    expect([paginas.length, x.peticiones.length]).toEqual([total, total]);
    expect(paginas.at(-1)).toMatchObject({ fin: "tope_de_paginas", siguiente });
    expect(paginas.slice(0, -1).every((p) => p.fin === "sigue")).toBe(true);
  });

  test("si la página del tope es la última de X, no se finge que queda más", async () => {
    const x = montarLector([hoja(["1"])]);
    const [pagina] = await recoger(menciones(x.lector, "7", { topePaginas: 1 }));
    expect(pagina).toMatchObject({ fin: "x_no_da_mas", siguiente: null });
  });

  test.each<[string, string[], string | undefined, number | undefined]>([
    ["el anterior", ["a", "a"], undefined, undefined],
    ["uno más antiguo", ["a", "b", "a"], undefined, undefined],
    ["el cursor inicial", ["z"], "z", undefined],
    ["justo en el tope", ["a", "a"], undefined, 2],
  ])("next_token repetido (%s): entrega la página pagada y se detiene", async (_nombre, tokens, cursor, tope) => {
    const x = montarLector([...tokens.map((t) => hoja(["1"], t)), hoja(["9"])]);
    const { entregadas, error } = await hastaFallar(menciones(x.lector, "7", { cursor, topePaginas: tope }));
    expect(error).toBeInstanceOf(ErrorXPaginacionRepetida);
    expect(entregadas).toHaveLength(tokens.length);
    expect(entregadas.at(-1)).toMatchObject({ fin: "sigue", siguiente: tokens.at(-1) });
    expect(x.peticiones).toHaveLength(tokens.length);
    expect(x.resumen()).toEqual(tokens.map(() => 5_000));
  });

  test("una página inválida se detiene con el gasto ya registrado", async () => {
    const x = montarLector([hoja(["1"], "a"), { cuerpo: { data: [{ id: "2" }] } }]);
    const { entregadas, error } = await hastaFallar(menciones(x.lector, "7"));
    expect(error).toBeInstanceOf(ErrorXRespuestaInvalida);
    expect(entregadas).toHaveLength(1);
    // Lo que el lector rechaza no se confirma por debajo de lo reservado: la segunda queda dudosa entera.
    expect(x.resumen()).toEqual([5_000, "dudosa:500000"]);
  });

  test("quien abandona no deja reserva abierta ni provoca más envíos", async () => {
    const x = montarLector([hoja(["1"], "a"), hoja(["2"])]);
    for await (const pagina of menciones(x.lector, "7")) {
      expect(pagina.fin).toBe("sigue");
      break;
    }
    expect(x.peticiones).toHaveLength(1);
    expect(x.resumen()).toEqual([5_000]);
  });
});

describe("espera del archivo completo y cancelación", () => {
  const tres = () => [hoja(["1"], "a"), hoja(["2"], "b"), hoja(["3"])];

  test("«completa» espera 1 s solo entre páginas", async () => {
    const x = montarLector(tres());
    const antes: number[] = [];
    for await (const _ of conversacion(x.lector, "7", "completa", "menciones")) antes.push(x.esperas.length);
    expect(antes).toEqual([0, 1, 2]);
    expect(x.esperas).toEqual([1_000, 1_000]);
  });

  test("«completa» no espera después de la página del tope", async () => {
    const x = montarLector(tres());
    await recoger(conversacion(x.lector, "7", "completa", "menciones", { topePaginas: 2 }));
    expect(x.esperas).toEqual([1_000]);
  });

  test("«reciente» no espera", async () => {
    const x = montarLector(tres());
    await recoger(conversacion(x.lector, "7", "reciente", "menciones"));
    expect(x.esperas).toEqual([]);
  });

  test.each(["reciente", "completa"] as const)("cancelar entre páginas (%s): sin nuevo envío", async (alcance) => {
    const control = new AbortController();
    const x = montarLector(tres());
    const paginas = conversacion(x.lector, "7", alcance, "menciones", { senal: control.signal });
    await paginas.next();
    control.abort();
    await expect(paginas.next()).rejects.toThrow(ErrorXCancelado);
    expect([x.peticiones.length, x.apuntes.length, x.esperas]).toEqual([1, 1, []]);
  });

  test.each([
    ["la espera atiende la señal", true],
    ["la espera la ignora", false],
  ])("cancelar durante la pausa (%s)", async (_nombre, atiende) => {
    const control = new AbortController();
    const senales: unknown[] = [];
    const esperar = async (_ms: number, senal?: AbortSignal) => {
      senales.push(senal);
      control.abort();
      if (atiende) throw new Error("abortada");
    };
    const x = montarLector(tres(), { dependencias: { esperar } });
    const { error } = await hastaFallar(conversacion(x.lector, "7", "completa", "menciones", { senal: control.signal }));
    expect(error).toBeInstanceOf(ErrorXCancelado);
    expect(senales).toEqual([control.signal]);
    expect(x.peticiones).toHaveLength(1);
  });

  test("un fallo de la espera que no es cancelación sale tal cual", async () => {
    const falla = new Error("reloj roto");
    const x = montarLector(tres(), { dependencias: { esperar: async () => Promise.reject(falla) } });
    const { error } = await hastaFallar(conversacion(x.lector, "7", "completa", "menciones"));
    expect(error).toBe(falla);
    expect(x.peticiones).toHaveLength(1);
  });
});
