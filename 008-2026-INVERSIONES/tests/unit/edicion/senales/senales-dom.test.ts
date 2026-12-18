// @vitest-environment jsdom
// /edicion/senales en el navegador y en el servidor:
//  - la página exige al dueño ANTES de leer (la familia, 404 sin leer nada) y pinta la versión vigente, el formulario precargado con ella,
//    la historia (con la recién guardada marcada) y el aviso de que informa y no recomienda; sin ninguna versión no hay formulario;
//    sin base, el aviso de siempre;
//  - el formulario envía el cuerpo ANIDADO {umbrales, motivo, versionBase} (con la versión vigente que vio) a POST /api/senales/umbrales;
//    con 201 recarga con la versión guardada; con 400 el resumen toma el foco y cada campo queda marcado; con 409 lo dice;
//  - ningún texto recomienda comprar ni vender (prohibidasEn, con su control positivo).
// Datos inventados.
import { act, createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DatosEdicionSenales } from "@/app/edicion/senales/tipos-senales";
import { prohibidasEn } from "../../operar/informe/lenguaje";
import { montar, texto, type Montaje } from "../../graficas/dom";

const ir = vi.hoisted(() => vi.fn());
const exigirDueno = vi.hoisted(() => vi.fn());
const datosEdicionSenales = vi.hoisted(() => vi.fn());
vi.mock("@/app/edicion/enviar", async (original) => ({ ...(await original<typeof import("@/app/edicion/enviar")>()), irA: ir }));
vi.mock("@/auth/sesion", () => ({ exigirDueno }));
vi.mock("@/lib/db", () => ({ db: { soy: "la base" } }));
vi.mock("@/app/edicion/senales/datos", () => ({ datosEdicionSenales }));

import PaginaSenales from "@/app/edicion/senales/page";
import { FormularioSenales } from "@/app/edicion/senales/FormularioSenales";
import { CAMPOS_SENALES, ETIQUETAS_SENALES, TEXTOS_SENALES, mensajeSenales } from "@/app/edicion/senales/textos-senales";

const DATOS: DatosEdicionSenales = {
  vigente: {
    version: 2,
    valores: { dividendoDiasAviso: "20", comisionPctAviso: "1,5", historiaDistanciaPctAviso: "12", puntasDiferenciaPctAviso: "2,25", puntasBandaPct: "10", puntasBandaToleranciaPct: "0,5" },
  },
  historia: [
    { version: 2, creada: "11-ene-2027 18:41", motivo: "motivo ficticio", resumen: "Dividendo 20 días · Comisión 1,5 % · Historia 12 % · Puntas 2,25 % · Banda 10 % · Tolerancia 0,5 %" },
    { version: 1, creada: "01-dic-2026 09:00", motivo: "siembra ficticia", resumen: "Dividendo 15 días · Comisión 1 % · Historia 10 % · Puntas 2 % · Banda 10 % · Tolerancia 0,5 %" },
  ],
  guardada: 2,
};
const SIN_VERSIONES: DatosEdicionSenales = { vigente: null, historia: [], guardada: null };

describe("/edicion/senales (servidor)", () => {
  beforeEach(() => {
    exigirDueno.mockResolvedValue({ id: "u-dueno", rol: "DUENO" });
    datosEdicionSenales.mockResolvedValue(DATOS);
  });
  afterEach(() => {
    for (const f of [exigirDueno, datosEdicionSenales]) f.mockReset();
    vi.restoreAllMocks();
  });
  const consulta = (q: Record<string, string> = {}) => ({ searchParams: Promise.resolve(q) });

  it("la familia (exigirDueno lanza el 404) no llega a leer nada", async () => {
    exigirDueno.mockRejectedValue(new Error("NOT_FOUND"));
    await expect(PaginaSenales(consulta())).rejects.toThrow("NOT_FOUND");
    expect(datosEdicionSenales).not.toHaveBeenCalled();
  });

  it("pinta la vigente, el formulario precargado, la historia con la guardada y el aviso; «Configuración» queda marcada", async () => {
    const raiz = document.createElement("div");
    raiz.innerHTML = renderToStaticMarkup(await PaginaSenales(consulta({ guardada: "2" })));
    expect(datosEdicionSenales).toHaveBeenCalledWith({ soy: "la base" }, "2");
    expect(texto(raiz.querySelector("h1"))).toBe(TEXTOS_SENALES.TITULO);
    expect(raiz.querySelector('nav[aria-label="Secciones"] a[aria-current="page"]')?.getAttribute("href")).toBe("/edicion");
    expect(texto(raiz.querySelector(".senales-vigente"))).toContain("Versión vigente: 2");
    expect(texto(raiz.querySelector(".senales-vigente"))).toContain("1,5");
    expect((raiz.querySelector("#senales-comisionPctAviso") as HTMLInputElement).getAttribute("value")).toBe("1,5");
    expect((raiz.querySelector("#senales-dividendoDiasAviso") as HTMLInputElement).getAttribute("value")).toBe("20");
    expect(texto(raiz.querySelector(".senales-guardada"))).toContain(TEXTOS_SENALES.GUARDADA);
    expect(texto(raiz)).toContain(TEXTOS_SENALES.INTRO);
    expect(texto(raiz)).toContain("motivo ficticio");
    expect(texto(raiz)).toContain("siembra ficticia");
    expect(raiz.querySelectorAll(".senales-historia li")).toHaveLength(2);
  });

  it("sin ninguna versión no pinta el formulario y lo dice; sin base, el aviso de siempre", async () => {
    datosEdicionSenales.mockResolvedValue(SIN_VERSIONES);
    const raiz = document.createElement("div");
    raiz.innerHTML = renderToStaticMarkup(await PaginaSenales(consulta()));
    expect(raiz.querySelector("form")).toBeNull();
    expect(texto(raiz)).toContain(TEXTOS_SENALES.SIN_VERSIONES);
    expect(texto(raiz)).toContain(TEXTOS_SENALES.SIN_HISTORIA);
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { Prisma } = await import("@prisma/client");
    datosEdicionSenales.mockRejectedValue(new Prisma.PrismaClientInitializationError("sin base", "5.22.0"));
    const sin = document.createElement("div");
    sin.innerHTML = renderToStaticMarkup(await PaginaSenales(consulta()));
    expect(sin.querySelector("form")).toBeNull();
    expect(texto(sin)).toContain("No se pudo leer la base de Inversiones");
  });

  it("un error que no es de la base sube tal cual (no se esconde detrás del aviso)", async () => {
    datosEdicionSenales.mockRejectedValue(new Error("defecto"));
    await expect(PaginaSenales(consulta())).rejects.toThrow("defecto");
  });

  it("ningún texto recomienda comprar ni vender (con control positivo del detector)", async () => {
    const raiz = document.createElement("div");
    raiz.innerHTML = renderToStaticMarkup(await PaginaSenales(consulta()));
    expect(prohibidasEn(texto(raiz))).toEqual([]);
    expect(prohibidasEn("Le recomendamos que venda hoy")).not.toEqual([]);
  });
});

describe("FormularioSenales (navegador)", () => {
  let m: Montaje;
  let respuestas: ((r: Response) => void)[];
  const fetchFalso = vi.fn((_url: string, _init: RequestInit) => new Promise<Response>((r) => respuestas.push(r)));
  beforeEach(() => {
    respuestas = [];
    fetchFalso.mockClear();
    ir.mockClear();
    vi.stubGlobal("fetch", fetchFalso);
    m = montar();
  });
  afterEach(() => {
    m.desmontar();
    vi.unstubAllGlobals();
  });
  const control = <T extends HTMLElement>(id: string) => m.contenedor.querySelector<T>(`#${id}`)!;
  const responder = async (cuerpo: unknown, estado: number) => {
    await act(async () => { respuestas.shift()!(new Response(JSON.stringify(cuerpo), { status: estado, headers: { "content-type": "application/json" } })); });
  };
  async function escribir(el: HTMLInputElement | HTMLTextAreaElement, valor: string): Promise<void> {
    const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    await act(async () => {
      Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(el, valor);
      el.dispatchEvent(new Event("input", { bubbles: true }));
    });
  }
  const enviar = async () => act(async () => { m.contenedor.querySelector("form")!.requestSubmit(); });
  const pintar = () => m.pintar(createElement(FormularioSenales, { datos: DATOS }));

  it("cada umbral y el motivo tienen su etiqueta (con su unidad) y el valor vigente precargado; el motivo parte vacío y es obligatorio", async () => {
    await pintar();
    for (const campo of CAMPOS_SENALES) {
      const el = control<HTMLInputElement>(`senales-${campo}`);
      expect(el, campo).not.toBeNull();
      expect(texto(m.contenedor.querySelector(`label[for="senales-${campo}"]`)), campo).toBe(ETIQUETAS_SENALES[campo]);
      expect(el.value, campo).toBe(DATOS.vigente!.valores[campo]);
    }
    expect(texto(m.contenedor.querySelector('label[for="senales-motivo"]'))).toBe(ETIQUETAS_SENALES.motivo);
    expect(control<HTMLTextAreaElement>("senales-motivo").value).toBe("");
    expect(control<HTMLTextAreaElement>("senales-motivo").required).toBe(true);
    expect(m.contenedor.querySelectorAll("input, textarea")).toHaveLength(7);
  });

  it("cada umbral enlaza su ayuda con aria-describedby", async () => {
    await pintar();
    for (const campo of CAMPOS_SENALES) {
      expect(control(`senales-${campo}`).getAttribute("aria-describedby"), campo).toBe(`senales-${campo}-ayuda`);
      expect(document.getElementById(`senales-${campo}-ayuda`), campo).not.toBeNull();
    }
  });

  it("sin versión vigente no pinta nada (no hay versión de partida que mandar)", async () => {
    await m.pintar(createElement(FormularioSenales, { datos: SIN_VERSIONES }));
    expect(m.contenedor.querySelector("form")).toBeNull();
  });

  it("envía el cuerpo anidado con la versión vigente como partida; con 201 recarga con la guardada", async () => {
    await pintar();
    await escribir(control("senales-comisionPctAviso"), "2,5");
    await escribir(control("senales-dividendoDiasAviso"), "30");
    await escribir(control("senales-motivo"), "Motivo ficticio");
    await enviar();
    expect(fetchFalso).toHaveBeenCalledTimes(1);
    const [url, init] = fetchFalso.mock.calls[0]!;
    expect(url).toBe("/api/senales/umbrales");
    expect(init.method).toBe("POST");
    expect(JSON.parse(String(init.body))).toEqual({
      umbrales: { dividendoDiasAviso: "30", comisionPctAviso: "2,5", historiaDistanciaPctAviso: "12", puntasDiferenciaPctAviso: "2,25", puntasBandaPct: "10", puntasBandaToleranciaPct: "0,5" },
      motivo: "Motivo ficticio",
      versionBase: 2,
    });
    await responder({ version: 3 }, 201);
    expect(ir).toHaveBeenCalledWith("/edicion/senales?guardada=3");
  });

  it("el cuerpo no lleva autor ni otras claves: solo umbrales, motivo y versionBase", async () => {
    await pintar();
    await enviar();
    const cuerpo = JSON.parse(String(fetchFalso.mock.calls[0]![1].body)) as Record<string, unknown>;
    expect(Object.keys(cuerpo).sort()).toEqual(["motivo", "umbrales", "versionBase"]);
    expect(Object.keys(cuerpo["umbrales"] as object).sort()).toEqual([...CAMPOS_SENALES].sort());
  });

  it("con 400 el resumen toma el foco y cada campo queda marcado con el mensaje de su código", async () => {
    await pintar();
    await enviar();
    await responder({
      error: "Revise", codigo: "DATOS_INVALIDOS",
      campos: [{ campo: "comisionPctAviso", codigo: "FUERA_DE_RANGO" }, { campo: "dividendoDiasAviso", codigo: "DEBE_SER_ENTERO" }, { campo: "motivo", codigo: "VACIO" }],
    }, 400);
    expect(document.activeElement).toBe(m.contenedor.querySelector(".edicion-resumen"));
    expect(control("senales-comisionPctAviso").getAttribute("aria-invalid")).toBe("true");
    expect(texto(control("senales-comisionPctAviso-error"))).toBe(mensajeSenales("FUERA_DE_RANGO"));
    expect(control("senales-comisionPctAviso").getAttribute("aria-describedby")).toBe("senales-comisionPctAviso-ayuda senales-comisionPctAviso-error");
    expect(texto(control("senales-dividendoDiasAviso-error"))).toBe(mensajeSenales("DEBE_SER_ENTERO"));
    expect(control("senales-motivo").getAttribute("aria-invalid")).toBe("true");
    expect(texto(control("senales-motivo-error"))).toBe(mensajeSenales("VACIO"));
    expect(control("senales-historiaDistanciaPctAviso").getAttribute("aria-invalid")).toBeNull();
    expect(texto(m.contenedor.querySelector(".edicion-resumen"))).toContain(`${ETIQUETAS_SENALES.comisionPctAviso}: ${mensajeSenales("FUERA_DE_RANGO")}`);
    expect(m.contenedor.querySelector(".edicion-resumen a[href='#senales-comisionPctAviso']")).not.toBeNull();
    expect(ir).not.toHaveBeenCalled();
  });

  it("con 409 dice que se guardó otra versión mientras editaba, no enlaza a un campo que no existe y no navega", async () => {
    await pintar();
    await enviar();
    await responder({ error: "cambió", campos: [{ campo: "versionBase", codigo: "UMBRAL_CAMBIO" }] }, 409);
    const resumen = m.contenedor.querySelector(".edicion-resumen")!;
    expect(texto(resumen)).toContain(mensajeSenales("UMBRAL_CAMBIO"));
    expect(resumen.querySelectorAll("a")).toHaveLength(0);
    expect(ir).not.toHaveBeenCalled();
  });

  it("con 403 del autor (campo «cuerpo») dice que solo el dueño guarda, sin enlace", async () => {
    await pintar();
    await enviar();
    await responder({ error: "no", campos: [{ campo: "cuerpo", codigo: "AUTOR_INEXISTENTE" }] }, 403);
    expect(texto(m.contenedor.querySelector(".edicion-resumen"))).toContain(mensajeSenales("AUTOR_INEXISTENTE"));
    expect(m.contenedor.querySelectorAll(".edicion-resumen a")).toHaveLength(0);
  });

  it("un 201 sin número de versión no navega y dice que no se pudo guardar", async () => {
    await pintar();
    await enviar();
    await responder({ version: "3" }, 201);
    expect(ir).not.toHaveBeenCalled();
    expect(texto(m.contenedor.querySelector(".edicion-resumen"))).toContain("No se pudo guardar");
  });

  it("un solo envío a la vez: dos clics seguidos mandan un pedido", async () => {
    await pintar();
    await enviar();
    await enviar();
    expect(fetchFalso).toHaveBeenCalledTimes(1);
  });
});
