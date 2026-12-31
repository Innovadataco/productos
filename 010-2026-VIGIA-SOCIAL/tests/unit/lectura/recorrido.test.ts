import { describe, expect, test } from "vitest";
import {
  cuentaComoFalla,
  estadoInicial,
  iniciarOReanudar,
  iniciarSondeo,
  opcionesDe,
  resumirPagina,
  trasCursorInservible,
  trasPagina,
} from "@/lectura/recorrido";
import type { EstadoFuente, ResumenPagina } from "@/lectura/tipos";
import type { PublicacionX } from "@/x/esquema";
import { AHORA, AJUSTES, DIA, fuenteCon, hace } from "./apoyo/ajustes";

const pagina = (cambios: Partial<ResumenPagina> = {}): ResumenPagina => ({
  recibidas: 1,
  descartadas: 0,
  masNueva: null,
  siguiente: null,
  fin: "x_no_da_mas",
  todaFueraDeVentana: false,
  algunaFueraDeVentana: false,
  ilegible: false,
  ...cambios,
});
const sigue = (masNueva: string | null, cursor = "c1", cambios: Partial<ResumenPagina> = {}) =>
  pagina({ masNueva, siguiente: cursor, fin: "sigue", ...cambios });

const iniciar = (e: EstadoFuente, ahora = AHORA) => iniciarOReanudar(e, ahora, AJUSTES);
const tras = (e: EstadoFuente, p: ResumenPagina) => trasPagina(e, p, AJUSTES);
const conMarca = (marca: string, fuente: "menciones" | "propias" = "menciones") =>
  fuenteCon(fuente, { marca, marcaEn: hace(300_000) });

describe("iniciarOReanudar", () => {
  test("el estado inicial no tiene nada", () => {
    expect(estadoInicial("menciones")).toEqual(fuenteCon("menciones"));
  });

  test("primera lectura de menciones: desde el inicio de la ventana, página grande", () => {
    const e = iniciar(fuenteCon("menciones"));
    expect(e.recorrido).toEqual({
      desde: { tipo: "fecha", fecha: hace(7 * DIA) },
      porPagina: AJUSTES.porPaginaHistoria,
      cursor: null,
      candidata: null,
      recibidas: 0,
      iniciadoEn: AHORA,
    });
    expect(e.posibleHueco).toBe(false);
  });

  test("primera lectura de propias: toda la historia", () => {
    const desde = iniciar(fuenteCon("propias")).recorrido?.desde;
    expect(desde).toEqual({ tipo: "fecha", fecha: new Date("2010-11-06T00:00:00.000Z") });
  });

  test("con marca: desde su id, página de 20", () => {
    expect(iniciar(conMarca("50")).recorrido).toMatchObject({ desde: { tipo: "id", id: "50" }, porPagina: 20 });
  });

  test("con un recorrido a medias lo deja como está", () => {
    const e = tras(iniciar(conMarca("50")), sigue("60"));
    expect(iniciar(e, new Date(AHORA.getTime() + DIA))).toEqual(e);
  });

  test("menciones con marca más vieja que la ventana: por fecha y con hueco", () => {
    const vieja = fuenteCon("menciones", { marca: "50", marcaEn: hace(7 * DIA + 1) });
    const e = iniciar(vieja);
    expect(e.recorrido?.desde).toEqual({ tipo: "fecha", fecha: hace(7 * DIA) });
    expect([e.posibleHueco, e.marca]).toEqual([true, "50"]);
    expect(iniciar({ ...vieja, marcaEn: hace(7 * DIA) }).posibleHueco).toBe(false);
  });

  test("las propias no tienen ventana", () => {
    const e = iniciar(fuenteCon("propias", { marca: "50", marcaEn: hace(90 * DIA) }));
    expect([e.recorrido?.desde, e.posibleHueco]).toEqual([{ tipo: "id", id: "50" }, false]);
  });

  test("no toca el estado recibido", () => {
    const e = Object.freeze(conMarca("50"));
    expect(iniciar(e)).not.toBe(e);
    expect(e.recorrido).toBeNull();
  });
});

describe("opcionesDe", () => {
  test("desde un id y con cursor", () => {
    const e = tras(iniciar(conMarca("50")), sigue("60", "abc"));
    expect(opcionesDe(e.recorrido!)).toEqual({ desdeId: "50", cursor: "abc", porPagina: 20 });
  });

  test("desde una fecha y sin cursor", () => {
    const opciones = opcionesDe(iniciar(fuenteCon("menciones")).recorrido!);
    expect(opciones).toEqual({ desdeFecha: hace(7 * DIA), porPagina: AJUSTES.porPaginaHistoria });
  });
});

describe("trasPagina: la marca", () => {
  test("no avanza hasta terminar; la candidata es la de la primera página", () => {
    const uno = tras(iniciar(conMarca("50")), sigue("90", "a"));
    expect([uno.marca, uno.recorrido?.candidata, uno.recorrido?.cursor]).toEqual(["50", "90", "a"]);
    const dos = tras(uno, sigue("70", "b"));
    expect([dos.marca, dos.recorrido?.candidata, dos.recorrido?.recibidas]).toEqual(["50", "90", 2]);
    const fin = tras(dos, pagina({ masNueva: "60" }));
    expect([fin.marca, fin.recorrido]).toEqual(["90", null]);
    expect(fin.marcaEn).toEqual(AHORA);
  });

  test.each([
    ["999", "1000", "1000"],
    ["1000", "999", "1000"],
    ["9007199254740992", "9007199254740993", "9007199254740993"],
    ["50", "50", "50"],
  ])("marca %s y candidata %s dejan %s: se comparan como números y no retrocede", (marca, nueva, queda) => {
    expect(tras(iniciar(conMarca(marca)), pagina({ masNueva: nueva })).marca).toBe(queda);
  });

  test("sin nada nuevo la marca se queda, y consta que está al día", () => {
    const e = tras(iniciar(conMarca("50")), pagina({ recibidas: 0 }));
    expect([e.marca, e.marcaEn, e.recorrido]).toEqual(["50", AHORA, null]);
  });

  test("una cuenta callada más que la ventana no finge un hueco", () => {
    let e = conMarca("50");
    for (let dia = 0; dia <= 10; dia += 1) {
      const ahora = new Date(AHORA.getTime() + dia * DIA);
      e = tras(iniciar(e, ahora), pagina({ recibidas: 0 }));
    }
    expect(e.posibleHueco).toBe(false);
  });

  test("primera página vacía con next_token: la candidata sale de la siguiente", () => {
    const uno = tras(iniciar(conMarca("50")), sigue(null, "a", { recibidas: 0 }));
    expect([uno.marca, uno.recorrido?.candidata, uno.recorrido?.cursor]).toEqual(["50", null, "a"]);
    expect(tras(uno, pagina({ masNueva: "80" })).marca).toBe("80");
  });

  test("descartada al frente: la marca la salta", () => {
    expect(tras(iniciar(conMarca("50")), pagina({ masNueva: "99", descartadas: 1 }))).toMatchObject({
      marca: "99",
      descartadas: 1,
    });
  });

  test("las descartadas se acumulan", () => {
    const uno = tras(iniciar(conMarca("50")), sigue("90", "a", { descartadas: 2 }));
    expect(tras(uno, pagina({ descartadas: 1 })).descartadas).toBe(3);
  });

  test("el tope de páginas conserva el cursor", () => {
    const e = tras(iniciar(conMarca("50")), pagina({ masNueva: "90", siguiente: "z", fin: "tope_de_paginas" }));
    expect([e.marca, e.recorrido?.cursor, e.recorrido?.candidata]).toEqual(["50", "z", "90"]);
  });

  test("toda la página fuera de la ventana cierra el recorrido", () => {
    const e = tras(iniciar(conMarca("50")), sigue("90", "a", { todaFueraDeVentana: true }));
    expect([e.marca, e.recorrido]).toEqual(["90", null]);
  });

  test("terminar pone las vueltas en cero", () => {
    expect(tras(iniciar({ ...conMarca("50"), vueltas: 2 }), pagina()).vueltas).toBe(0);
  });

  test("sin recorrido en curso falla", () => {
    expect(() => tras(conMarca("50"), pagina())).toThrow(/recorrido/);
  });
});

describe("trasPagina: hueco de menciones y primera lectura", () => {
  test.each([
    [799, false],
    [800, true],
  ])("%i menciones en un recorrido: hueco %s", (recibidas, hueco) => {
    const uno = tras(iniciar(conMarca("50")), sigue("90", "a", { recibidas: recibidas - 1 }));
    expect(tras(uno, pagina()).posibleHueco).toBe(hueco);
  });

  test("800 propias no son hueco", () => {
    expect(tras(iniciar(conMarca("50", "propias")), pagina({ recibidas: 800 })).posibleHueco).toBe(false);
  });

  test("la historia se corta al llegar al máximo y queda parcial", () => {
    const uno = tras(iniciar(fuenteCon("propias")), sigue("90", "a", { recibidas: 999 }));
    expect([uno.marca, uno.historiaParcial]).toEqual([null, false]);
    const fin = tras(uno, sigue("70", "b"));
    expect([fin.marca, fin.recorrido, fin.historiaParcial]).toEqual(["90", null, true]);
  });

  test("si X no tiene más justo en el máximo, no es parcial", () => {
    expect(tras(iniciar(fuenteCon("propias")), pagina({ recibidas: 1_000 })).historiaParcial).toBe(false);
  });

  test.each<[string, EstadoFuente]>([
    ["propias ya con marca", conMarca("50", "propias")],
    ["menciones sin marca", fuenteCon("menciones")],
  ])("el máximo de historia no corta las %s", (_caso, estado) => {
    const e = tras(iniciar(estado), sigue("90", "a", { recibidas: 1_000 }));
    expect(e.recorrido?.cursor).toBe("a");
  });
});

describe("sondeo", () => {
  test("pide 5 desde la marca, sin cursor, aunque haya un recorrido a medias", () => {
    const e = tras(iniciar(conMarca("50")), sigue("90", "a"));
    expect(iniciarSondeo(e, AHORA, AJUSTES)).toMatchObject({ desde: { tipo: "id", id: "50" }, porPagina: 5, cursor: null });
  });

  test.each<[string, ResumenPagina]>([
    ["terminada", pagina({ masNueva: "99" })],
    ["que sigue", sigue("99", "otro", { descartadas: 1 })],
  ])("una página %s no mueve marca, cursor ni nada", (_caso, p) => {
    const e = tras(iniciar(conMarca("50")), sigue("90", "a"));
    expect(trasPagina(e, p, AJUSTES, "sondeo")).toEqual(e);
    const sin = conMarca("50");
    expect(trasPagina(sin, p, AJUSTES, "sondeo")).toEqual(sin);
  });
});

describe("cursor inservible", () => {
  test("se tira, se vuelve a la marca y cuenta una vuelta", () => {
    const e = trasCursorInservible(tras(iniciar(conMarca("50")), sigue("90", "a")));
    expect([e.marca, e.recorrido, e.vueltas]).toEqual(["50", null, 1]);
    expect(iniciar(e).recorrido).toMatchObject({ desde: { tipo: "id", id: "50" }, cursor: null, candidata: null });
  });

  test("tres vueltas seguidas cuentan como falla", () => {
    let e = conMarca("50");
    const fallas: boolean[] = [];
    for (let i = 0; i < 3; i += 1) {
      e = trasCursorInservible(tras(iniciar(e), sigue("90", "a")));
      fallas.push(cuentaComoFalla(e, AJUSTES));
    }
    expect(fallas).toEqual([false, false, true]);
  });

  test("en la historia conserva lo ya recibido: el máximo no se renueva", () => {
    const e = trasCursorInservible(tras(iniciar(fuenteCon("propias")), sigue("90", "a", { recibidas: 600 })));
    const otra = iniciar(e);
    expect(otra.recorrido).toMatchObject({ cursor: null, candidata: null, recibidas: 600 });
    expect(tras(otra, sigue("95", "b", { recibidas: 400 }))).toMatchObject({ recorrido: null, historiaParcial: true });
  });
});

describe("resumirPagina", () => {
  const una = (creadaEn: Date) => ({ creadaEn }) as PublicacionX;
  const leida = (publicaciones: PublicacionX[], descartadas = 0) => ({
    publicaciones,
    descartadas,
    erroresParciales: 0,
    masNueva: "9",
    idsFuturos: 0,
    siguiente: "a",
    fin: "sigue" as const,
  });

  test("cuenta todo lo entregado", () => {
    expect(resumirPagina(leida([una(AHORA)], 2), "menciones", AHORA, AJUSTES)).toEqual({
      recibidas: 3,
      descartadas: 2,
      masNueva: "9",
      siguiente: "a",
      fin: "sigue",
      todaFueraDeVentana: false,
      algunaFueraDeVentana: false,
      ilegible: false,
    });
  });

  test.each<[string, "menciones" | "propias", Date[], boolean]>([
    ["todas viejas", "menciones", [hace(8 * DIA), hace(9 * DIA)], true],
    ["una vigente", "menciones", [hace(7 * DIA), hace(9 * DIA)], false],
    ["vacía", "menciones", [], false],
    ["propias viejas", "propias", [hace(90 * DIA)], false],
  ])("fuera de ventana con %s (%s)", (_caso, fuente, fechas, fuera) => {
    expect(resumirPagina(leida(fechas.map(una)), fuente, AHORA, AJUSTES).todaFueraDeVentana).toBe(fuera);
  });
});
