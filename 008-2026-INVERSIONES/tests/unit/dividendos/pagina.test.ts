// @vitest-environment jsdom
// La página /dividendos con los datos simulados: solo del dueño (exigirDueno ANTES de leer nada: la familia recibe 404 y no se lee ni una fila),
// el horizonte sale de ?h= (lo desconocido, 1 año), con la base caída muestra «No se pudo leer la base» y pinta «Dividendos» como pantalla actual.
import { Prisma } from "@prisma/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { aVistaDividendos } from "@/app/dividendos/serializar";
import { resultadosFicticios } from "./apoyo/panel.ficticio";

const exigirDueno = vi.hoisted(() => vi.fn());
const datosDividendos = vi.hoisted(() => vi.fn());
const datosEsperados = vi.hoisted(() => vi.fn());
vi.mock("@/auth/sesion", () => ({ exigirDueno }));
vi.mock("@/lib/db", () => ({ db: { soy: "la base" } }));
vi.mock("@/app/dividendos/datos", () => ({ datosDividendos, datosEsperados }));

import PaginaDividendos from "@/app/dividendos/page";

const VISTA = aVistaDividendos(resultadosFicticios("1a"));
const params = (h?: string | string[]) => Promise.resolve(h === undefined ? {} : { h });
async function pantalla(h?: string | string[]): Promise<HTMLElement> {
  const raiz = document.createElement("div");
  raiz.innerHTML = renderToStaticMarkup(await PaginaDividendos({ searchParams: params(h) }));
  return raiz;
}

beforeEach(() => {
  exigirDueno.mockResolvedValue({ id: "u-4613", email: "dueno@ejemplo.invalid", rol: "DUENO" });
  datosDividendos.mockResolvedValue(VISTA);
  datosEsperados.mockResolvedValue({ tipo: "OK", filas: [], aviso: null, vacio: "x" });
});
afterEach(() => {
  vi.restoreAllMocks();
  exigirDueno.mockReset();
  datosDividendos.mockReset();
  datosEsperados.mockReset();
});

describe("src/app/dividendos/page.tsx", () => {
  it("es dinámica: lee la base en cada visita", async () => {
    const modulo = await import("@/app/dividendos/page");
    expect(modulo.dynamic).toBe("force-dynamic");
  });

  it("exige al dueño y DESPUÉS lee, con la base del proceso, el día de Colombia y el horizonte", async () => {
    const orden: string[] = [];
    exigirDueno.mockImplementationOnce(async () => { orden.push("dueno"); return { id: "u", rol: "DUENO" }; });
    datosDividendos.mockImplementationOnce(async () => { orden.push("datos"); return VISTA; });
    await pantalla("2a");
    expect(orden).toEqual(["dueno", "datos"]);
    const [db, hoy, horizonte] = datosDividendos.mock.calls[0]!;
    expect(db).toEqual({ soy: "la base" });
    expect(hoy).toBeInstanceOf(Date);
    expect((hoy as Date).getTime() % 86_400_000).toBe(0);
    expect(horizonte).toBe("2a");
  });

  it.each([[undefined, "1a"], ["6m", "6m"], ["3a", "1a"], [["2a", "6m"], "2a"], ["", "1a"]])("?h=%j → horizonte %s", async (h, esperado) => {
    await pantalla(h);
    expect(datosDividendos.mock.calls[0]![2]).toBe(esperado);
  });

  it("un familiar recibe 404: exigirDueno lanza antes de leer y no se lee nada", async () => {
    const noEncontrado = Object.assign(new Error("NEXT_HTTP_ERROR_FALLBACK;404"), { digest: "NEXT_HTTP_ERROR_FALLBACK;404" });
    exigirDueno.mockRejectedValueOnce(noEncontrado);
    await expect(pantalla()).rejects.toBe(noEncontrado);
    expect(datosDividendos).not.toHaveBeenCalled();
  });

  it("sin sesión (redirige a /ingresar): tampoco se lee nada", async () => {
    const redireccion = Object.assign(new Error("NEXT_REDIRECT"), { digest: "NEXT_REDIRECT;replace;/ingresar;307;" });
    exigirDueno.mockRejectedValueOnce(redireccion);
    await expect(pantalla()).rejects.toBe(redireccion);
    expect(datosDividendos).not.toHaveBeenCalled();
  });

  it("con la base caída, «No se pudo leer la base», registrando solo el código", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    datosDividendos.mockRejectedValueOnce(new Prisma.PrismaClientInitializationError("postgresql://usuario:clave@host/base", "7.0.0", "P1001"));
    const el = await pantalla();
    expect(el.querySelector("h1")?.textContent).toBe("No se pudo leer la base de Inversiones");
    expect(error.mock.calls.flat().join(" ")).toContain("P1001");
    expect(error.mock.calls.flat().join(" ")).not.toContain("clave");
  });

  it("un error que no es de la base se propaga (lo atiende error.tsx)", async () => {
    datosDividendos.mockRejectedValueOnce(new RangeError("cálculo roto"));
    await expect(pantalla()).rejects.toThrow("cálculo roto");
  });

  it("pinta la pantalla con «Dividendos» como actual", async () => {
    const el = await pantalla();
    expect(el.querySelector("h1")?.textContent).toBe("Panel de dividendos");
    expect(el.querySelector('header nav a[aria-current="page"]')?.textContent).toBe("Dividendos");
  });
});
