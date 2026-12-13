// H10-REV B8 · leerAnalisisDelPortafolio: usa el tablero que ya se leyó (si se le pasa) y lee en paralelo lo que no depende de lo demás (la historia y el diario); sin el
// tablero lo lee él; un fallo de cualquier lectura se registra (solo el código) y sale ERROR. Con dobles de los lectores. Datos inventados.
import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ obtenerResumen: vi.fn(), leerEntradas: vi.fn(), leerDiario: vi.fn(), analizar: vi.fn(), fondosDeHistoria: vi.fn(), registrar: vi.fn() }));
vi.mock("@/tablero/datos", () => ({ obtenerResumen: m.obtenerResumen }));
vi.mock("@/proyecciones/leer", () => ({ leerEntradas: m.leerEntradas }));
vi.mock("@/plan/lectura", () => ({ leerDiario: m.leerDiario }));
vi.mock("@/analisis/analizar", () => ({ analizar: m.analizar }));
vi.mock("@/analisis/fondo", () => ({ fondosDeHistoria: m.fondosDeHistoria }));
vi.mock("@/app/_comun/sin-base", () => ({ registrarFalloDeBase: m.registrar }));

import { leerAnalisisDelPortafolio, leerPortafolioDelTablero } from "@/app/operar/hoja/analisis";

const DB = { soy: "la base" } as never;
const HOY = new Date("2027-06-15T00:00:00Z");
const TABLERO_PASADO = { filas: ["pasado"] } as never;
const TABLERO_LEIDO = { filas: ["leido"] } as never;

beforeEach(() => {
  for (const f of Object.values(m)) f.mockReset();
  m.obtenerResumen.mockResolvedValue({ tablero: TABLERO_LEIDO });
  m.leerEntradas.mockResolvedValue({ historia: true, posiciones: [] });
  m.leerDiario.mockResolvedValue({ resultados: new Map([["d1", { id: "d1" }]]) });
  m.fondosDeHistoria.mockReturnValue({ fondos: ["f"], sinValor: [] });
  m.analizar.mockReturnValue({ calculado: true });
});

describe("leerAnalisisDelPortafolio", () => {
  it("con el tablero ya leído: no lo lee otra vez y analiza con ese", async () => {
    const r = await leerAnalisisDelPortafolio(DB, HOY, TABLERO_PASADO);
    expect(m.obtenerResumen).not.toHaveBeenCalled();
    expect(m.analizar).toHaveBeenCalledWith(expect.objectContaining({ tablero: TABLERO_PASADO, hoy: HOY, decisiones: [{ id: "d1" }], fondos: ["f"] }));
    expect(r).toEqual({ tipo: "OK", valor: { calculado: true } });
  });

  it("sin el tablero: lo lee (obtenerResumen) y analiza con el leído", async () => {
    await leerAnalisisDelPortafolio(DB, HOY);
    expect(m.obtenerResumen).toHaveBeenCalledTimes(1);
    expect(m.analizar).toHaveBeenCalledWith(expect.objectContaining({ tablero: TABLERO_LEIDO }));
  });

  it("la historia y el diario se leen a la vez (no uno tras otro)", async () => {
    let soltarHistoria!: (v: unknown) => void;
    m.leerEntradas.mockReturnValue(new Promise((r) => { soltarHistoria = r; }));
    const carga = leerAnalisisDelPortafolio(DB, HOY, TABLERO_PASADO);
    await vi.waitFor(() => expect(m.leerDiario).toHaveBeenCalled());
    soltarHistoria({ historia: true, posiciones: [] });
    expect((await carga).tipo).toBe("OK");
  });

  it("con el tablero sin pasar, el tablero, la historia y el diario se leen a la vez", async () => {
    let soltarResumen!: (v: unknown) => void;
    m.obtenerResumen.mockReturnValue(new Promise((r) => { soltarResumen = r; }));
    const carga = leerAnalisisDelPortafolio(DB, HOY);
    await vi.waitFor(() => { expect(m.leerEntradas).toHaveBeenCalled(); expect(m.leerDiario).toHaveBeenCalled(); });
    soltarResumen({ tablero: TABLERO_LEIDO });
    expect((await carga).tipo).toBe("OK");
  });

  it.each([["la historia", () => m.leerEntradas.mockRejectedValue(new Error("postgres://u:clave@h/db"))], ["el diario", () => m.leerDiario.mockRejectedValue(new Error("x"))], ["el cálculo", () => m.analizar.mockImplementation(() => { throw new Error("x"); })]] as const)(
    "si falla %s: ERROR LECTURA_FALLIDA y se registra sin el mensaje",
    async (_n, romper) => {
      romper();
      expect(await leerAnalisisDelPortafolio(DB, HOY, TABLERO_PASADO)).toEqual({ tipo: "ERROR", codigo: "LECTURA_FALLIDA" });
      expect(m.registrar).toHaveBeenCalledTimes(1);
      expect(m.registrar.mock.calls[0]![0]).toBe("operar-hoja-analisis");
    },
  );

  it("el origen del registro de un fallo es el de la hoja de vida por omisión y el que pase quien llama (el tablero dice «tablero-riesgo»)", async () => {
    m.leerEntradas.mockRejectedValue(new Error("x"));
    await leerPortafolioDelTablero(DB, HOY, TABLERO_PASADO);
    await leerPortafolioDelTablero(DB, HOY, TABLERO_PASADO, "tablero-riesgo");
    expect(m.registrar.mock.calls.map((c) => c[0])).toEqual(["operar-hoja-analisis", "tablero-riesgo"]);
  });
});
