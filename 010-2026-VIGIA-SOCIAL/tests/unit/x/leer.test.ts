import { describe, expect, test } from "vitest";
import { ErrorXCancelado, ErrorXConfiguracion, ErrorXRespuestaInvalida } from "@/x/errores";
import {
  conversacion,
  leerPerfilDe,
  menciones,
  publicacionesPropias,
  quienEntro,
  type OpcionesLectura,
} from "@/x/leer";
import type { Lector } from "@/x/lectura";
import { hoja, montarLector, recoger, usuario, type Montaje } from "./apoyo/leer-montaje";

const LECTORES = {
  propias: (l: Lector, id: string, o?: OpcionesLectura) => publicacionesPropias(l, id, o),
  menciones: (l: Lector, id: string, o?: OpcionesLectura) => menciones(l, id, o),
  reciente: (l: Lector, id: string, o?: OpcionesLectura) => conversacion(l, id, "reciente", "menciones", o),
  completa: (l: Lector, id: string, o?: OpcionesLectura) => conversacion(l, id, "completa", "menciones", o),
};
type Nombre = keyof typeof LECTORES;
const NOMBRES = Object.keys(LECTORES) as Nombre[];

/** Lee una sola página y devuelve el montaje para mirar qué salió. */
async function una(nombre: Nombre, o?: OpcionesLectura, m: Montaje = {}) {
  const x = montarLector([hoja(["1", "2"])], { cuentaPropia: { id: "7" }, ...m });
  const [pagina] = await recoger(LECTORES[nombre](x.lector, "7", o));
  return { ...x, pagina: pagina! };
}

async function noSale(nombre: Nombre, id: string, o?: OpcionesLectura) {
  // La cuenta coincide: lo que falla es el argumento, no la comprobación de cuenta propia.
  const x = montarLector([], { cuentaPropia: { id } });
  await expect(LECTORES[nombre](x.lector, id, o).next()).rejects.toThrow(ErrorXConfiguracion);
  expect([x.apuntes, x.peticiones]).toEqual([[], []]);
}

describe("quienEntro y leerPerfilDe", () => {
  test("quienEntro pide la cuenta propia y paga un usuario", async () => {
    const datos = { ...usuario, public_metrics: { followers_count: 12 } };
    const x = montarLector([{ cuerpo: { data: datos } }]);
    await expect(quienEntro(x.lector)).resolves.toEqual({
      id: "200",
      usuario: "cuenta_ejemplo",
      nombre: "Cuenta de Ejemplo",
      seguidores: 12,
    });
    expect(x.rutas()).toEqual(["/2/users/me"]);
    expect(x.consulta()).toEqual({ "user.fields": "public_metrics" });
    expect(x.apuntes).toEqual([{ peorCaso: 10_000, clase: "propio", estado: "confirmada", costo: 10_000 }]);
  });

  test("leerPerfilDe pide el perfil del id y paga un usuario", async () => {
    const x = montarLector([{ cuerpo: { data: usuario } }]);
    await expect(leerPerfilDe(x.lector, "200", "propio")).resolves.toMatchObject({ id: "200", foto: null, abiertaEn: null });
    expect(x.rutas()).toEqual(["/2/users/200"]);
    expect(x.consulta()).toEqual({ "user.fields": "username,name,profile_image_url,created_at" });
    expect(x.apuntes).toEqual([{ peorCaso: 10_000, clase: "propio", estado: "confirmada", costo: 10_000 }]);
  });

  test("leerPerfilDe rechaza un perfil que no es el pedido", async () => {
    const x = montarLector([{ cuerpo: { data: usuario } }]);
    await expect(leerPerfilDe(x.lector, "201", "propio")).rejects.toThrow(ErrorXRespuestaInvalida);
    expect(x.resumen()).toEqual([10_000]);
  });

  test.each<[string, (l: Lector) => Promise<unknown>]>([
    ["quienEntro", (l) => quienEntro(l)],
    ["leerPerfilDe", (l) => leerPerfilDe(l, "200", "propio")],
  ])("%s: una respuesta que no sirve es inválida", async (_nombre, leer) => {
    const x = montarLector([{ cuerpo: { errors: [{ title: "no está" }] } }]);
    await expect(leer(x.lector)).rejects.toThrow(ErrorXRespuestaInvalida);
    // No dice cuánto entregó: se da por gastado lo reservado, nunca cero.
    expect(x.resumen()).toEqual(["dudosa:10000"]);
  });

  test("el id más grande que X puede dar se admite", async () => {
    const id = "9223372036854775807";
    const x = montarLector([{ cuerpo: { data: { ...usuario, id } } }]);
    await expect(leerPerfilDe(x.lector, id, "propio")).resolves.toMatchObject({ id });
  });

  test.each(["", "abc", "me", "1/tweets", "../me", "1".repeat(20)])("leerPerfilDe con id %j no reserva", async (id) => {
    const x = montarLector([]);
    await expect(leerPerfilDe(x.lector, id, "propio")).rejects.toThrow(ErrorXConfiguracion);
    expect([x.apuntes, x.peticiones]).toEqual([[], []]);
  });

  test("la señal cancelada no deja salir nada", async () => {
    const x = montarLector([]);
    await expect(quienEntro(x.lector, AbortSignal.abort())).rejects.toThrow(ErrorXCancelado);
    await expect(leerPerfilDe(x.lector, "200", "propio", AbortSignal.abort())).rejects.toThrow(ErrorXCancelado);
    expect([x.apuntes, x.peticiones]).toEqual([[], []]);
  });
});

describe("lectores de publicaciones: petición", () => {
  test.each<[Nombre, string, string | undefined]>([
    ["propias", "/2/users/7/tweets", undefined],
    ["menciones", "/2/users/7/mentions", undefined],
    ["reciente", "/2/tweets/search/recent", "conversation_id:7"],
    ["completa", "/2/tweets/search/all", "conversation_id:7"],
  ])("%s: ruta, consulta y omisiones", async (nombre, ruta, query) => {
    const sin = await una(nombre);
    expect(sin.rutas()).toEqual([ruta]);
    expect(sin.consulta()).toMatchObject({ max_results: "100" });
    expect(sin.consulta().query).toBe(query);
    expect(sin.consulta()).not.toHaveProperty("since_id");
    expect(sin.consulta()).not.toHaveProperty("pagination_token");
    const con = await una(nombre, Object.freeze({ desdeId: "5", cursor: "abc", porPagina: 20 }));
    expect(con.consulta()).toMatchObject({ since_id: "5", pagination_token: "abc", max_results: "20" });
  });

  test.each<[Nombre, number, number]>([
    ["propias", 5, 100],
    ["menciones", 5, 100],
    ["reciente", 10, 100],
    ["completa", 10, 500],
  ])("%s admite porPagina de %i a %i", async (nombre, minimo, maximo) => {
    for (const porPagina of [minimo, maximo]) {
      expect((await una(nombre, { porPagina })).consulta().max_results).toBe(String(porPagina));
    }
    for (const porPagina of [minimo - 1, maximo + 1, minimo + 0.5, Number.NaN]) {
      await noSale(nombre, "7", { porPagina });
    }
  });

  test.each<[string, string, OpcionesLectura?]>([
    ["id vacío", ""],
    ["id con letras", "7a"],
    ["id que escapa de la ruta", "7/likes"],
    ["id de 20 dígitos", "1".repeat(20)],
    ["desdeId vacío", "7", { desdeId: "" }],
    ["desdeId con letras", "7", { desdeId: "x" }],
    ["cursor vacío", "7", { cursor: "" }],
    ["tope cero", "7", { topePaginas: 0 }],
    ["tope decimal", "7", { topePaginas: 1.5 }],
    ["tope infinito", "7", { topePaginas: Number.POSITIVE_INFINITY }],
  ])("%s: ni reserva ni envío", async (_nombre, id, o) => {
    for (const nombre of NOMBRES) await noSale(nombre, id, o);
  });

  test.each([
    ["sin cuenta", undefined],
    ["con otra cuenta", { id: "8", esDuenoDeLaApp: true }],
  ])("propias %s: ni reserva ni envío", async (_nombre, cuentaPropia) => {
    const x = montarLector([], { cuentaPropia });
    await expect(publicacionesPropias(x.lector, "7").next()).rejects.toThrow(ErrorXConfiguracion);
    expect([x.apuntes, x.peticiones]).toEqual([[], []]);
  });

  test("un cursor de 2.048 caracteres vale y uno de 2.049 no", async () => {
    expect((await una("menciones", { cursor: "c".repeat(2_048) })).rutas()).toHaveLength(1);
    for (const nombre of NOMBRES) await noSale(nombre, "7", { cursor: "c".repeat(2_049) });
  });

  test.each(NOMBRES)("%s: crear el lector no reserva ni envía", (nombre) => {
    const x = montarLector([]);
    LECTORES[nombre](x.lector, "7");
    expect([x.apuntes, x.peticiones]).toEqual([[], []]);
  });
});

describe("lectores de publicaciones: campos pedidos", () => {
  test.each(NOMBRES)("%s: las cifras solo en las propias", async (nombre) => {
    const x = await una(nombre);
    const propias = nombre === "propias";
    expect(x.consulta()["tweet.fields"]!.split(",").includes("public_metrics")).toBe(propias);
    const cifras = { vistas: 5, meGusta: 4, reposts: 3, citas: 2, respuestas: 1 };
    expect(x.pagina.publicaciones[0]?.cifras).toEqual(propias ? cifras : null);
  });

  test.each(NOMBRES)("%s: los autores solo con conAutor", async (nombre) => {
    const sin = await una(nombre);
    expect(sin.consulta()).not.toHaveProperty("expansions");
    expect(sin.consulta()).not.toHaveProperty(["user.fields"]);
    const con = await una(nombre, { conAutor: true });
    expect(con.consulta()).toMatchObject({ expansions: "author_id" });
    expect(con.consulta()).toHaveProperty(["user.fields"]);
  });

  test("con el juego «post» author_id se expande siempre", async () => {
    const x = await una("menciones", {}, { ajustes: { nombres: "post" } });
    expect(x.consulta()).toMatchObject({ expansions: "author_id" });
    expect(x.consulta()).toHaveProperty(["post.fields"]);
    expect(x.consulta()).not.toHaveProperty(["user.fields"]);
  });
});

describe("lectores de publicaciones: gasto", () => {
  const dueno = { cuentaPropia: { id: "7", esDuenoDeLaApp: true } };

  test.each<[string, Nombre, OpcionesLectura, Montaje, number]>([
    ["sin autores", "propias", {}, {}, 100 * 5_000],
    ["con autores", "menciones", { conAutor: true }, {}, 100 * 15_000],
    ["juego post", "reciente", {}, { ajustes: { nombres: "post" } }, 100 * 15_000],
    ["página de 500", "completa", { porPagina: 500 }, {}, 500 * 5_000],
    ["propias del dueño", "propias", { porPagina: 10 }, dueno, 10 * 1_000],
    ["menciones del dueño", "menciones", { porPagina: 10 }, dueno, 10 * 1_000],
    ["búsqueda del dueño", "reciente", { porPagina: 10 }, dueno, 10 * 5_000],
  ])("peor caso %s", async (_nombre, nombre, o, m, peorCaso) => {
    const x = await una(nombre, o, m);
    expect(x.apuntes[0]?.peorCaso).toBe(peorCaso);
  });

  test("sin conAutor el autor es nulo aunque X mande usuarios, y se cobran", async () => {
    const x = montarLector([hoja(["1"], undefined, { includes: { users: [usuario] } })]);
    const [pagina] = await recoger(menciones(x.lector, "7"));
    expect(pagina?.publicaciones[0]?.autor).toBeNull();
    expect(x.resumen()).toEqual([5_000 + 10_000]);
  });

  test("cobra lo recibido en crudo, aunque se descarte", async () => {
    const cuerpo = { data: [{ id: "roto" }, { id: "1" }], includes: { users: [usuario] }, meta: {} };
    const x = montarLector([{ cuerpo }]);
    const [pagina] = await recoger(menciones(x.lector, "7"));
    expect(pagina).toMatchObject({ publicaciones: [], descartadas: 2 });
    expect(x.resumen()).toEqual([2 * 5_000 + 10_000]);
  });

  test("si X entrega más de lo pedido, la página es inválida y se confirma el real", async () => {
    const x = montarLector([hoja(["1", "2", "3", "4", "5", "6"])]);
    await expect(recoger(menciones(x.lector, "7", { porPagina: 5 }))).rejects.toThrow(ErrorXRespuestaInvalida);
    expect(x.apuntes).toEqual([{ peorCaso: 25_000, clase: "menciones", estado: "confirmada", costo: 30_000 }]);
  });
});

describe("quienEntro con los ajustes de quien llama", () => {
  test("usa la tarifa de usuario cambiada para reservar y cobrar", async () => {
    const x = montarLector([{ cuerpo: { data: usuario } }], { ajustes: { tarifaUsuarioMicroUsd: 7 } });
    await quienEntro(x.lector);
    expect(x.apuntes).toEqual([{ peorCaso: 7, clase: "propio", estado: "confirmada", costo: 7 }]);
  });
});
