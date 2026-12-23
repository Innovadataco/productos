// INV-SPEC-18 · F4 (ROJO) · seguridad BAJO-3: un esperado descartado (no coincide con su decreto) es la única señal de que alguien tocó la tabla, y hoy no deja ningún rastro (solo el conteo en /dividendos;
// en la hoja, ni eso). CONTRATO DEL VERDE: `datosEsperados` (src/app/dividendos/datos.ts) y `esperadosDeLaHoja` (src/app/operar/hoja/esperados.ts) hacen, si hubo descartes, UN `console.warn` de UN solo argumento:
//   `[esperados] DESCARTADOS CODIGO=n CODIGO=n …`
// con SOLO los códigos de MOTIVOS_DESCARTE y cuántas veces cayó cada uno, en el ORDEN de MOTIVOS_DESCARTE (el de la unión), sin ids, claves, valores, cantidades ni nombres. Sin descartes, NINGÚN warn (tampoco
// por «por revisar» ni con la lista vacía). Un fallo de la lectura sigue siendo un ERROR/mapa vacío con su código propio y sin esta señal. Aquí la unión se dobla (`@/esperados/unidos`) para controlar los códigos;
// esperados-vista.test.ts y esperados-hoja.test.ts prueban lo mismo con la unión real.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FICT_A } from "../esperados/apoyo";
import { resultado, unido, type MotivoOpaco, type ResultadoUnionF4 } from "./apoyo/esperados.ficticio";

const m = vi.hoisted(() => ({ todos: vi.fn(), de: vi.fn() }));
vi.mock("@/esperados/unidos", () => ({ leerTodosLosEsperadosUnidos: m.todos, leerEsperadosUnidos: m.de }));

import { datosEsperados } from "@/app/dividendos/datos";
import { esperadosDeLaHoja } from "@/app/operar/hoja/esperados";

const HOY = new Date("2028-03-16T00:00:00Z");
const FORMATO = /^\[esperados\] DESCARTADOS( [A-Z_]+=\d+)+$/;
/** La base falsa mínima: solo `instrumento.findMany` (datosEsperados pide los nemotécnicos de las especies de los unidos). */
const DB = { instrumento: { findMany: vi.fn(async () => [{ id: FICT_A, nemotecnico: "FICT-A" }]) } } as never;
const DATOS = { instrumento: { id: FICT_A, nemotecnico: "FICT-A", nombre: "Ficticia A" } } as never;

/** Los dos puntos de entrada del registro. Cada uno recibe un resultado de la unión y lo ejecuta. */
const ENTRADAS: readonly (readonly [string, (r: ResultadoUnionF4) => Promise<unknown>])[] = [
  ["datosEsperados (/dividendos)", async (r) => { m.todos.mockResolvedValue(r); return datosEsperados(DB, HOY); }],
  ["esperadosDeLaHoja (la hoja de /operar)", async (r) => { m.de.mockResolvedValue(r); return esperadosDeLaHoja(DB, DATOS, HOY); }],
];

const todoElRegistro = (): string => [console.error, console.warn, console.log, console.info, console.debug].flatMap((f) => vi.mocked(f).mock.calls.map((a) => JSON.stringify(a))).join("\n");
const avisos = (): unknown[][] => vi.mocked(console.warn).mock.calls;

beforeEach(() => {
  m.todos.mockReset();
  m.de.mockReset();
  for (const f of ["warn", "error", "log", "info", "debug"] as const) vi.spyOn(console, f).mockImplementation(() => undefined);
});
afterEach(() => vi.restoreAllMocks());

describe.each(ENTRADAS)("%s", (_nombre, ejecutar) => {
  it("control (hoy): con descartes la función igual devuelve su resultado (la sección o el mapa) y no lanza", async () => {
    await expect(ejecutar(resultado([unido()], ["MONEDA_DISTINTA"]))).resolves.toBeDefined();
  });

  it("sin descartes (lista vacía) no hay ningún console.warn", async () => {
    await ejecutar(resultado([unido()], []));
    expect(avisos()).toEqual([]);
  });

  it("sin unidos ni descartes tampoco", async () => {
    await ejecutar(resultado([], []));
    expect(avisos()).toEqual([]);
  });

  it("«por revisar» solo (sin descartes) no es un descarte: ningún warn", async () => {
    await ejecutar(resultado([unido()], [], 3));
    expect(avisos()).toEqual([]);
  });

  it("con descartes: UN console.warn de UN argumento, con el formato fijo", async () => {
    await ejecutar(resultado([unido()], ["MONTO_INCOHERENTE"]));
    expect(avisos()).toHaveLength(1);
    expect(avisos()[0]).toHaveLength(1);
    expect(String(avisos()[0]![0])).toMatch(FORMATO);
  });

  it("agrupa por código, con su conteo y en el orden de MOTIVOS_DESCARTE (no en el de llegada ni el alfabético)", async () => {
    // Llegada: FECHAS, MONEDA, FECHAS. Orden de MOTIVOS_DESCARTE: MONEDA_DISTINTA (9.º) antes que FECHAS_DISTINTAS (11.º); alfabético sería al revés.
    await ejecutar(resultado([unido()], ["FECHAS_DISTINTAS", "MONEDA_DISTINTA", "FECHAS_DISTINTAS"]));
    expect(avisos()).toEqual([["[esperados] DESCARTADOS MONEDA_DISTINTA=1 FECHAS_DISTINTAS=2"]]);
  });

  it("con todos los motivos juntos sigue siendo UN warn válido, y cada código aparece una vez con su conteo", async () => {
    const todos: MotivoOpaco[] = [
      "DECRETO_NO_VIGENTE", "DECRETO_ANULADO", "CLAVE_DISTINTA", "ESPECIE_DISTINTA", "TIPO_DISTINTO", "CUOTA_DISTINTA", "ANUNCIO_DISTINTO", "VERSION_DISTINTA", "MONEDA_DISTINTA", "VALOR_DISTINTO",
      "FECHAS_DISTINTAS", "MONTO_INCOHERENTE", "MONTO_INCOHERENTE",
    ];
    await ejecutar(resultado([unido()], todos));
    expect(avisos()).toHaveLength(1);
    const linea = String(avisos()[0]![0]);
    expect(linea).toMatch(FORMATO);
    expect(linea.split(" ").slice(2)).toEqual([
      "DECRETO_NO_VIGENTE=1", "DECRETO_ANULADO=1", "CLAVE_DISTINTA=1", "ESPECIE_DISTINTA=1", "TIPO_DISTINTO=1", "CUOTA_DISTINTA=1", "ANUNCIO_DISTINTO=1", "VERSION_DISTINTA=1", "MONEDA_DISTINTA=1",
      "VALOR_DISTINTO=1", "FECHAS_DISTINTAS=1", "MONTO_INCOHERENTE=2",
    ]);
  });

  it("solo en el registro de aviso: nada del descarte sale por console.error, log, info ni debug", async () => {
    await ejecutar(resultado([unido()], ["CLAVE_DISTINTA"]));
    for (const f of [console.error, console.log, console.info, console.debug]) expect(vi.mocked(f).mock.calls.flat().join(" ")).not.toContain("DESCARTADOS");
  });

  it("no filtra ids, claves, valores, cantidades ni nombres de los esperados y decretos (sembrados con marcas únicas)", async () => {
    const u = unido({ decretoId: "fict-decreto-secreto-77", cuota: 9, cantidad: 31337n });
    await ejecutar(resultado([u, unido({ decretoId: "fict-decreto-secreto-78", cuota: 8, cantidad: 4242n })], ["VERSION_DISTINTA", "CLAVE_DISTINTA"]));
    expect(avisos()).toHaveLength(1);
    const registro = todoElRegistro();
    for (const x of ["fict-decreto-secreto-77", "fict-decreto-secreto-78", u.esperado.clave, FICT_A, "FICT-A", "Ficticia A", "31337", "31.337", "4242", "4.242", "17,5", "1.750", "1750"]) {
      expect(registro, `el registro no puede decir «${x}»`).not.toContain(x);
    }
  });

  it("la señal es solo de descartes: dos llamadas seguidas con descartes dan dos warn (uno por llamada, sin acumular)", async () => {
    await ejecutar(resultado([unido()], ["TIPO_DISTINTO"]));
    await ejecutar(resultado([unido()], ["TIPO_DISTINTO", "TIPO_DISTINTO"]));
    expect(avisos()).toEqual([["[esperados] DESCARTADOS TIPO_DISTINTO=1"], ["[esperados] DESCARTADOS TIPO_DISTINTO=2"]]);
  });
});

describe("un fallo de la lectura no se confunde con un descarte", () => {
  it("datosEsperados: la lectura rechaza → ERROR con su texto y ningún warn de descartes", async () => {
    m.todos.mockRejectedValue(new Error("connect ECONNREFUSED postgres://usuario:clave@base.test/db"));
    const s = (await datosEsperados(DB, HOY)) as { tipo: string };
    expect(s.tipo).toBe("ERROR");
    expect(avisos()).toEqual([]);
  });

  it("esperadosDeLaHoja: la lectura rechaza → se propaga y ningún warn de descartes", async () => {
    m.de.mockRejectedValue(new Error("falla de prueba"));
    await expect(esperadosDeLaHoja(DB, DATOS, HOY)).rejects.toThrow("falla de prueba");
    expect(avisos()).toEqual([]);
  });
});
