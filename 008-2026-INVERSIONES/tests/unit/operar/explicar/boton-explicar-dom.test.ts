// @vitest-environment jsdom
// El botón «Explicar con IA» de /operar en el navegador (frente C, C6). Solo lo monta el Simulador cuando el dueño lo puede
// usar, con los dos interruptores y con al menos un punto del después:
//  - POST /api/operar/explicar con la simulación mostrada y su huella (ocho claves), UN solo pedido aunque haga doble clic;
//  - `aria-disabled` (no `disabled`: el foco no se pierde) mientras espera; `role=status` y `aria-live=polite` SOLO en el
//    estado del pedido;
//  - sondeo del resultado (GET ?h=): EN_CURSO, EN_ESPERA, PUBLICADO, RECHAZADO, FALLIDO o SIN_RESULTADO;
//  - a los 60 s desde que está EN_CURSO se corta: «tardó más de 60 s» y la lista del paso 1, que siempre se ve;
//  - el resultado: h4 «Explicación con IA», hasta 4 párrafos, «Para revisar:» y un <ol>, con el aviso fijo; solo texto;
//  - los temporizadores se limpian al desmontar. Datos inventados.
import { act, createElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BotonExplicar, SONDEO_EXPLICAR_MS, TOPE_EXPLICAR_MS, TOPE_LECTURA_EXPLICAR_MS, TOPE_PEDIDO_EXPLICAR_MS } from "@/app/operar/BotonExplicar";
import { TEXTOS_EXPLICAR as T } from "@/app/operar/textos-simulador";
import { montar, texto, type Montaje } from "../../graficas/dom";
import { CUERPO_SIMULACION, PAQUETE } from "./apoyo.ficticio";

const HUELLA = "ab".repeat(32);
const HASH = PAQUETE.hash;
const AVISO = "Descripción informativa del portafolio simulado, con cifras calculadas por el sistema; no es una recomendación de compra ni de venta.";
const PUBLICADO = { estado: "PUBLICADO", frases: ["Primera frase con 45,13 %.", "Segunda frase.", "Tercera.", "Cuarta."], revisar: ["El peso de la especie", "La concentración"], aviso: AVISO, generadoEn: "2027-03-17T15:04:00.000Z" };

let m: Montaje;
let respuestaPost: { estado: number; cuerpo: unknown } | "red";
let secuencia: unknown[];
let ultimaGet: unknown;
const llamadas: { url: string; init: RequestInit }[] = [];
const servidorFalso = async (url: string, init: RequestInit = {}): Promise<Response> => {
  llamadas.push({ url, init });
  if ((init.method ?? "GET") === "POST") {
    if (respuestaPost === "red") throw new TypeError("red caída 4613");
    return new Response(JSON.stringify(respuestaPost.cuerpo), { status: respuestaPost.estado });
  }
  const siguiente = secuencia.length > 0 ? secuencia.shift() : ultimaGet;
  ultimaGet = siguiente;
  if (siguiente === "red") throw new TypeError("red caída 4613");
  return new Response(JSON.stringify(siguiente), { status: 200 });
};
const fetchFalso = vi.fn(servidorFalso);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"] });
  respuestaPost = { estado: 202, cuerpo: { estado: "ACEPTADO", lugar: "EN_CURSO", hash: HASH } };
  secuencia = [];
  ultimaGet = { estado: "EN_CURSO" };
  llamadas.length = 0;
  fetchFalso.mockReset();
  fetchFalso.mockImplementation(servidorFalso);
  vi.stubGlobal("fetch", fetchFalso);
  m = montar();
});
afterEach(() => {
  m.desmontar();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const boton = () => m.contenedor.querySelector<HTMLButtonElement>("button.op-explicar-boton")!;
const estado = () => m.contenedor.querySelector<HTMLElement>(".op-explicar-estado")!;
const mensaje = () => texto(estado());
const deshabilitado = () => boton().getAttribute("aria-disabled") === "true";
const posts = () => llamadas.filter((l) => l.init.method === "POST");
const gets = () => llamadas.filter((l) => (l.init.method ?? "GET") === "GET");
// Los relojes son falsos, pero la lectura del cuerpo de una Response usa macrotareas reales: se dejan pasar antes y después.
const macrotarea = () => new Promise<void>((r) => setImmediate(r));
const asentar = async (ms = 50) => { await act(async () => { await macrotarea(); await vi.advanceTimersByTimeAsync(ms); await macrotarea(); await macrotarea(); }); };
async function montarBoton(): Promise<void> {
  await m.pintar(createElement(BotonExplicar, { cuerpo: CUERPO_SIMULACION, huellaCambios: HUELLA }));
  await asentar();
}
async function clic(): Promise<void> {
  await act(async () => { boton().click(); });
  await asentar();
}

describe("al cargar", () => {
  it("el botón con su texto, libre, y nada que decir; no pide ni lee nada hasta el clic", async () => {
    await montarBoton();
    expect(texto(boton())).toBe("Explicar con IA");
    expect(boton().type).toBe("button");
    expect(deshabilitado()).toBe(false);
    expect(mensaje()).toBe("");
    expect(llamadas).toHaveLength(0);
  });

  it("`role=status` y `aria-live=polite` están SOLO en el estado del pedido: una sola región viva", async () => {
    await montarBoton();
    expect(estado().getAttribute("role")).toBe("status");
    expect(estado().getAttribute("aria-live")).toBe("polite");
    expect(m.contenedor.querySelectorAll("[aria-live], [role=status], [role=alert]")).toHaveLength(1);
    // B-1 (react): el botón no apunta a la región viva (se anunciaría dos veces).
    expect(boton().hasAttribute("aria-describedby")).toBe(false);
  });
});

describe("el pedido", () => {
  it("POST /api/operar/explicar con la simulación mostrada y la huella: exactamente ocho claves, y nada más", async () => {
    await montarBoton();
    await clic();
    expect(posts()).toHaveLength(1);
    expect(posts()[0]!.url).toBe("/api/operar/explicar");
    expect((posts()[0]!.init.headers as Record<string, string>)["content-type"]).toBe("application/json");
    expect(JSON.parse(String(posts()[0]!.init.body))).toEqual({ ...CUERPO_SIMULACION, huellaCambios: HUELLA });
    expect(Object.keys(JSON.parse(String(posts()[0]!.init.body)))).toHaveLength(8);
  });

  it("mientras espera: aria-disabled (el foco no se pierde) y «La IA está describiendo…»", async () => {
    await montarBoton();
    boton().focus();
    await clic();
    expect(deshabilitado()).toBe(true);
    expect(boton().hasAttribute("disabled")).toBe(false);
    expect(document.activeElement).toBe(boton());
    expect(mensaje()).toBe(T.EN_CURSO);
  });

  it("un doble clic manda un solo pedido", async () => {
    await montarBoton();
    await act(async () => { boton().click(); boton().click(); });
    await asentar();
    await act(async () => { boton().click(); });
    await asentar();
    expect(posts()).toHaveLength(1);
  });

  it("EN_ESPERA: lo dice con su texto", async () => {
    respuestaPost = { estado: 202, cuerpo: { estado: "ACEPTADO", lugar: "EN_ESPERA", hash: HASH } };
    ultimaGet = { estado: "EN_ESPERA" };
    await montarBoton();
    await clic();
    expect(mensaje()).toBe(T.EN_ESPERA);
    expect(deshabilitado()).toBe(true);
  });

  it("el hash que devuelve el servicio es el que se sondea: GET /api/operar/explicar?h=<hash> cada SONDEO_EXPLICAR_MS", async () => {
    await montarBoton();
    await clic();
    expect(gets()).toHaveLength(0);
    await asentar(SONDEO_EXPLICAR_MS);
    expect(gets().map((g) => g.url)).toEqual([`/api/operar/explicar?h=${HASH}`]);
    await asentar(SONDEO_EXPLICAR_MS);
    expect(gets()).toHaveLength(2);
    expect(SONDEO_EXPLICAR_MS).toBe(3000);
    expect(TOPE_EXPLICAR_MS).toBe(60_000);
  });

  it("un 202 con un hash que no es sha256 se descarta: no se sondea nada", async () => {
    respuestaPost = { estado: 202, cuerpo: { estado: "ACEPTADO", lugar: "EN_CURSO", hash: "xyz" } };
    await montarBoton();
    await clic();
    await asentar(SONDEO_EXPLICAR_MS * 3);
    expect(gets()).toHaveLength(0);
    expect(mensaje()).toBe(T.ERROR);
    expect(deshabilitado()).toBe(false);
  });
});

describe("el resultado", () => {
  it("PUBLICADO: h4 «Explicación con IA», los párrafos, «Para revisar:» con un <ol> y el aviso fijo; el botón queda libre", async () => {
    secuencia = [{ estado: "EN_CURSO" }, PUBLICADO];
    await montarBoton();
    await clic();
    await asentar(SONDEO_EXPLICAR_MS);
    expect(m.contenedor.querySelector(".op-explicacion")).toBeNull();
    await asentar(SONDEO_EXPLICAR_MS);
    const caja = m.contenedor.querySelector(".op-explicacion")!;
    expect(texto(caja.querySelector("h4"))).toBe("Explicación con IA");
    expect([...caja.querySelectorAll("p.op-explicacion-frase")].map((p) => texto(p))).toEqual(PUBLICADO.frases);
    expect(texto(caja.querySelector(".op-explicacion-revisar"))).toBe("Para revisar:");
    const lista = caja.querySelector("ol")!;
    expect([...lista.querySelectorAll("li")].map((li) => texto(li))).toEqual(PUBLICADO.revisar);
    expect(lista.getAttribute("aria-labelledby")).toBe(caja.querySelector(".op-explicacion-revisar")!.id);
    expect(texto(caja.querySelector(".op-explicacion-aviso"))).toBe(AVISO);
    expect(mensaje()).toBe(T.LISTA);
    expect(deshabilitado()).toBe(false);
    expect(gets()).toHaveLength(2);
    await asentar(SONDEO_EXPLICAR_MS * 3);
    expect(gets()).toHaveLength(2);
  });

  it("la explicación no está dentro de la región viva (solo el estado del pedido se anuncia)", async () => {
    secuencia = [PUBLICADO];
    await montarBoton();
    await clic();
    await asentar(SONDEO_EXPLICAR_MS);
    expect(estado().querySelector(".op-explicacion")).toBeNull();
    expect(m.contenedor.querySelectorAll("[aria-live]")).toHaveLength(1);
  });

  it("hasta 4 párrafos y 2 ítems, aunque lleguen más (el validador ya lo exige; la pantalla no depende de eso)", async () => {
    secuencia = [{ ...PUBLICADO, frases: ["a.", "b.", "c.", "d.", "e."], revisar: ["x", "y", "z"] }];
    await montarBoton();
    await clic();
    await asentar(SONDEO_EXPLICAR_MS);
    expect(m.contenedor.querySelectorAll("p.op-explicacion-frase")).toHaveLength(4);
    expect(m.contenedor.querySelectorAll(".op-explicacion ol li")).toHaveLength(2);
  });

  it("sin ítems de «Para revisar»: no hay encabezado ni lista vacía", async () => {
    secuencia = [{ ...PUBLICADO, revisar: [] }];
    await montarBoton();
    await clic();
    await asentar(SONDEO_EXPLICAR_MS);
    expect(m.contenedor.querySelector(".op-explicacion-revisar")).toBeNull();
    expect(m.contenedor.querySelector(".op-explicacion ol")).toBeNull();
  });

  it("solo texto: un HTML en la frase se muestra como texto, no se interpreta", async () => {
    secuencia = [{ ...PUBLICADO, frases: ['<img src=x onerror="alert(1)"> y <script>1</script>'], revisar: ["<b>negrita</b>"] }];
    await montarBoton();
    await clic();
    await asentar(SONDEO_EXPLICAR_MS);
    expect(m.contenedor.querySelector("img, script, b")).toBeNull();
    expect(texto(m.contenedor.querySelector(".op-explicacion-frase"))).toContain("<img");
  });

  it.each([
    ["frases que no son un arreglo", { ...PUBLICADO, frases: "texto" }],
    ["una frase que no es texto", { ...PUBLICADO, frases: [7] }],
    ["sin aviso", { ...PUBLICADO, aviso: undefined }],
    ["un estado desconocido", { estado: "OTRO" }],
    ["no es un objeto", "texto"],
  ])("una respuesta con otra forma (%s) no se muestra: queda el error", async (_n, cuerpo) => {
    secuencia = [cuerpo];
    await montarBoton();
    await clic();
    await asentar(SONDEO_EXPLICAR_MS);
    expect(m.contenedor.querySelector(".op-explicacion")).toBeNull();
    expect(mensaje()).toBe(T.ERROR);
    expect(deshabilitado()).toBe(false);
  });

  it("RECHAZADO: el motivo en palabras, sin códigos, y la lista del paso 1 sigue siendo lo que se ve", async () => {
    secuencia = [{ estado: "RECHAZADO", motivos: ["atribuyó el cambio a una acción, y el sistema solo describe cómo queda"] }];
    await montarBoton();
    await clic();
    await asentar(SONDEO_EXPLICAR_MS);
    expect(mensaje()).toBe(`${T.RECHAZADA} atribuyó el cambio a una acción, y el sistema solo describe cómo queda. ${T.LISTA_VISIBLE}`);
    expect(m.contenedor.querySelector(".op-explicacion")).toBeNull();
    expect(deshabilitado()).toBe(false);
    expect(mensaje()).not.toMatch(/ATRIBUCION/);
  });

  it("FALLIDO: el motivo en palabras", async () => {
    secuencia = [{ estado: "FALLIDO", motivo: "la IA tardó más de lo permitido" }];
    await montarBoton();
    await clic();
    await asentar(SONDEO_EXPLICAR_MS);
    expect(mensaje()).toBe(`${T.FALLIDA} la IA tardó más de lo permitido. ${T.LISTA_VISIBLE}`);
    expect(deshabilitado()).toBe(false);
  });

  it.each([
    ["DESCARTADO", T.DESCARTADA],
    ["ERROR", T.NO_COMPLETO],
  ])("SIN_RESULTADO con término %s: lo dice enseguida", async (termino, esperado) => {
    secuencia = [{ estado: "SIN_RESULTADO", termino }];
    await montarBoton();
    await clic();
    await asentar(SONDEO_EXPLICAR_MS);
    expect(mensaje()).toBe(`${esperado} ${T.LISTA_VISIBLE}`);
    expect(deshabilitado()).toBe(false);
  });

  it("SIN_RESULTADO sin término: se sigue sondeando (el estado del servicio pudo fallar un momento) y, a la tercera, se dice", async () => {
    secuencia = [{ estado: "SIN_RESULTADO" }, { estado: "SIN_RESULTADO" }, { estado: "SIN_RESULTADO" }];
    await montarBoton();
    await clic();
    await asentar(SONDEO_EXPLICAR_MS);
    await asentar(SONDEO_EXPLICAR_MS);
    expect(deshabilitado()).toBe(true);
    await asentar(SONDEO_EXPLICAR_MS);
    expect(mensaje()).toBe(`${T.SIN_RESULTADO} ${T.LISTA_VISIBLE}`);
    expect(deshabilitado()).toBe(false);
  });

  it("dos lecturas seguidas que fallan (la red): para y lo dice, con el botón libre", async () => {
    secuencia = ["red", "red"];
    await montarBoton();
    await clic();
    await asentar(SONDEO_EXPLICAR_MS);
    expect(deshabilitado()).toBe(true);
    await asentar(SONDEO_EXPLICAR_MS);
    expect(mensaje()).toBe(T.SIN_ESTADO);
    expect(deshabilitado()).toBe(false);
    const antes = gets().length;
    await asentar(SONDEO_EXPLICAR_MS * 3);
    expect(gets()).toHaveLength(antes);
  });
});

describe("el corte a los 60 s desde que está EN_CURSO", () => {
  it("pasados 60 s en curso: «tardó más de 60 s» con la lista visible, deja de sondear y el botón queda libre", async () => {
    await montarBoton();
    await clic();
    await asentar(TOPE_EXPLICAR_MS - 1000);
    expect(deshabilitado()).toBe(true);
    expect(mensaje()).toBe(T.EN_CURSO);
    await asentar(1000 + 200);
    expect(mensaje()).toBe(`${T.TARDO}`);
    expect(deshabilitado()).toBe(false);
    const antes = gets().length;
    await asentar(SONDEO_EXPLICAR_MS * 4);
    expect(gets()).toHaveLength(antes);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("la espera (EN_ESPERA) no cuenta: el plazo parte cuando pasa a EN_CURSO", async () => {
    respuestaPost = { estado: 202, cuerpo: { estado: "ACEPTADO", lugar: "EN_ESPERA", hash: HASH } };
    ultimaGet = { estado: "EN_ESPERA" };
    await montarBoton();
    await clic();
    await asentar(TOPE_EXPLICAR_MS + 30_000);
    expect(mensaje()).toBe(T.EN_ESPERA);
    expect(deshabilitado()).toBe(true);
    ultimaGet = { estado: "EN_CURSO" };
    await asentar(SONDEO_EXPLICAR_MS);
    expect(mensaje()).toBe(T.EN_CURSO);
    await asentar(TOPE_EXPLICAR_MS - SONDEO_EXPLICAR_MS);
    expect(mensaje()).toBe(T.EN_CURSO);
    await asentar(SONDEO_EXPLICAR_MS + 200);
    expect(mensaje()).toBe(T.TARDO);
  });

  it("si publica antes de los 60 s, no queda ningún temporizador vivo", async () => {
    secuencia = [PUBLICADO];
    await montarBoton();
    await clic();
    await asentar(SONDEO_EXPLICAR_MS);
    expect(m.contenedor.querySelector(".op-explicacion")).not.toBeNull();
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("el pedido no se acepta", () => {
  it.each([
    [409, { codigo: "VUELVA_A_SIMULAR" }, T.CAMBIO],
    [403, { codigo: "ANALISIS_APAGADO" }, T.APAGADO],
    [409, { codigo: "TAREA_INACTIVA" }, T.TAREA_INACTIVA],
    [429, { codigo: "OCUPADO" }, T.OCUPADO],
    [503, { codigo: "SERVICIO_NO_DISPONIBLE" }, T.SIN_SERVICIO],
    [502, { codigo: "RESPUESTA_INVALIDA" }, T.SIN_SERVICIO],
    [429, {}, T.DEMASIADO],
    [500, { codigo: "ERROR_INTERNO" }, T.ERROR],
    [400, { error: "x" }, T.ERROR],
  ])("el estado %i con %j: «%s», sin sondear y con el botón libre", async (estadoHttp, cuerpo, esperado) => {
    respuestaPost = { estado: estadoHttp, cuerpo };
    await montarBoton();
    await clic();
    expect(mensaje()).toBe(esperado);
    expect(deshabilitado()).toBe(false);
    await asentar(SONDEO_EXPLICAR_MS * 2);
    expect(gets()).toHaveLength(0);
  });

  it("la espera mínima dice cuántos segundos faltan, en palabras", async () => {
    respuestaPost = { estado: 429, cuerpo: { codigo: "ESPERA_MINIMA", reintentarEnS: 75 } };
    await montarBoton();
    await clic();
    expect(mensaje()).toContain("1 min 15 s");
  });

  it("SIN_PUNTOS (200): dice que no hay nada que explicar y no sondea", async () => {
    respuestaPost = { estado: 200, cuerpo: { estado: "SIN_PUNTOS" } };
    await montarBoton();
    await clic();
    expect(mensaje()).toBe(T.SIN_PUNTOS);
    expect(deshabilitado()).toBe(false);
    expect(gets()).toHaveLength(0);
  });

  it("la red caída al pedir: el texto fijo de error, sin el mensaje del navegador", async () => {
    respuestaPost = "red";
    await montarBoton();
    await clic();
    expect(mensaje()).toBe(T.ERROR);
    expect(mensaje()).not.toContain("4613");
    expect(deshabilitado()).toBe(false);
  });

  it("con el botón libre se puede pedir de nuevo (un segundo pedido, otro resultado)", async () => {
    respuestaPost = { estado: 429, cuerpo: { codigo: "OCUPADO" } };
    await montarBoton();
    await clic();
    respuestaPost = { estado: 202, cuerpo: { estado: "ACEPTADO", lugar: "EN_CURSO", hash: HASH } };
    await clic();
    expect(posts()).toHaveLength(2);
    expect(mensaje()).toBe(T.EN_CURSO);
  });
});

describe("el tope del pedido y el sondeo sin solapes", () => {
  /** Un fetch que nunca responde, pero que obedece a su señal (como el de verdad). */
  const colgado = (url: string, init: RequestInit = {}) => new Promise<Response>((_r, rechazar) => {
    llamadas.push({ url, init });
    init.signal?.addEventListener("abort", () => rechazar(new DOMException("abortado", "AbortError")));
  });

  it("MEDIO-1: un POST que nunca resuelve se corta a los 15 s: el texto de error y el botón libre", async () => {
    fetchFalso.mockImplementationOnce(colgado);
    await montarBoton();
    await clic();
    expect(mensaje()).toBe(T.PIDIENDO);
    expect(deshabilitado()).toBe(true);
    await asentar(TOPE_PEDIDO_EXPLICAR_MS - 1000);
    expect(mensaje()).toBe(T.PIDIENDO);
    await asentar(1000 + 200);
    expect(mensaje()).toBe(T.PEDIDO_TARDO);
    expect(deshabilitado()).toBe(false);
    expect(TOPE_PEDIDO_EXPLICAR_MS).toBe(15_000);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("B-A: un `json()` que no resuelve también corta a los 15 s (el plazo corre hasta leer el cuerpo)", async () => {
    fetchFalso.mockImplementationOnce(async (url: string, init: RequestInit = {}) => {
      llamadas.push({ url, init });
      return { status: 202, json: () => new Promise((_r, rechazar) => init.signal?.addEventListener("abort", () => rechazar(new DOMException("abortado", "AbortError")))) } as unknown as Response;
    });
    await montarBoton();
    await clic();
    await asentar(TOPE_PEDIDO_EXPLICAR_MS - 1000);
    expect(mensaje()).toBe(T.PIDIENDO);
    await asentar(1000 + 200);
    expect(mensaje()).toBe(T.PEDIDO_TARDO);
    expect(deshabilitado()).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("el texto de tiempo agotado es propio y no el genérico", () => {
    expect(T.PEDIDO_TARDO).not.toBe(T.ERROR);
    expect(T.PEDIDO_TARDO).toMatch(/a tiempo/);
  });

  it("M-A: un GET que nunca resuelve en EN_ESPERA se corta a los 10 s, libera el sondeo y, a la segunda falla, termina el pedido", async () => {
    respuestaPost = { estado: 202, cuerpo: { estado: "ACEPTADO", lugar: "EN_ESPERA", hash: HASH } };
    fetchFalso.mockImplementation(async (url: string, init: RequestInit = {}) => (init.method ?? "GET") === "POST" ? servidorFalso(url, init) : colgado(url, init));
    await montarBoton();
    await clic();
    await asentar(SONDEO_EXPLICAR_MS + TOPE_LECTURA_EXPLICAR_MS - 1000);
    expect(gets()).toHaveLength(1);
    expect(deshabilitado()).toBe(true);
    await asentar(SONDEO_EXPLICAR_MS * 3);
    expect(gets().length).toBeGreaterThanOrEqual(2);
    await asentar(TOPE_LECTURA_EXPLICAR_MS + SONDEO_EXPLICAR_MS);
    expect(mensaje()).toBe(T.SIN_ESTADO);
    expect(deshabilitado()).toBe(false);
    expect(TOPE_LECTURA_EXPLICAR_MS).toBe(10_000);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("desmontar cancela también el POST que está en el aire (y no queda ningún temporizador)", async () => {
    let senal: AbortSignal | undefined;
    fetchFalso.mockImplementationOnce((url: string, init: RequestInit = {}) => { senal = init.signal ?? undefined; return colgado(url, init); });
    await montarBoton();
    await act(async () => { boton().click(); });
    expect(senal?.aborted).toBe(false);
    m.desmontar();
    expect(senal?.aborted).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
    m = montar();
  });

  it("MEDIO-2: si la lectura anterior sigue pendiente, el siguiente turno NO lanza otra (no se solapan)", async () => {
    let pendientes = 0;
    fetchFalso.mockImplementation(async (url: string, init: RequestInit = {}) => {
      if ((init.method ?? "GET") === "POST") return servidorFalso(url, init);
      llamadas.push({ url, init });
      pendientes += 1;
      return new Promise<Response>(() => undefined).finally(() => { pendientes -= 1; });
    });
    await montarBoton();
    await clic();
    await asentar(SONDEO_EXPLICAR_MS * 5);
    expect(gets()).toHaveLength(1);
    expect(pendientes).toBe(1);
  });

  it("MEDIO-2: cuando la lectura responde, el sondeo sigue con el siguiente turno (un solo GET a la vez)", async () => {
    await montarBoton();
    await clic();
    await asentar(SONDEO_EXPLICAR_MS * 4);
    expect(gets().length).toBeGreaterThanOrEqual(3);
    expect(gets().length).toBeLessThanOrEqual(4);
  });

  it("MEDIO-3: el texto de OCUPADO explica que hay un análisis anterior terminando y que puede volver a pedir en un momento", () => {
    expect(T.OCUPADO).toMatch(/anterior/);
    expect(T.OCUPADO).toMatch(/terminando/);
    expect(T.OCUPADO).toMatch(/en un momento/);
  });
});

describe("al desmontar", () => {
  it("se limpian los temporizadores y no se vuelve a pedir nada", async () => {
    await montarBoton();
    await clic();
    await asentar(SONDEO_EXPLICAR_MS);
    expect(vi.getTimerCount()).toBeGreaterThan(0);
    m.desmontar();
    expect(vi.getTimerCount()).toBe(0);
    const antes = llamadas.length;
    await asentar(TOPE_EXPLICAR_MS * 2);
    expect(llamadas).toHaveLength(antes);
    m = montar();
  });

  it("una respuesta que llega después de desmontar no actualiza nada (sin errores de React)", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    let soltar: (r: Response) => void = () => undefined;
    fetchFalso.mockImplementationOnce(() => new Promise<Response>((r) => { soltar = r; }));
    await montarBoton();
    await act(async () => { boton().click(); });
    m.desmontar();
    await act(async () => { soltar(new Response(JSON.stringify({ estado: "ACEPTADO", lugar: "EN_CURSO", hash: HASH }), { status: 202 })); await macrotarea(); await macrotarea(); });
    await asentar(SONDEO_EXPLICAR_MS * 2);
    expect(gets()).toHaveLength(0);
    expect(vi.getTimerCount()).toBe(0);
    expect(error).not.toHaveBeenCalled();
    m = montar();
  });
});
