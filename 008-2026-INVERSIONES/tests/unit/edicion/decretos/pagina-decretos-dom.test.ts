// @vitest-environment jsdom
// /edicion/decretos en el servidor (D1, R7): exige al dueño ANTES de leer (la familia, 404 sin leer nada); pinta el título, el
// formulario y el historial con «Configuración» marcada; lee ?guardada= y ?cargar=; sin base, el aviso de siempre; ningún texto
// recomienda comprar ni vender. Datos inventados.
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { prohibidasEn } from "../../operar/informe/lenguaje";
import { texto } from "../../graficas/dom";
import { DATOS } from "./fixtures-decretos";

const exigirDueno = vi.hoisted(() => vi.fn());
const datosEdicionDecretos = vi.hoisted(() => vi.fn());
vi.mock("@/auth/sesion", () => ({ exigirDueno }));
vi.mock("@/lib/db", () => ({ db: { soy: "la base" } }));
vi.mock("@/app/edicion/decretos/datos", () => ({ datosEdicionDecretos }));

import PaginaDecretos from "@/app/edicion/decretos/page";

const consulta = (q: Record<string, string> = {}) => ({ searchParams: Promise.resolve(q) });
const pintar = async (q: Record<string, string> = {}) => {
  const raiz = document.createElement("div");
  raiz.innerHTML = renderToStaticMarkup(await PaginaDecretos(consulta(q)));
  return raiz;
};

beforeEach(() => {
  exigirDueno.mockResolvedValue({ id: "u-dueno", rol: "DUENO" });
  datosEdicionDecretos.mockResolvedValue(DATOS);
});
afterEach(() => {
  for (const f of [exigirDueno, datosEdicionDecretos]) f.mockReset();
  vi.restoreAllMocks();
});

describe("/edicion/decretos (servidor)", () => {
  it("la familia (exigirDueno lanza el 404) no llega a leer nada", async () => {
    exigirDueno.mockRejectedValue(new Error("NOT_FOUND"));
    await expect(PaginaDecretos(consulta())).rejects.toThrow("NOT_FOUND");
    expect(datosEdicionDecretos).not.toHaveBeenCalled();
  });

  it("pinta el título, el formulario y el historial; «Configuración» queda marcada; lee la base y la consulta", async () => {
    const raiz = await pintar({ guardada: "1", cargar: "FICTICIAA|ORDINARIO|2027-01-12" });
    expect(datosEdicionDecretos).toHaveBeenCalledWith({ soy: "la base" }, { guardada: "1", cargar: "FICTICIAA|ORDINARIO|2027-01-12" });
    expect(texto(raiz.querySelector("h1"))).toBe("Decretos de dividendos");
    expect(raiz.querySelector('nav[aria-label="Secciones"] a[aria-current="page"]')?.getAttribute("href")).toBe("/edicion");
    expect(raiz.querySelector('form[aria-label="Formulario de decreto"]')).not.toBeNull();
    expect(raiz.querySelector('[aria-label="Historial de versiones"]')).not.toBeNull();
    expect(texto(raiz.querySelector("h2"))).toBe("Registrar un decreto de dividendo");
  });

  it("sin base, el aviso de siempre (sin formulario)", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { Prisma } = await import("@prisma/client");
    datosEdicionDecretos.mockRejectedValue(new Prisma.PrismaClientInitializationError("sin base", "5.22.0"));
    expect((await pintar()).querySelector("form")).toBeNull();
  });

  it("ningún texto recomienda comprar ni vender (con control positivo del detector)", async () => {
    expect(prohibidasEn(texto(await pintar()))).toEqual([]);
    expect(prohibidasEn("Le recomendamos que venda hoy")).not.toEqual([]);
  });
});
