// @vitest-environment jsdom
// H10 · el cableado en /operar: la hoja de vida va ANTES del simulador y solo para el dueño; el `?especie=` llega a `cargarHoja` tal cual (la validación es
// de datosDeHoja); la familia no la carga ni la ve aunque lleve `?especie=`; `?simular=` precarga el simulador con la acción (solo un id que existe en la lista).
// La página se prueba con dobles de la sesión, de los datos y de cargarHoja. Datos inventados.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { armarInforme } from "@/operar/informe/armar";
import { aVistaOperar } from "@/app/operar/serializar";
import { esFechaDeNegocio } from "@/plan/fechas";
import { entradasCompletas, HOY } from "../informe/ficticio";

const exigirSesion = vi.hoisted(() => vi.fn());
const datosDeOperar = vi.hoisted(() => vi.fn());
const cargarHoja = vi.hoisted(() => vi.fn());
const leerConfigIa = vi.hoisted(() => vi.fn());
vi.mock("@/auth/sesion", () => ({ exigirSesion }));
vi.mock("@/ia/config/leer", async (original) => ({ ...(await original<typeof import("@/ia/config/leer")>()), leerConfigIa }));
vi.mock("@/lib/db", () => ({ db: { soy: "la base" } }));
vi.mock("@/app/operar/datos", () => ({ datosDeOperar }));
vi.mock("@/app/operar/hoja/cargar", () => ({ cargarHoja }));

import PaginaOperar from "@/app/operar/page";
import { Operar } from "@/app/operar/Operar";
import { HojaDeVida } from "@/app/operar/hoja/HojaDeVida";
import { TOPE_REINTENTO } from "@/app/operar/hoja/reintento";

const ESPECIES = [{ id: "id-ficticia-a", nemotecnico: "FICTICIA-A", cantidad: "60" }, { id: "id-ficticia-b", nemotecnico: "FICTICIA-B", cantidad: "0" }];
const VISTA = { ...aVistaOperar(armarInforme(entradasCompletas(), HOY)), especies: ESPECIES };
const DUENO = { id: "u-dueno", email: "dueno@ejemplo.invalid", rol: "DUENO" };
const FAMILIA = { id: "u-familia", email: "familia@ejemplo.invalid", rol: "FAMILIA" };
const consulta = (q: Record<string, string | string[] | undefined>) => ({ searchParams: Promise.resolve(q) });
const texto = (el: Element | null | undefined) => (el?.textContent ?? "").replace(/\s+/g, " ").trim();
const props = async (p: Parameters<typeof PaginaOperar>[0]) => (await PaginaOperar(p) as unknown as { props: Record<string, unknown> }).props;

beforeEach(() => {
  exigirSesion.mockResolvedValue(DUENO);
  datosDeOperar.mockResolvedValue(VISTA);
  cargarHoja.mockResolvedValue({ tipo: "SIN_ELEGIR" });
  leerConfigIa.mockResolvedValue(null);
});
afterEach(() => { vi.restoreAllMocks(); for (const f of [exigirSesion, datosDeOperar, cargarHoja, leerConfigIa]) f.mockReset(); });

describe("page.tsx", () => {
  it("el dueño: carga la hoja con su id de usuario, el `?especie=` TAL CUAL, el día de Colombia y el reloj", async () => {
    cargarHoja.mockResolvedValue({ tipo: "ERROR", codigo: "ESPECIE_NO_ENCONTRADA" });
    const p = await props(consulta({ especie: "id-ficticia-a" }));
    const [base, o] = cargarHoja.mock.calls[0]!;
    expect(base).toEqual({ soy: "la base" });
    expect(o).toMatchObject({ usuarioId: "u-dueno", especie: "id-ficticia-a" });
    expect(esFechaDeNegocio(o.hoy)).toBe(true);
    expect(o.ahora).toBeInstanceOf(Date);
    expect(p["hoja"]).toEqual({ tipo: "ERROR", codigo: "ESPECIE_NO_ENCONTRADA" });
  });

  it("un `?especie=` repetido llega como lista y no se adivina cuál (es «no encontrada» para datosDeHoja)", async () => {
    await props(consulta({ especie: ["a", "b"] }));
    expect(cargarHoja.mock.calls[0]![1].especie).toEqual(["a", "b"]);
  });

  it("H10-REV B8 · el tablero que /operar ya leyó pasa a la hoja (no se lee dos veces) y NO viaja a la pantalla dentro de la vista", async () => {
    const TABLERO = { filas: [], cerradas: [], referencia: null };
    datosDeOperar.mockResolvedValue({ ...VISTA, tablero: TABLERO });
    const p = await props(consulta({ especie: "id-ficticia-a" }));
    expect(cargarHoja.mock.calls[0]![1].tablero).toBe(TABLERO);
    expect(p["vista"]).toEqual(VISTA);
    expect(Object.keys(p["vista"] as object)).not.toContain("tablero");
  });

  it("H10-REV B8 · sin el tablero en lo que devuelve datosDeOperar, la hoja se carga igual (lo leerá ella)", async () => {
    await props(consulta({ especie: "id-ficticia-a" }));
    expect(cargarHoja.mock.calls[0]![1].tablero).toBeUndefined();
  });

  it("la familia NO carga la hoja (ni lee nada de ella), aunque traiga `?especie=`", async () => {
    exigirSesion.mockResolvedValue(FAMILIA);
    const p = await props(consulta({ especie: "id-ficticia-a" }));
    expect(cargarHoja).not.toHaveBeenCalled();
    expect(p["hoja"]).toBeUndefined();
  });

  it("lo que lanza cargarHoja (404 de Next, redirección) se propaga; un error de carga ya viene dentro del estado y /operar sigue", async () => {
    const siguiente = Object.assign(new Error("NEXT_NOT_FOUND"), { digest: "NEXT_HTTP_ERROR_FALLBACK;404" });
    cargarHoja.mockRejectedValueOnce(siguiente);
    await expect(PaginaOperar(consulta({ especie: "id-ficticia-a" }))).rejects.toBe(siguiente);
    cargarHoja.mockResolvedValueOnce({ tipo: "ERROR", codigo: "LECTURA_FALLIDA" });
    const html = renderToStaticMarkup(await PaginaOperar(consulta({ especie: "id-ficticia-a" })));
    expect(html).toContain("Informe para operar");
    expect(html).toContain("No se pudo cargar la hoja de vida");
  });

  it("`?simular=` precarga el simulador solo con un id de la lista; otro valor se ignora", async () => {
    expect((await props(consulta({ simular: "id-ficticia-b" })))["simular"]).toBe("id-ficticia-b");
    expect((await props(consulta({ simular: "no-existe" })))["simular"]).toBeUndefined();
    expect((await props(consulta({ simular: ["id-ficticia-a", "id-ficticia-b"] })))["simular"]).toBeUndefined();
    expect((await props(consulta({})))["simular"]).toBeUndefined();
  });

  it("H10-REV MEDIO-2 · `?reintento=` llega a la pantalla como un entero acotado; lo que no es entero (o viene repetido) es 0 y un exceso se acota", async () => {
    expect((await props(consulta({ especie: "id-ficticia-a", reintento: "3" })))["reintento"]).toBe(3);
    for (const malo of ["abc", "-1", "1.5", "1e3", "", " 4", "0x10", ["1", "2"], undefined]) {
      expect((await props(consulta({ reintento: malo })))["reintento"], String(malo)).toBe(0);
    }
    expect((await props(consulta({ reintento: "99999999999999999999" })))["reintento"]).toBe(TOPE_REINTENTO);
    expect((await props(consulta({ reintento: String(TOPE_REINTENTO + 1) })))["reintento"]).toBe(TOPE_REINTENTO);
  });

  it("sin el argumento de la consulta (como las pruebas viejas) sigue funcionando", async () => {
    await expect(PaginaOperar()).resolves.toBeDefined();
  });
});

describe("Operar: dónde va la hoja", () => {
  const pantalla = (o: { soloLectura?: boolean; hoja?: Parameters<typeof HojaDeVida>[0]["estado"]; simular?: string }) => {
    const raiz = document.createElement("div");
    raiz.innerHTML = renderToStaticMarkup(createElement(Operar, { vista: VISTA, soloLectura: o.soloLectura ?? false, ...(o.hoja ? { hoja: o.hoja } : {}), ...(o.simular ? { simular: o.simular } : {}) }));
    return raiz;
  };

  it("la hoja va ANTES del simulador, y el simulador tiene su ancla #simulador", () => {
    const r = pantalla({ hoja: { tipo: "SIN_ELEGIR" } });
    const hoja = r.querySelector("section#hoja")!;
    const sim = r.querySelector("section#simulador")!;
    expect(hoja).not.toBeNull();
    expect(sim.querySelector("#sim-especie")).not.toBeNull();
    expect(hoja.compareDocumentPosition(sim) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("el selector de la hoja trae las mismas especies (tras «Elija una acción», sin hoja) y NO es el del simulador", () => {
    const r = pantalla({ hoja: { tipo: "SIN_ELEGIR" } });
    expect([...r.querySelectorAll<HTMLOptionElement>("section#hoja select[name=especie] option")].map((o) => o.value)).toEqual(["", ...ESPECIES.map((e) => e.id)]);
    expect(r.querySelector("section#hoja #sim-especie")).toBeNull();
    expect(r.querySelectorAll("#sim-especie").length).toBe(1);
  });

  it("solo lectura: no hay hoja, aunque se le pase una (defensa en la pantalla), y el simulador sigue", () => {
    const r = pantalla({ soloLectura: true, hoja: { tipo: "ERROR", codigo: "LECTURA_FALLIDA" } });
    expect(r.querySelector("#hoja, [data-selector-hoja]")).toBeNull();
    expect(texto(r)).not.toContain("hoja de vida");
    expect(r.querySelector("section#simulador")).not.toBeNull();
  });

  it("sin la propiedad `hoja` (como antes) la pantalla es la de siempre", () => {
    expect(pantalla({}).querySelector("#hoja")).toBeNull();
  });

  it("`simular` deja la especie del simulador elegida; sin él, la primera", () => {
    expect(pantalla({ simular: "id-ficticia-b" }).querySelector<HTMLSelectElement>("#sim-especie")!.value).toBe("id-ficticia-b");
    expect(pantalla({}).querySelector<HTMLSelectElement>("#sim-especie")!.value).toBe("id-ficticia-a");
  });
});
