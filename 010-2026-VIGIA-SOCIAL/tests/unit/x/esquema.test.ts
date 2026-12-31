import { describe, expect, it } from "vitest";
import {
  contarRecibidos,
  leerCuenta,
  leerPagina,
  leerPerfil,
  parametrosDeCampos,
  parametrosDeCuenta,
  parametrosDePerfil,
} from "@/x/esquema";

const usuario = {
  id: "200",
  username: "cuenta_ejemplo",
  name: "Cuenta de Ejemplo",
  profile_image_url: "https://img.ejemplo.invalid/foto.png",
  created_at: "2020-01-02T03:04:05.000Z",
};
const base = {
  id: "100",
  author_id: "200",
  conversation_id: "90",
  created_at: "2026-01-01T10:00:00.000Z",
  text: "texto inventado",
};
const pagina = (data: unknown, resto: Record<string, unknown> = {}) => ({
  data,
  includes: { users: [usuario] },
  meta: { result_count: 1 },
  ...resto,
});

const sinCifras = { conCifras: false, conAutor: true };
function leer(cuerpo: unknown, opciones = sinCifras) {
  const resultado = leerPagina(cuerpo, { ...opciones, ahora: new Date("2030-01-02T00:00:00Z") });
  if (!resultado.valida) throw new Error("se esperaba una página válida");
  return resultado;
}
const una = (extra: Record<string, unknown> = {}) => leer(pagina([{ ...base, ...extra }])).publicaciones[0];

describe("leerPagina: publicaciones", () => {
  it("convierte una publicación en datos propios", () => {
    expect(leer(pagina([base]))).toEqual({
      valida: true,
      descartadas: 0,
      erroresParciales: 0,
      masNueva: "100",
      idsFuturos: 0,
      siguienteToken: null,
      publicaciones: [
        {
          id: "100",
          autorId: "200",
          autor: {
            id: "200",
            usuario: "cuenta_ejemplo",
            nombre: "Cuenta de Ejemplo",
            foto: "https://img.ejemplo.invalid/foto.png",
            abiertaEn: new Date("2020-01-02T03:04:05.000Z"),
          },
          conversacionId: "90",
          creadaEn: new Date("2026-01-01T10:00:00.000Z"),
          tipo: "original",
          respondeA: null,
          texto: "texto inventado",
          textoSinDestinatarios: "texto inventado",
          destinatarios: [],
          cifras: null,
        },
      ],
    });
  });

  it("da el mismo resultado con los dos juegos de nombres y usa el texto largo", () => {
    const largo = { text: "@cuenta_ejemplo texto largo completo" };
    const referencias = [{ type: "replied_to", id: "80" }];
    const conTweet = una({ note_tweet: largo, referenced_tweets: referencias });
    const conPost = una({ note_post: largo, referenced_posts: referencias });
    expect(conPost).toEqual(conTweet);
    expect(conTweet).toMatchObject({
      texto: "@cuenta_ejemplo texto largo completo",
      textoSinDestinatarios: "texto largo completo",
      destinatarios: ["cuenta_ejemplo"],
      respondeA: "80",
    });
  });

  it.each([
    [[{ type: "replied_to", id: "80" }], "respuesta", "80"],
    [[{ type: "quoted", id: "70" }, { type: "replied_to", id: "80" }], "respuesta", "80"],
    [[{ type: "retweeted", id: "60" }], "republicacion", null],
    [[{ type: "quoted", id: "70" }], "cita", null],
    [[{ type: "replied_to", id: "no-es-id" }], "respuesta", null],
    [[{ type: "desconocida", id: "1" }, null, 3], "original", null],
    ["no es lista", "original", null],
  ])("clasifica las referencias %j como %s", (referencias, tipo, respondeA) => {
    expect(una({ referenced_tweets: referencias })).toMatchObject({ tipo, respondeA });
  });

  it("copia solo los campos listados y no toca __proto__", () => {
    const hostil = JSON.parse(
      `{"data":[{"id":"100","author_id":"200","created_at":"2026-01-01T10:00:00Z","text":"t","sorpresa":1,"__proto__":{"contaminado":true}}],
        "includes":{"users":[{"id":"200","username":"cuenta_ejemplo","name":"N","sorpresa":2,"__proto__":{"contaminado":true}}]},
        "meta":{"result_count":1}}`,
    );
    const copia = structuredClone(hostil);
    const [publicacion] = leer(hostil).publicaciones;
    expect(Object.keys(publicacion!).sort()).toEqual(
      ["autor", "autorId", "cifras", "conversacionId", "creadaEn", "destinatarios", "id", "respondeA", "texto", "textoSinDestinatarios", "tipo"],
    );
    expect(Object.keys(publicacion!.autor!).sort()).toEqual(["abiertaEn", "foto", "id", "nombre", "usuario"]);
    expect(({} as Record<string, unknown>).contaminado).toBeUndefined();
    expect(hostil).toEqual(copia);
  });

  it.each([
    ["id numérico", { id: 100 }],
    ["id de 20 dígitos", { id: "1".repeat(20) }],
    ["id vacío", { id: "" }],
    ["id con letras", { id: "12a" }],
    ["sin fecha", { created_at: undefined }],
    ["fecha que no es ISO", { created_at: "1" }],
    ["fecha sin zona", { created_at: "2026-01-01T10:00:00" }],
    ["fecha imposible", { created_at: "2026-99-99T10:00:00Z" }],
    ["sin texto", { text: undefined }],
    ["texto que no es cadena", { text: 5 }],
    ["sin autor", { author_id: undefined }],
  ])("descarta y cuenta: %s", (_caso, extra) => {
    const resultado = leer(pagina([{ ...base, ...extra }, base]));
    expect(resultado.publicaciones).toHaveLength(1);
    expect(resultado.descartadas).toBe(1);
  });

  it("descarta los elementos que no son objetos", () => {
    expect(leer(pagina([null, 1, "x", []])).descartadas).toBe(4);
  });

  it("acepta un id de 19 dígitos y deja nula una conversación inválida", () => {
    expect(una({ id: "9".repeat(18), conversation_id: 90 })).toMatchObject({
      id: "9".repeat(18),
      conversacionId: null,
    });
  });

  it("conserva la publicación si el autor no viene en includes", () => {
    for (const includes of [undefined, null, {}, { users: "x" }, { users: [null, { id: "200" }] }]) {
      expect(leer(pagina([base], { includes })).publicaciones[0]).toMatchObject({ autorId: "200", autor: null });
    }
  });

  it.each(["http://img.ejemplo.invalid/f.png", "data:image/png;base64,AAAA", "ftp://img.ejemplo.invalid/f.png", "javascript:alert(1)", "no es url", 7, undefined])(
    "deja foto nula si no es https: %j",
    (foto) => {
      const includes = { users: [{ ...usuario, profile_image_url: foto, created_at: "ayer" }] };
      expect(leer(pagina([base], { includes })).publicaciones[0]?.autor).toMatchObject({ foto: null, abiertaEn: null });
    },
  );
});

describe("leerPagina: forma de la página", () => {
  it.each([{ meta: { result_count: 0 } }, { meta: { next_token: "sigue" } }])(
    "sin data es página vacía válida: %j",
    (cuerpo) => {
      expect(leer(cuerpo).publicaciones).toEqual([]);
    },
  );

  it("devuelve el token siguiente y cuenta los errores parciales", () => {
    const cuerpo = pagina([base], { meta: { next_token: "abc" }, errors: [{ title: "x" }, { title: "y" }] });
    expect(leer(cuerpo)).toMatchObject({ siguienteToken: "abc", erroresParciales: 2 });
  });

  it.each([
    ["sin meta", { data: [] }],
    ["solo errores", { errors: [{ title: "x" }] }],
    ["next_token vacío", { data: [], meta: { next_token: "" } }],
    ["next_token numérico", { data: [], meta: { next_token: 5 } }],
    ["data objeto", { data: {}, meta: { result_count: 1 } }],
    ["data nula", { data: null, meta: { result_count: 0 } }],
    ["sin data ni cuenta cero", { meta: { result_count: 3 } }],
    ["null", null],
    ["lista", []],
    ["número", 7],
    ["cadena", "x"],
  ])("no es válida: %s", (_caso, cuerpo) => {
    expect(leerPagina(cuerpo, { ...sinCifras, ahora: new Date(0) })).toEqual({ valida: false });
  });
});

describe("leerPagina: autor y cursor", () => {
  it("sin pedir autor, es nulo aunque X mande usuarios", () => {
    const resultado = leer(pagina([base]), { conCifras: false, conAutor: false });
    expect(resultado.publicaciones[0]).toMatchObject({ autorId: "200", autor: null });
  });

  it("un next_token de 2.048 caracteres vale y uno de 2.049 no", () => {
    const conToken = (largo: number) => leerPagina({ data: [], meta: { next_token: "t".repeat(largo) } }, { ...sinCifras, ahora: new Date(0) });
    expect(conToken(2_048).valida).toBe(true);
    expect(conToken(2_049)).toEqual({ valida: false });
  });
});

describe("leerCuenta", () => {
  it("devuelve solo id, usuario y nombre", () => {
    expect(leerCuenta({ data: usuario })).toEqual({
      id: "200",
      usuario: "cuenta_ejemplo",
      nombre: "Cuenta de Ejemplo",
      seguidores: null,
    });
  });

  it("lee los seguidores de la cuenta propia y nada más de las métricas", () => {
    const data = { ...usuario, public_metrics: { followers_count: 0, following_count: 9 } };
    expect(leerCuenta({ data })).toEqual({ id: "200", usuario: "cuenta_ejemplo", nombre: "Cuenta de Ejemplo", seguidores: 0 });
  });

  it.each([-1, 1.5, "7", null])("deja nulos unos seguidores inválidos: %j", (valor) => {
    const data = { ...usuario, public_metrics: { followers_count: valor } };
    expect(leerCuenta({ data })?.seguidores).toBeNull();
  });

  it.each([
    null,
    [],
    7,
    "x",
    {},
    { data: [] },
    { data: { ...usuario, id: "x" } },
    { data: { ...usuario, username: "" } },
    { data: { ...usuario, name: 3 } },
  ])("devuelve null ante %j", (cuerpo) => {
    expect(leerCuenta(cuerpo)).toBeNull();
  });
});

describe("contarRecibidos", () => {
  it("cuenta en crudo data e includes, también lo que se descarta", () => {
    const cuerpo = {
      data: [base, null, { id: 1 }],
      includes: { users: [usuario, null], tweets: [{}], posts: [{}, {}] },
    };
    expect(contarRecibidos(cuerpo)).toEqual({ publicaciones: 6, usuarios: 2 });
  });

  it("cuenta como usuario la cuenta que llega en data", () => {
    expect(contarRecibidos({ data: usuario })).toEqual({ publicaciones: 0, usuarios: 1 });
  });

  it.each([null, undefined, [], 7, "x", {}, { data: null, includes: "x" }])("da cero ante %j", (cuerpo) => {
    expect(contarRecibidos(cuerpo)).toEqual({ publicaciones: 0, usuarios: 0 });
  });
});

describe("leerPagina: cifras", () => {
  const metricas = { impression_count: 0, like_count: 2, retweet_count: 3, quote_count: 4, reply_count: 5, bookmark_count: 9 };
  const cifras = { vistas: 0, meGusta: 2, reposts: 3, citas: 4, respuestas: 5 };
  const conMetricas = (public_metrics: unknown) =>
    leer(pagina([{ ...base, public_metrics }]), { conCifras: true, conAutor: true });

  it("las lee cuando se piden", () => {
    expect(conMetricas(metricas).publicaciones[0]?.cifras).toEqual(cifras);
  });

  it("acepta repost_count", () => {
    const { retweet_count, ...resto } = metricas;
    expect(conMetricas({ ...resto, repost_count: retweet_count }).publicaciones[0]?.cifras).toEqual(cifras);
  });

  it("las deja nulas si no se piden, aunque X las mande", () => {
    expect(leer(pagina([{ ...base, public_metrics: metricas }])).publicaciones[0]?.cifras).toBeNull();
  });

  it.each([
    ["no vienen", undefined],
    ["no son objeto", 7],
    ["falta una", { ...metricas, like_count: undefined }],
    ["faltan los reposts", { ...metricas, retweet_count: undefined }],
    ["negativa", { ...metricas, reply_count: -1 }],
    ["decimal", { ...metricas, quote_count: 1.5 }],
    ["cadena", { ...metricas, impression_count: "3" }],
  ])("cifras nulas y publicación conservada si %s", (_caso, valor) => {
    const resultado = conMetricas(valor);
    expect(resultado.descartadas).toBe(0);
    expect(resultado.publicaciones[0]?.cifras).toBeNull();
  });
});

describe("leerPerfil", () => {
  it("devuelve identidad, foto y apertura, sin seguidores, biografía ni ubicación", () => {
    const data = { ...usuario, description: "bio", location: "lugar", public_metrics: { followers_count: 9 } };
    expect(leerPerfil({ data })).toEqual({
      id: "200",
      usuario: "cuenta_ejemplo",
      nombre: "Cuenta de Ejemplo",
      foto: "https://img.ejemplo.invalid/foto.png",
      abiertaEn: new Date("2020-01-02T03:04:05.000Z"),
    });
  });

  it.each([null, 7, "x", [], {}, { data: [] }, { data: { id: "200" } }])("devuelve null ante %j", (cuerpo) => {
    expect(leerPerfil(cuerpo)).toBeNull();
  });
});

describe("parametros de usuario", () => {
  it("la cuenta propia pide solo las métricas además de lo que X da siempre", () => {
    expect(parametrosDeCuenta()).toEqual({ "user.fields": "public_metrics" });
  });

  it("un perfil ajeno no pide métricas, biografía ni ubicación", () => {
    expect(parametrosDePerfil()).toEqual({ "user.fields": "username,name,profile_image_url,created_at" });
  });
});

describe("parametrosDeCampos", () => {
  const delAutor = "username,name,profile_image_url,created_at";
  const nada = { conAutor: false, conCifras: false };
  const todo = { conAutor: true, conCifras: true };

  it("con los nombres tweet, sin autor no pide expansión y el id va como campo", () => {
    expect(parametrosDeCampos("tweet", nada)).toEqual({
      "tweet.fields": "created_at,conversation_id,note_tweet,referenced_tweets,author_id",
    });
  });

  it("con los nombres tweet pide autor y cifras solo si se quieren", () => {
    expect(parametrosDeCampos("tweet", todo)).toEqual({
      "tweet.fields": "created_at,conversation_id,note_tweet,referenced_tweets,author_id,public_metrics",
      expansions: "author_id",
      "user.fields": delAutor,
    });
  });

  it("con los nombres post pide siempre la expansión del autor, nunca las publicaciones referidas", () => {
    expect(parametrosDeCampos("post", nada)).toEqual({
      "post.fields": "created_at,conversation_id,note_post",
      expansions: "author_id",
    });
    expect(parametrosDeCampos("post", todo)).toEqual({
      "post.fields": "created_at,conversation_id,note_post,public_metrics",
      expansions: "author_id",
      "user.fields": delAutor,
    });
  });
});
