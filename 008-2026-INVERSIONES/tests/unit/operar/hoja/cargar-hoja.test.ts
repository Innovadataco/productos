// H10 · cargarHoja: lo que une la pantalla con la lectura, con sus condiciones de seguridad (pendientes-hoja.md):
//  - solo entra por `datosDeHoja` (que exige al dueño) y lo deja pasar si lanza (redirección y 404 de Next);
//  - la proyección corre dentro de `conTurno` con la clave `${usuarioId}:hoja`; si el turno se rechaza, la vista lo dice con un texto;
//  - un error de lectura o de armado se registra (solo el código) y la pantalla recibe LECTURA_FALLIDA, nunca el mensaje.
// Con dobles de la lectura y del turno. Datos inventados.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { D, dia, decretoHoja, proximo } from "./ficticio";
import { bytesDeLaVista, TOPE_BYTES_VISTA_HOJA } from "@/app/operar/hoja/tope";
import { datosCompletos, datosSinCierres, HOY, ID } from "./apoyo-vista.ficticio";

const m = vi.hoisted(() => ({
  datosDeHoja: vi.fn(), conTurno: vi.fn(), leerVigentesDelDia: vi.fn(), leerAnalisis: vi.fn(), esperadosDeLaHoja: vi.fn(),
}));
vi.mock("@/app/operar/hoja/datos", () => ({ datosDeHoja: m.datosDeHoja }));
vi.mock("@/app/proyecciones/turno", () => ({ conTurno: m.conTurno }));
vi.mock("@/precios/intradia/vigente", () => ({ leerVigentesDelDia: m.leerVigentesDelDia }));
vi.mock("@/app/operar/hoja/analisis", () => ({ leerAnalisisDelPortafolio: m.leerAnalisis }));
// Esta prueba pasa `DB = {}`: la lectura de los esperados (INV-SPEC-18 · F4) se dobla aquí y se prueba aparte, con una base falsa, en esperados-hoja.test.ts.
vi.mock("@/app/operar/hoja/esperados", () => ({ esperadosDeLaHoja: m.esperadosDeLaHoja }));

import { cargarHoja } from "@/app/operar/hoja/cargar";
import { analisisDe } from "./apoyo-vista.ficticio";

const AHORA = new Date("2027-06-15T20:30:00Z"); // 15:30 en Bogotá
const DB = {} as never;
// Sin argumento pide ID; con `undefined` explícito, pide `undefined` (un parámetro por omisión lo cambiaría).
const pedir = (...a: [unknown?]) => cargarHoja(DB, { usuarioId: "u-dueno", especie: a.length === 0 ? ID : a[0], hoy: HOY, ahora: AHORA });
const barra = { id: "b1", instante: AHORA, precio: D(12.5), secuencia: 0 };

beforeEach(() => {
  vi.restoreAllMocks();
  for (const f of Object.values(m)) f.mockReset();
  m.datosDeHoja.mockResolvedValue({ tipo: "OK", valor: datosCompletos() });
  m.leerVigentesDelDia.mockResolvedValue([barra]);
  m.leerAnalisis.mockResolvedValue({ tipo: "OK", valor: analisisDe() });
  m.esperadosDeLaHoja.mockResolvedValue(new Map());
  m.conTurno.mockImplementation(async (_k: string, _t: number, tarea: () => Promise<unknown>) => ({ ok: true, valor: await tarea() }));
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

describe("sin elegir o con un error de la lectura", () => {
  it.each([[undefined], [""], [null]])("sin `?especie=` (%s): SIN_ELEGIR y no se lee nada", async (e) => {
    expect(await pedir(e)).toEqual({ tipo: "SIN_ELEGIR" });
    expect(m.datosDeHoja).not.toHaveBeenCalled();
  });

  it.each(["ESPECIE_NO_ENCONTRADA", "LECTURA_FALLIDA"] as const)("datosDeHoja da %s: pasa tal cual y no hay turno, ni Yahoo ni análisis", async (codigo) => {
    m.datosDeHoja.mockResolvedValue({ tipo: "ERROR", codigo });
    expect(await pedir()).toEqual({ tipo: "ERROR", codigo });
    expect(m.conTurno).not.toHaveBeenCalled();
    expect(m.leerVigentesDelDia).not.toHaveBeenCalled();
    expect(m.leerAnalisis).not.toHaveBeenCalled();
  });

  it("lo que lanza datosDeHoja (la redirección a /ingresar y el 404 de la familia son excepciones de Next) PASA: no se vuelve un error de carga", async () => {
    const siguiente = Object.assign(new Error("NEXT_NOT_FOUND"), { digest: "NEXT_HTTP_ERROR_FALLBACK;404" });
    m.datosDeHoja.mockRejectedValue(siguiente);
    await expect(pedir()).rejects.toBe(siguiente);
  });

  it("pasa a datosDeHoja el valor crudo de la URL y el día de hoy (la validación del id es de él)", async () => {
    await pedir(["a", "b"]);
    expect(m.datosDeHoja).toHaveBeenCalledWith(DB, ["a", "b"], HOY);
  });
});

describe("la proyección y el riesgo, dentro de conTurno", () => {
  it("un solo turno, con la clave `${usuarioId}:hoja` y el reloj de la carga", async () => {
    await pedir();
    expect(m.conTurno).toHaveBeenCalledTimes(1);
    expect(m.conTurno.mock.calls[0]!.slice(0, 2)).toEqual(["u-dueno:hoja", AHORA.getTime()]);
  });

  it("con turno: la vista trae el renglón y el plegable de la proyección calculados, y el riesgo", async () => {
    const e = await pedir();
    if (e.tipo !== "OK") throw new Error("debía cargar");
    expect(e.vista.proyeccion).toMatchObject({ tipo: "OK" });
    expect(e.vista.renglones.proyeccion.mediana).toMatch(/^\$ /);
    expect(e.vista.comportamiento.riesgo.tipo).toBe("FILA");
  });

  it.each([["EN_VUELO", /en curso/], ["FRECUENCIA", /Muchos cálculos/], ["OCUPADO", /ocupado/i]] as const)("el rechazo %s se mapea a un texto, sin cifras y sin error de carga", async (motivo, texto) => {
    m.conTurno.mockResolvedValue({ ok: false, motivo, reintentarEnS: 7 });
    const e = await pedir();
    if (e.tipo !== "OK") throw new Error("la hoja debía cargar sin proyección");
    expect(e.vista.proyeccion).toMatchObject({ tipo: "RECHAZADA", texto: expect.stringMatching(texto) });
    expect(e.vista.renglones.proyeccion.mediana).toBeNull();
    expect(e.vista.linea.precio).not.toBeNull();
  });
});

describe("el precio de Yahoo del día", () => {
  it("con barra de hoy: su precio y su hora (15:30)", async () => {
    const e = await pedir();
    if (e.tipo !== "OK") throw new Error("debía cargar");
    expect(e.vista.linea).toMatchObject({ precio: "$ 12,5", cuando: "15:30 · hoy" });
    expect(m.leerVigentesDelDia).toHaveBeenCalledWith(DB, ID, HOY);
  });

  it("sin barra de hoy o si la lectura falla: el último cierre con su fecha, y al registro solo el nombre del error", async () => {
    for (const falla of [() => m.leerVigentesDelDia.mockResolvedValue([]), () => m.leerVigentesDelDia.mockRejectedValue(new Error("postgres://u:clave@h/db"))]) {
      falla();
      const e = await pedir();
      if (e.tipo !== "OK") throw new Error("debía cargar");
      expect(e.vista.linea).toMatchObject({ precio: "$ 12", cuando: "cierre del 14-jun-2027" });
    }
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain("clave");
  });

  it("sin cierres ni Yahoo: datos insuficientes y ninguna proyección (el turno igual se toma una vez, sin romper)", async () => {
    m.datosDeHoja.mockResolvedValue({ tipo: "OK", valor: datosSinCierres() });
    m.leerVigentesDelDia.mockResolvedValue([]);
    const e = await pedir();
    if (e.tipo !== "OK") throw new Error("debía cargar");
    expect(e.vista.estado).toBe("DATOS_INSUFICIENTES");
  });
});

describe("fallos", () => {
  it("si el análisis del portafolio no se pudo leer: la hoja sale, con el riesgo dicho en texto", async () => {
    m.leerAnalisis.mockResolvedValue({ tipo: "ERROR", codigo: "LECTURA_FALLIDA" });
    const e = await pedir();
    if (e.tipo !== "OK") throw new Error("debía cargar");
    expect(e.vista.comportamiento.riesgo).toEqual({ tipo: "TEXTO", texto: "No se pudo calcular el riesgo del portafolio." });
  });

  it("un error inesperado al armar se registra (sin el mensaje) y devuelve LECTURA_FALLIDA", async () => {
    m.conTurno.mockRejectedValue(new Error("postgres://u:clave@h/db"));
    expect(await pedir()).toEqual({ tipo: "ERROR", codigo: "LECTURA_FALLIDA" });
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain("clave");
  });
});

describe("H10-REV MEDIO-3 · el guardián de los bytes de la vista", () => {
  const MUCHOS = 50_000;
  const decretos = Array.from({ length: MUCHOS }, (_, k) => decretoHoja({ id: `dec-${k}`, fechaEx: new Date(Date.UTC(2027, 6, 1) + k * 86_400_000), fechaPago: new Date(Date.UTC(2027, 7, 1) + k * 86_400_000) }));
  const proximos = decretos.map((d, k) => proximo({ id: d.id, fechaEx: d.fechaEx, fechaPago: d.fechaPago, referenciaOficial: `sfc:FICT-${k}` }));

  it("con 50.000 decretos que no caben: LECTURA_FALLIDA, se registra (sin cifras ni ids) y no sale la vista", async () => {
    m.datosDeHoja.mockResolvedValue({ tipo: "OK", valor: datosCompletos({ decretos, proximos }) });
    expect(await pedir()).toEqual({ tipo: "ERROR", codigo: "LECTURA_FALLIDA" });
    const registro = JSON.stringify(vi.mocked(console.error).mock.calls);
    expect(registro).toContain("VISTA_DEMASIADO_GRANDE");
    expect(registro).not.toMatch(/dec-\d|sfc:FICT|FICTICIA/);
  }, 60_000);

  it("con 50.000 decretos que la gráfica sí acota (y nada más crece), la hoja sale y pesa menos que el tope", async () => {
    m.datosDeHoja.mockResolvedValue({ tipo: "OK", valor: datosCompletos({ decretos }) });
    const e = await pedir();
    if (e.tipo !== "OK") throw new Error("debía cargar");
    expect(bytesDeLaVista(e.vista)).toBeLessThanOrEqual(TOPE_BYTES_VISTA_HOJA);
    expect(e.vista.grafica.omitidas).toBe(MUCHOS - 1000);
  }, 60_000);

  it("una hoja normal no dispara el guardián (el control negativo)", async () => {
    expect((await pedir()).tipo).toBe("OK");
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain("VISTA_DEMASIADO_GRANDE");
  });
});

describe("H10-REV B8 · lecturas en paralelo y el tablero ya leído", () => {
  const TABLERO = { filas: [], cerradas: [], referencia: null } as never;

  it("el análisis recibe el tablero que la pantalla ya leyó (no lo vuelve a leer)", async () => {
    await cargarHoja(DB, { usuarioId: "u-dueno", especie: ID, hoy: HOY, ahora: AHORA, tablero: TABLERO });
    expect(m.leerAnalisis).toHaveBeenCalledWith(DB, HOY, TABLERO);
  });

  it("sin el tablero (otro llamador), el análisis se arma igual: lo lee él", async () => {
    expect((await pedir()).tipo).toBe("OK");
    expect(m.leerAnalisis).toHaveBeenCalledWith(DB, HOY, undefined);
  });

  it("el precio de Yahoo y el análisis se leen A LA VEZ: el análisis arranca sin esperar a Yahoo", async () => {
    let soltarYahoo!: (v: unknown) => void;
    m.leerVigentesDelDia.mockReturnValue(new Promise((r) => { soltarYahoo = r; }));
    const carga = pedir();
    await vi.waitFor(() => expect(m.leerAnalisis).toHaveBeenCalled());
    expect(m.conTurno, "el turno espera a los dos (necesita el precio)").not.toHaveBeenCalled();
    soltarYahoo([barra]);
    expect((await carga).tipo).toBe("OK");
  });

  it("y el turno espera a los DOS: con el análisis pendiente tampoco arranca", async () => {
    let soltarAnalisis!: (v: unknown) => void;
    m.leerAnalisis.mockReturnValue(new Promise((r) => { soltarAnalisis = r; }));
    const carga = pedir();
    await vi.waitFor(() => expect(m.leerVigentesDelDia).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 20));
    expect(m.conTurno).not.toHaveBeenCalled();
    soltarAnalisis({ tipo: "OK", valor: analisisDe() });
    expect((await carga).tipo).toBe("OK");
  });

  it("nada se lee antes de datosDeHoja (que exige al dueño): ni Yahoo ni el análisis", async () => {
    let soltarDatos!: (v: unknown) => void;
    m.datosDeHoja.mockReturnValue(new Promise((r) => { soltarDatos = r; }));
    const carga = pedir();
    await new Promise((r) => setTimeout(r, 20));
    expect(m.leerVigentesDelDia).not.toHaveBeenCalled();
    expect(m.leerAnalisis).not.toHaveBeenCalled();
    soltarDatos({ tipo: "OK", valor: datosCompletos() });
    expect((await carga).tipo).toBe("OK");
  });

  it("si el análisis falla por dentro (lo captura su lector y devuelve ERROR), la hoja sale igual con el riesgo dicho en texto", async () => {
    m.leerAnalisis.mockResolvedValue({ tipo: "ERROR", codigo: "LECTURA_FALLIDA" });
    const e = await pedir();
    if (e.tipo !== "OK") throw new Error("debía cargar");
    expect(e.vista.comportamiento.riesgo.tipo).toBe("TEXTO");
  });
});
