// @vitest-environment jsdom
// La página /datos-oficiales (frente datos-oficiales-pantalla, C6a) con la sesión y los datos simulados: exige la sesión
// ANTES de leer y lee con el día de Colombia (no el UTC); la marca «Solo lectura» sale del rol de la sesión revalidada;
// con la base caída, «No se pudo leer la base» (solo el código al registro); otro error se propaga. Inventado.
import { Prisma } from "@prisma/client";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { datos } from "./ficticio";

const exigirSesion = vi.hoisted(() => vi.fn());
const datosOficiales = vi.hoisted(() => vi.fn());
const datosDeConciliacion = vi.hoisted(() => vi.fn());
const calendarioBvc = vi.hoisted(() => vi.fn());
vi.mock("@/auth/sesion", () => ({ exigirSesion }));
// El calendario de la BVC (aviso de años sin cubrir): su lectura se simula; la lógica del aviso tiene sus propias pruebas.
vi.mock("@/plan/lectura", () => ({ calendarioBvc }));
vi.mock("@/lib/db", () => ({ db: { soy: "la base" } }));
vi.mock("@/app/datos-oficiales/datos", () => ({ datosOficiales }));
// El detalle de la conciliación (BORRADO de /conciliacion): su lectura se simula aparte (tiene sus propias pruebas).
vi.mock("@/app/datos-oficiales/conciliacion/datos", () => ({ datosDeConciliacion }));

import PaginaDatosOficiales, { dynamic } from "@/app/datos-oficiales/page";

const SIN_CONSULTA = { searchParams: Promise.resolve({}) };
const CONSULTA = (corte: string | string[]) => ({ searchParams: Promise.resolve({ corte }) });
const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const texto = (el: Element | null | undefined) => (el?.textContent ?? "").replace(/\s+/g, " ").trim();

function pantalla(html: string): HTMLElement {
  const raiz = document.createElement("div");
  raiz.innerHTML = html;
  return raiz;
}

beforeEach(() => {
  exigirSesion.mockResolvedValue({ id: "u-4613", email: "dueno@ejemplo.invalid", rol: "DUENO" });
  datosOficiales.mockResolvedValue(datos());
  datosDeConciliacion.mockResolvedValue({ estado: "SIN_CERTIFICACION" });
  calendarioBvc.mockResolvedValue({ noHabiles: new Set(), aniosCubiertos: new Set([2022, 2023, 2024, 2025, 2026, 2027]) });
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  exigirSesion.mockReset();
  datosOficiales.mockReset();
  datosDeConciliacion.mockReset();
  calendarioBvc.mockReset();
});

describe("src/app/datos-oficiales/page.tsx", () => {
  it("se lee en cada visita", () => {
    expect(dynamic).toBe("force-dynamic");
  });

  it("exige la sesión y después lee, con la base del proceso y el día de Colombia", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    // 22:30 del 17-mar-2021 en Colombia: en UTC ya es el 18.
    vi.setSystemTime(new Date("2021-03-18T03:30:00Z"));
    const orden: string[] = [];
    exigirSesion.mockImplementationOnce(async () => { orden.push("sesion"); return { id: "u-4613", rol: "DUENO" }; });
    datosOficiales.mockImplementationOnce(async () => { orden.push("datos"); return datos(); });
    await PaginaDatosOficiales(SIN_CONSULTA);
    expect(orden).toEqual(["sesion", "datos"]);
    expect(datosOficiales).toHaveBeenCalledWith({ soy: "la base" }, new Date("2021-03-17T00:00:00Z"));
  });

  it("M2 · lee las series y el detalle de la conciliación EN PARALELO (no dependen una de otra), siempre después de la sesión, con el corte pedido en la consulta", async () => {
    // Antes la conciliación esperaba a las series; ahora arrancan juntas: el orden de arranque es el de la lista y ninguna espera a la otra.
    const orden: string[] = [];
    let terminarSeries!: () => void;
    exigirSesion.mockImplementationOnce(async () => { orden.push("sesion"); return { id: "u-4613", rol: "DUENO" }; });
    datosOficiales.mockImplementationOnce(() => { orden.push("series"); return new Promise((r) => { terminarSeries = () => r(datos()); }); });
    datosDeConciliacion.mockImplementationOnce(async () => { orden.push("conciliacion"); return { estado: "SIN_CERTIFICACION" }; });
    const carga = PaginaDatosOficiales(CONSULTA("2024-11-14"));
    await vi.waitFor(() => expect(datosDeConciliacion).toHaveBeenCalledTimes(1));
    // La conciliación ya arrancó (y terminó) con las series todavía sin responder.
    expect(orden).toEqual(["sesion", "series", "conciliacion"]);
    terminarSeries();
    await carga;
    expect(datosDeConciliacion).toHaveBeenCalledWith({ soy: "la base" }, "2024-11-14");
    await PaginaDatosOficiales(SIN_CONSULTA);
    expect(datosDeConciliacion).toHaveBeenLastCalledWith({ soy: "la base" }, undefined);
  });

  it("M2 · si una de las dos lecturas en paralelo falla por la base, se muestra «No se pudo leer la base» y no queda un rechazo sin atender", async () => {
    const sinAtender = vi.fn();
    process.on("unhandledRejection", sinAtender);
    datosOficiales.mockRejectedValueOnce(new Prisma.PrismaClientKnownRequestError("falló", { code: "P2021", clientVersion: "5.22.0" }));
    datosDeConciliacion.mockRejectedValueOnce(new Prisma.PrismaClientKnownRequestError("falló", { code: "P2024", clientVersion: "5.22.0" }));
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const html = renderToStaticMarkup(await PaginaDatosOficiales(SIN_CONSULTA));
    await new Promise((r) => setTimeout(r, 10));
    process.off("unhandledRejection", sinAtender);
    expect(html).toContain("No se pudo leer la base de Inversiones");
    expect(sinAtender).not.toHaveBeenCalled();
  });

  it("M3 · con un corte cargado, los encabezados de la pantalla no saltan de nivel y el panel de la conciliación no usa h3", async () => {
    datosDeConciliacion.mockResolvedValue({ estado: "CORTE_INVALIDO", cortes: [] });
    const raiz = pantalla(renderToStaticMarkup(await PaginaDatosOficiales(CONSULTA("2024-11-14"))));
    const niveles = [...raiz.querySelectorAll("h1, h2, h3, h4, h5, h6")].map((h) => Number(h.tagName[1]));
    expect(niveles[0]).toBe(1);
    niveles.forEach((n, k) => { if (k > 0) expect(n, `encabezado ${k}`).toBeLessThanOrEqual(niveles[k - 1]! + 1); });
    expect(raiz.querySelectorAll("details#conciliacion h3")).toHaveLength(0);
  });

  it("pinta el panel plegado de la conciliación después de los decretos; con un corte pedido va abierto", async () => {
    const cerrado = pantalla(renderToStaticMarkup(await PaginaDatosOficiales(SIN_CONSULTA)));
    const panel = cerrado.querySelector("main details#conciliacion")!;
    expect(panel).not.toBeNull();
    expect(panel.hasAttribute("open")).toBe(false);
    const abierto = pantalla(renderToStaticMarkup(await PaginaDatosOficiales(CONSULTA("2024-11-14"))));
    expect(abierto.querySelector("main details#conciliacion")!.hasAttribute("open")).toBe(true);
    // Antes del pie, y después de las series.
    const hijos = [...cerrado.querySelectorAll("main > *")].map((e) => e.tagName + (e.id ? `#${e.id}` : ""));
    expect(hijos.indexOf("DETAILS#conciliacion")).toBeGreaterThan(hijos.findIndex((h) => h.startsWith("SECTION")));
    expect(hijos.at(-1)).toBe("FOOTER");
  });

  it("una consulta repetida (?corte=a&corte=b) se pasa tal cual a la lectura, que la rechaza como corte inválido", async () => {
    await PaginaDatosOficiales(CONSULTA(["2024-11-14", "2024-11-22"]));
    expect(datosDeConciliacion).toHaveBeenCalledWith({ soy: "la base" }, ["2024-11-14", "2024-11-22"]);
  });

  it("si la base cae al leer la conciliación: «No se pudo leer la base» con solo el código", async () => {
    datosDeConciliacion.mockRejectedValueOnce(new Prisma.PrismaClientKnownRequestError("falló en postgresql://u:clave-secreta@h", { code: "P2024", clientVersion: "5.22.0" }));
    const registro = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const html = renderToStaticMarkup(await PaginaDatosOficiales(SIN_CONSULTA));
    expect(html).toContain("No se pudo leer la base de Inversiones");
    expect(registro).toHaveBeenCalledWith("[datos-oficiales] no se pudo leer la base (código: P2024)");
    expect(JSON.stringify(registro.mock.calls)).not.toContain("clave-secreta");
  });

  it("sin sesión no lee nada: la redirección se propaga", async () => {
    exigirSesion.mockRejectedValueOnce(Object.assign(new Error("NEXT_REDIRECT"), { digest: "NEXT_REDIRECT;replace;/ingresar;307;" }));
    await expect(PaginaDatosOficiales(SIN_CONSULTA)).rejects.toThrow("NEXT_REDIRECT");
    expect(datosOficiales).not.toHaveBeenCalled();
    expect(datosDeConciliacion).not.toHaveBeenCalled();
  });

  it("con la base caída: «No se pudo leer la base» y solo el código al registro", async () => {
    datosOficiales.mockRejectedValueOnce(new Prisma.PrismaClientKnownRequestError("falló en postgresql://u:clave-secreta@h", { code: "P2021", clientVersion: "5.22.0" }));
    const registro = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const html = renderToStaticMarkup(await PaginaDatosOficiales(SIN_CONSULTA));
    expect(html).toContain("No se pudo leer la base de Inversiones");
    expect(registro).toHaveBeenCalledWith("[datos-oficiales] no se pudo leer la base (código: P2021)");
    expect(JSON.stringify(registro.mock.calls)).not.toContain("clave-secreta");
  });

  it("si la base cae al revalidar la sesión, «No se pudo leer la base» y no se lee nada (revisión security-reviewer, BAJO)", async () => {
    exigirSesion.mockRejectedValueOnce(new Prisma.PrismaClientInitializationError("sin conexión a postgresql://u:clave-secreta@h", "5.22.0"));
    const registro = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const html = renderToStaticMarkup(await PaginaDatosOficiales(SIN_CONSULTA));
    expect(html).toContain("No se pudo leer la base de Inversiones");
    expect(html).not.toContain("Datos oficiales");
    expect(datosOficiales).not.toHaveBeenCalled();
    expect(JSON.stringify(registro.mock.calls)).not.toContain("clave-secreta");
  });

  it("otro error se propaga (lo atiende src/app/error.tsx)", async () => {
    datosOficiales.mockRejectedValueOnce(new TypeError("x"));
    await expect(PaginaDatosOficiales(SIN_CONSULTA)).rejects.toThrow(TypeError);
  });

  it.each([["FAMILIA", "Solo lectura"], ["DUENO", null]] as const)("rol %s: la marca del encabezado es %s", async (rol, marca) => {
    exigirSesion.mockResolvedValue({ id: "u-4613", email: "x@ejemplo.invalid", rol });
    const raiz = pantalla(renderToStaticMarkup(await PaginaDatosOficiales(SIN_CONSULTA)));
    expect(raiz.querySelector("header .solo-lectura")?.textContent ?? null).toBe(marca);
  });

  it("la navegación lleva «Datos oficiales» como pantalla actual, entre «Proyecciones» y «Alertas»", async () => {
    const raiz = pantalla(renderToStaticMarkup(await PaginaDatosOficiales(SIN_CONSULTA)));
    const nav = [...raiz.querySelectorAll('header nav[aria-label="Secciones"] a')].map((a) => [texto(a), a.getAttribute("href"), a.getAttribute("aria-current")]);
    expect(nav).toEqual([
      ["Portafolio", "/", null], ["Plan", "/plan", null], ["Operar", "/operar", null], ["Decisiones", "/decisiones", null], 
      ["Proyecciones", "/proyecciones", null], ["Datos oficiales", "/datos-oficiales", "page"], ["Alertas", "/alertas", null], ["Dividendos", "/dividendos", null], ["Mi plan", "/mi-plan", null], ["Configuración", "/edicion", null],
    ]);
  });

  it("deriva la marca de la sesión revalidada, con la forma de las demás páginas (tests/unit/app/solo-lectura.test.ts)", () => {
    const fuente = readFileSync(join(RAIZ, "src/app/datos-oficiales/page.tsx"), "utf8");
    expect(fuente).toMatch(/const usuario = await exigirSesion\(\);/);
    expect(fuente).toMatch(/soloLectura = esSoloLectura\(usuario\);/);
    expect(fuente).toMatch(/soloLectura=\{soloLectura\}/);
    expect(fuente).not.toMatch(/soloLectura=\{(?:true|false)\}/);
    expect(fuente).not.toMatch(/\bexigirDueno\(/);
  });

  describe("aviso del calendario BVC (solo el dueño lo ve)", () => {
    const TEXTO_2028 = "Falta el calendario BVC de 2028; las importaciones de ese año se rechazarán";
    const ENCENDIDO = 'main [data-aviso="calendario-bvc"]';

    it("dueño, 1-nov-2027 (hora de Colombia) sin 2028: ve el aviso exacto", async () => {
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(new Date("2027-11-01T15:00:00Z"));
      const raiz = pantalla(renderToStaticMarkup(await PaginaDatosOficiales(SIN_CONSULTA)));
      expect(texto(raiz.querySelector(ENCENDIDO))).toBe(TEXTO_2028);
    });

    it("el día de Colombia manda: 31-oct-2027 22:00 allá (ya 1-nov en UTC) todavía no avisa", async () => {
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(new Date("2027-11-01T03:00:00Z"));
      const raiz = pantalla(renderToStaticMarkup(await PaginaDatosOficiales(SIN_CONSULTA)));
      expect(raiz.querySelector(ENCENDIDO)).toBeNull();
    });

    it("la familia (solo lectura) no lo ve, aunque falte el año", async () => {
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(new Date("2027-11-01T15:00:00Z"));
      exigirSesion.mockResolvedValue({ id: "u-fam", email: "familia@ejemplo.invalid", rol: "FAMILIA" });
      const raiz = pantalla(renderToStaticMarkup(await PaginaDatosOficiales(SIN_CONSULTA)));
      expect(raiz.querySelector(ENCENDIDO)).toBeNull();
    });

    it("con 2028 sembrado el dueño no ve aviso", async () => {
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(new Date("2027-11-01T15:00:00Z"));
      calendarioBvc.mockResolvedValue({ noHabiles: new Set(), aniosCubiertos: new Set([2027, 2028]) });
      const raiz = pantalla(renderToStaticMarkup(await PaginaDatosOficiales(SIN_CONSULTA)));
      expect(raiz.querySelector(ENCENDIDO)).toBeNull();
    });
  });
});
