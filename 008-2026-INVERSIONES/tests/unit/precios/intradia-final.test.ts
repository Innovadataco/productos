// El pedido final del día (--final): guardarCorrecciones, la retención en transacción (primero las correcciones), el ciclo con el cotejo y el
// reporte. Con bases falsas y respuestas fijas inventadas (sin red). Fechas de 2027, especies FICTICIA y precios como 1.000 → 990.
import { readFileSync } from "node:fs";
import path from "node:path";
import { Prisma, type PrismaClient } from "@prisma/client";
import { describe, expect, it } from "vitest";
import { correrCicloIntradia } from "@/precios/intradia/ciclo";
import { depurarIntradia } from "@/precios/intradia/depurar";
import { guardarCorrecciones, type CorreccionAGuardar } from "@/precios/intradia/guardar";
import { reporteCiclo } from "@/precios/intradia/reporte";
import type { BarraDelDia } from "@/precios/intradia/vigente";

const cot = (texto: string): Date => new Date(`${texto.replace(" ", "T")}-05:00`);
const AHORA = cot("2027-02-09 17:10:00");
const segundos = (texto: string): number => cot(texto).getTime() / 1000;

describe("guardarCorrecciones", () => {
  const dbCon = (cuenta: number | Error) => {
    const llamadas: Array<{ data: Array<Record<string, unknown>>; skipDuplicates?: boolean }> = [];
    const db = {
      correccionPrecioIntradia: {
        createMany: async (a: { data: Array<Record<string, unknown>>; skipDuplicates?: boolean }) => {
          llamadas.push(a);
          if (cuenta instanceof Error) throw cuenta;
          return { count: cuenta };
        },
      },
    } as unknown as Pick<PrismaClient, "correccionPrecioIntradia">;
    return { db, llamadas };
  };
  const una: CorreccionAGuardar = { precioIntradiaId: "barra-ficticia-1", instante: cot("2027-02-09 11:00:00"), secuencia: 1, precioAnterior: "1000", precio: "990" };

  it("inserta las correcciones de una especie de una sola vez (una sentencia, atómica), con fuente yahoo y precios exactos, sin ON CONFLICT", async () => {
    const { db, llamadas } = dbCon(2);
    const otra = { ...una, precioIntradiaId: "barra-ficticia-2", precioAnterior: "990.5", precio: "985" };
    expect(await guardarCorrecciones(db, [una, otra])).toBe(2);
    expect(llamadas).toHaveLength(1);
    expect(llamadas[0]!.skipDuplicates).toBeUndefined();
    expect(llamadas[0]!.data).toHaveLength(2);
    expect(llamadas[0]!.data[0]).toMatchObject({ precioIntradiaId: "barra-ficticia-1", instante: una.instante, secuencia: 1, fuente: "yahoo" });
    expect(llamadas[0]!.data[0]!.precioAnterior).toEqual(new Prisma.Decimal("1000"));
    expect(llamadas[0]!.data[0]!.precio).toEqual(new Prisma.Decimal("990"));
    expect(llamadas[0]!.data[1]!.precioAnterior).toEqual(new Prisma.Decimal("990.5"));
    expect(llamadas[0]!.data[0]).not.toHaveProperty("observadaEn");
  });

  it("sin correcciones no toca la base", async () => {
    const { db, llamadas } = dbCon(0);
    expect(await guardarCorrecciones(db, [])).toBe(0);
    expect(llamadas).toEqual([]);
  });

  it("el rechazo de la base se propaga (el ciclo decide qué hacer)", async () => {
    const { db } = dbCon(Object.assign(new Error("correccion_precio_intradia: la secuencia debe ser la siguiente"), { code: "P2004" }));
    await expect(guardarCorrecciones(db, [una])).rejects.toThrow(/secuencia/);
  });
});

describe("depurarIntradia · en una transacción, primero las correcciones", () => {
  const fakeDb = () => {
    const orden: string[] = [];
    const cortes: Record<string, Date> = {};
    const borrar = (nombre: string, cuenta: number) => async (a: { where: { instante: { lt: Date } } }) => (orden.push(nombre), (cortes[nombre] = a.where.instante.lt), { count: cuenta });
    const tx = {
      correccionPrecioIntradia: { deleteMany: borrar("correcciones", 3) },
      precioIntradia: { deleteMany: borrar("barras", 5) },
      precioNegocio: { deleteMany: borrar("negocios", 2) },
    };
    let transacciones = 0;
    const db = { $transaction: async (f: (t: typeof tx) => Promise<unknown>) => (transacciones += 1, f(tx)) } as unknown as Pick<PrismaClient, "$transaction">;
    return { db, orden, cortes, transacciones: () => transacciones };
  };

  it("borra correcciones, luego barras y luego negocios, con el mismo corte, en UNA transacción, y devuelve el total", async () => {
    const { db, orden, cortes, transacciones } = fakeDb();
    expect(await depurarIntradia(db, AHORA, 60)).toBe(10);
    expect(orden).toEqual(["correcciones", "barras", "negocios"]);
    expect(transacciones()).toBe(1);
    expect(cortes.correcciones!.getTime()).toBe(AHORA.getTime() - 60 * 86_400_000 - 3_600_000);
    expect(cortes.barras).toEqual(cortes.correcciones);
    expect(cortes.negocios).toEqual(cortes.correcciones);
  });

  it("con menos de 60 días se niega antes de abrir la transacción", async () => {
    const { db, orden, transacciones } = fakeDb();
    await expect(depurarIntradia(db, AHORA, 59)).rejects.toThrow(RangeError);
    expect(orden).toEqual([]);
    expect(transacciones()).toBe(0);
  });
});

describe("correrCicloIntradia · el pedido final", () => {
  const base = { calendarioBvc: { findMany: async () => [] }, simboloPrecio: { findFirst: async () => null } };
  const especies = [1, 2].map((k) => ({ id: `id-ficticio-${k}`, nemotecnico: `FICTICIAFZ${k}` }));
  const bar = (hhmm: string, precio: number) => ({ ts: segundos(`2027-02-09 ${hhmm}:00`), precio });
  const respuesta = (barras: Array<{ ts: number; precio: number }>, meta: Record<string, unknown> = {}) =>
    new Response(JSON.stringify({ chart: { result: [{ meta: { currency: "COP", ...meta }, timestamp: barras.map((b) => b.ts), indicators: { quote: [{ close: barras.map((b) => b.precio), volume: barras.map(() => 5) }] } }] } }), { status: 200 });
  const vigente = (id: string, hhmm: string, precio: string, secuencia = 0): BarraDelDia => ({ id, instante: cot(`2027-02-09 ${hhmm}:00`), precio: new Prisma.Decimal(precio), secuencia });

  /** Un ciclo con todo inyectado; cada especie tiene su respuesta y sus vigentes. */
  function armar(porEspecie: Record<string, { barras: Array<{ ts: number; precio: number }>; vigentes: BarraDelDia[]; meta?: Record<string, unknown> }>, extra: Record<string, unknown> = {}) {
    const escritas = { barras: [] as Array<[string, string[]]>, correcciones: [] as CorreccionAGuardar[][], negocios: [] as string[], lecturas: [] as string[] };
    let pedido = 0;
    const opciones = {
      buscar: async () => {
        const e = especies[pedido++]!;
        const p = porEspecie[e.id]!;
        return respuesta(p.barras, p.meta);
      },
      ahora: AHORA,
      urlYahoo: "https://query2.finance.yahoo.com",
      pausaMs: 0,
      final: true,
      especies: async () => especies,
      leerVigentes: async (id: string) => (escritas.lecturas.push(id), porEspecie[id]!.vigentes),
      guardar: async (id: string, barras: ReadonlyArray<{ instante: Date }>) => (escritas.barras.push([id, barras.map((b) => b.instante.toISOString())]), barras.length),
      guardarNegocio: async (id: string) => (escritas.negocios.push(id), 1),
      guardarCorrecciones: async (cs: readonly CorreccionAGuardar[]) => (escritas.correcciones.push([...cs]), cs.length),
      ...extra,
    };
    return { correr: () => correrCicloIntradia(base as unknown as PrismaClient, opciones as never), escritas };
  }

  it("FICTICIA-A guardada en 1.000 y Yahoo diciendo 990: una corrección de 1.000 a 990 con secuencia 1 sobre la barra, y se cuenta aparte", async () => {
    const { correr, escritas } = armar({
      "id-ficticio-1": { barras: [bar("11:00", 990)], vigentes: [vigente("barra-1", "11:00", "1000")] },
      "id-ficticio-2": { barras: [bar("11:00", 500)], vigentes: [vigente("barra-2", "11:00", "500")] },
    });
    const r = await correr();
    expect(escritas.correcciones).toEqual([[{ precioIntradiaId: "barra-1", instante: cot("2027-02-09 11:00:00"), secuencia: 1, precioAnterior: "1000", precio: "990" }]]);
    expect(r).toMatchObject({ codigo: 0, peticiones: 2, barrasNuevas: 0, fallidas: [], pedidoFinal: { nuevas: 0, corregidas: 1, ausentes: 0 } });
    expect(escritas.barras).toEqual([]);
  });

  it("la secuencia sigue la cadena: con una corrección ya registrada (vigente 990, secuencia 1) y Yahoo diciendo 985, va 990 → 985 con secuencia 2", async () => {
    const { correr, escritas } = armar({
      "id-ficticio-1": { barras: [bar("11:00", 985)], vigentes: [vigente("barra-1", "11:00", "990", 1)] },
      "id-ficticio-2": { barras: [], vigentes: [] },
    });
    await correr();
    expect(escritas.correcciones[0]).toEqual([{ precioIntradiaId: "barra-1", instante: cot("2027-02-09 11:00:00"), secuencia: 2, precioAnterior: "990", precio: "985" }]);
  });

  it("un segundo pedido final con todo ya reflejado no escribe nada (ni barras, ni correcciones)", async () => {
    const { correr, escritas } = armar({
      "id-ficticio-1": { barras: [bar("11:00", 990)], vigentes: [vigente("barra-1", "11:00", "990", 1)] },
      "id-ficticio-2": { barras: [bar("11:00", 500)], vigentes: [vigente("barra-2", "11:00", "500")] },
    });
    const r = await correr();
    expect(escritas.barras).toEqual([]);
    expect(escritas.correcciones).toEqual([]);
    expect(r.pedidoFinal).toEqual({ nuevas: 0, corregidas: 0, ausentes: 0 });
  });

  it("la barra de las 15:59 que faltaba y la meta de cierre quedan guardadas; solo se mandan las nuevas", async () => {
    const meta = { regularMarketTime: segundos("2027-02-09 16:59:58"), regularMarketPrice: 995 };
    const { correr, escritas } = armar({
      "id-ficticio-1": { barras: [bar("11:00", 1000), bar("15:59", 995)], vigentes: [vigente("barra-1", "11:00", "1000")], meta },
      "id-ficticio-2": { barras: [], vigentes: [] },
    });
    const r = await correr();
    expect(escritas.barras).toEqual([["id-ficticio-1", [cot("2027-02-09 15:59:00").toISOString()]]]);
    expect(escritas.negocios).toEqual(["id-ficticio-1"]);
    expect(r).toMatchObject({ barrasNuevas: 1, negociosNuevos: 1, pedidoFinal: { nuevas: 1, corregidas: 0, ausentes: 0 } });
  });

  it("las barras que Yahoo ya no publica solo se cuentan: no se escribe nada por ellas", async () => {
    const { correr, escritas } = armar({
      "id-ficticio-1": { barras: [bar("11:00", 1000)], vigentes: [vigente("barra-1", "11:00", "1000"), vigente("barra-9", "11:05", "1001"), vigente("barra-10", "11:06", "1002")] },
      "id-ficticio-2": { barras: [], vigentes: [vigente("barra-3", "11:00", "500")] },
    });
    const r = await correr();
    expect(r.pedidoFinal).toEqual({ nuevas: 0, corregidas: 0, ausentes: 3 });
    expect(escritas.barras).toEqual([]);
    expect(escritas.correcciones).toEqual([]);
  });

  it("un rechazo de la base a las correcciones de UNA especie va a fallidas como CORRECCION_RECHAZADA, sin valores, y las demás siguen", async () => {
    const rechazo = Object.assign(new Error("correccion_precio_intradia: el precio anterior debe ser el vigente (1000 → 990)"), { code: "P2004" });
    const { correr, escritas } = armar(
      {
        "id-ficticio-1": { barras: [bar("11:00", 990)], vigentes: [vigente("barra-1", "11:00", "1000")] },
        "id-ficticio-2": { barras: [bar("11:00", 480)], vigentes: [vigente("barra-2", "11:00", "500")] },
      },
      { guardarCorrecciones: async (cs: readonly CorreccionAGuardar[]) => { if (cs[0]!.precioIntradiaId === "barra-1") throw rechazo; return cs.length; } },
    );
    const r = await correr();
    expect(r.fallidas).toEqual([{ instrumentoId: "id-ficticio-1", codigo: "CORRECCION_RECHAZADA" }]);
    expect(JSON.stringify(r)).not.toMatch(/990|1000/);
    expect(r).toMatchObject({ codigo: 3, peticiones: 2, pedidoFinal: { corregidas: 1 } });
    expect(escritas.lecturas).toEqual(["id-ficticio-1", "id-ficticio-2"]);
  });

  it("un fallo de la base que no es un rechazo (conexión caída) corta el ciclo", async () => {
    const { correr } = armar(
      { "id-ficticio-1": { barras: [bar("11:00", 990)], vigentes: [vigente("barra-1", "11:00", "1000")] }, "id-ficticio-2": { barras: [], vigentes: [] } },
      { guardarCorrecciones: async () => { throw Object.assign(new Error("Can't reach database server"), { code: "P1001" }); } },
    );
    await expect(correr()).rejects.toThrow("database server");
  });

  it("sin la opción final el ciclo no lee lo guardado, no registra correcciones y no trae el resumen del pedido final", async () => {
    const { correr, escritas } = armar(
      { "id-ficticio-1": { barras: [bar("11:00", 990)], vigentes: [vigente("barra-1", "11:00", "1000")] }, "id-ficticio-2": { barras: [], vigentes: [] } },
      { final: false },
    );
    const r = await correr();
    expect(escritas.lecturas).toEqual([]);
    expect(escritas.correcciones).toEqual([]);
    expect(r.pedidoFinal).toBeUndefined();
    expect(escritas.barras).toHaveLength(2); // el ciclo de siempre guarda lo que trae (ON CONFLICT DO NOTHING en la base)
  });

  it("el día no hábil sale con 4 también en el pedido final, sin pedir nada", async () => {
    let pedidos = 0;
    const festivo = { calendarioBvc: { findMany: async () => [{ dia: new Date("2027-02-09T00:00:00Z"), esHabil: false }] }, simboloPrecio: { findFirst: async () => null } };
    const r = await correrCicloIntradia(festivo as unknown as PrismaClient, { buscar: async () => (pedidos += 1, new Response("{}")), ahora: AHORA, urlYahoo: "https://query2.finance.yahoo.com", pausaMs: 0, final: true, especies: async () => especies });
    expect(r.codigo).toBe(4);
    expect(pedidos).toBe(0);
  });
});

describe("reporteCiclo · el pedido final", () => {
  const r = { codigo: 0 as const, especies: 3, peticiones: 3, barrasNuevas: 2, negociosNuevos: 1, sinBarras: 0, fallidas: [], sinCalendario: false, avisos: [] };

  it("agrega «Pedido final: N nuevas, M corregidas, K que Yahoo ya no publica» con solo conteos", () => {
    const { lineas } = reporteCiclo({ ...r, pedidoFinal: { nuevas: 2, corregidas: 4, ausentes: 1 } });
    expect(lineas[0]).toBe("Intradía: 3 especies, 3 peticiones, 2 barras nuevas, 1 negocios nuevos, 0 especies sin barras.");
    expect(lineas).toContain("Pedido final: 2 nuevas, 4 corregidas, 1 que Yahoo ya no publica.");
    expect(lineas.join("\n")).not.toMatch(/FICTICIA|\d{3,}\.\d|\$/);
  });

  it("sin pedido final, ninguna línea lo menciona", () => {
    expect(reporteCiclo(r).lineas.join("\n")).not.toMatch(/Pedido final/);
  });

  it("con cero y cero y cero sigue diciéndolo (el pedido corrió)", () => {
    expect(reporteCiclo({ ...r, pedidoFinal: { nuevas: 0, corregidas: 0, ausentes: 0 } }).lineas).toContain("Pedido final: 0 nuevas, 0 corregidas, 0 que Yahoo ya no publica.");
  });

  it("la salida sigue el código del ciclo", () => {
    expect(reporteCiclo({ ...r, codigo: 3, fallidas: [{ instrumentoId: "id-ficticio-1", codigo: "CORRECCION_RECHAZADA" }], pedidoFinal: { nuevas: 0, corregidas: 0, ausentes: 0 } }).codigoSalida).toBe(3);
  });
});

describe("scripts/actualizar-intradia.ts · --final", () => {
  const texto = readFileSync(path.join(__dirname, "..", "..", "..", "scripts", "actualizar-intradia.ts"), "utf8");

  it("acepta --final, lo pasa al ciclo y no se mezcla con --depurar", () => {
    expect(texto).toMatch(/final:\s*\{\s*type:\s*"boolean"\s*\}/);
    expect(texto).toMatch(/final(: true|,|\s*\})/);
    expect(texto).toMatch(/depurar && .*final|final && .*depurar/);
  });
});
