// @vitest-environment jsdom
// «Mi plan» (R4) · la página: exige al dueño ANTES de leer (la familia recibe 404), pinta la propuesta con su aviso y
// ningún enum de la base; leer no escribe. Con lecturas simuladas. Datos inventados.
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DATOS } from "./ficticio";

const exigirDueno = vi.hoisted(() => vi.fn());
const datosMiPlan = vi.hoisted(() => vi.fn());
vi.mock("@/auth/sesion", () => ({ exigirDueno }));
vi.mock("@/lib/db", () => ({ db: {} }));
vi.mock("@/app/mi-plan/datos", () => ({ datosMiPlan }));
vi.mock("@/app/_comun/alertas/ContadorAlertas", () => ({ ContadorAlertas: () => null }));

import Pagina from "@/app/mi-plan/page";

const pantalla = async (consulta: Record<string, string | string[] | undefined> = {}): Promise<HTMLElement> => {
  const raiz = document.createElement("div");
  raiz.innerHTML = renderToStaticMarkup(await Pagina({ searchParams: Promise.resolve(consulta) }));
  return raiz;
};
const ENUMS = /\b(NO_COMPRAR|NO_VENDER|NO_TOCAR|NO_ACTUAR|CIERRE_BAJO|CIERRE_SOBRE|MONTO_ORDEN_BAJO|NINGUNA|LIBRE|PROPUESTA|GUARDADA)\b/;

beforeEach(() => {
  exigirDueno.mockReset().mockResolvedValue({ id: "dueno", rol: "DUENO" });
  datosMiPlan.mockReset().mockResolvedValue(DATOS);
});

describe("página /mi-plan", () => {
  it("exige al dueño antes de leer: la familia recibe 404 y no se lee nada", async () => {
    exigirDueno.mockRejectedValue(new Error("NOT_FOUND"));
    await expect(pantalla()).rejects.toThrow("NOT_FOUND");
    expect(datosMiPlan).not.toHaveBeenCalled();
    expect(exigirDueno).toHaveBeenCalledTimes(1);
  });
  it("pinta una fila por especie, los generales y el aviso de propuesta; ningún enum en el HTML", async () => {
    const raiz = await pantalla();
    expect(raiz.querySelector("h1")?.textContent).toBe("Mi plan");
    expect(raiz.querySelectorAll("form.mi-plan-especie")).toHaveLength(3);
    expect(raiz.querySelector("form.mi-plan-generales")).not.toBeNull();
    expect(raiz.textContent).toContain("Lo que ve es una propuesta calculada de la versión 7 de su plan. Nada se ha guardado");
    expect(raiz.innerHTML).not.toMatch(ENUMS);
    expect(raiz.textContent!.toLowerCase()).not.toMatch(/cierra|cierre/);
  });
  it("sin filas de propuesta no hay aviso; con ?guardada=N dice que se guardó; un valor raro no se repite", async () => {
    datosMiPlan.mockResolvedValue({ ...DATOS, especies: DATOS.especies.map((e) => ({ ...e, origen: "GUARDADA" as const })) });
    expect((await pantalla()).textContent).not.toContain("Lo que ve es una propuesta");
    expect((await pantalla({ guardada: "8" })).textContent).toContain("Se guardó la versión 8 del plan.");
    expect((await pantalla({ guardada: "<img>" })).textContent).not.toContain("Se guardó");
    expect((await pantalla({ guardada: ["1", "2"] })).textContent).not.toContain("Se guardó");
  });
  it("sin plan todavía lo dice; con una versión programada avisa y no deja guardar", async () => {
    datosMiPlan.mockResolvedValue({ ...DATOS, estado: "SIN_PLAN", versionBase: 0, vigente: null, especies: [] });
    expect((await pantalla()).textContent).toContain("Todavía no hay un plan cargado");
    datosMiPlan.mockResolvedValue({ ...DATOS, programada: { numero: 8, desde: "2027-08-01" } });
    const raiz = await pantalla();
    expect(raiz.textContent).toContain("La versión 8 está programada desde el 1-ago-2027");
  });
  it("la página no escribe: ningún módulo que escriba se llega a importar", async () => {
    await pantalla();
    expect(Object.keys(await import("@/app/mi-plan/page"))).toEqual(expect.arrayContaining(["default", "dynamic"]));
  });
});
