// INV-SPEC-18 · F4 (ROJO) · la pantalla solo muestra un esperado unido a su decreto vigente: `leerEsperadosUnidos(db, instrumentoIds, hoy)` (src/esperados/unidos.ts, NO existe
// aún) lee con `leerDecretosParaEsperados` y `leerEsperados` y une con `unirConDecreto`. Contra la base de PRUEBAS, con la siembra por el camino real (Trii, guardarDecretos,
// recalcularEsperados: tests/integracion/apoyo/esperados-pantalla-siembra.ts) y las filas «malas» insertadas como inv_app REAL (privilegios.sql tal cual, SET LOCAL ROLE inv_app,
// todo en ROLLBACK: tests/integracion/apoyo/inv-app-real.ts).
// CASO OBLIGATORIO: inv_app puede insertar una fila de A con su clave natural LIBRE, su clave real, versión 1 y montos coherentes consigo misma, pero con el decretoId del decreto de B:
// la BASE LA ACEPTA (la base no cruza especies: la defensa es la pantalla) y la unión NO la une, la descarta con ESPECIE_DISTINTA. Las demás variantes, cada una en su prueba, fijan el
// código de descarte que le toca (el orden de la unión es fijo: decreto, clave, especie, tipo, cuota, anuncio, versión, moneda, valor, fechas, monto).
// Lo que no cuenta: SIN_DERECHO, ANULADO y los estados desconocidos no se pintan ni se cuentan; REVISAR se cuenta en `porRevisar` y no se pinta.
// Privacidad: lo descartado se informa SOLO con códigos; ni el resultado de los descartes ni la consola traen ids, claves, nemotécnicos ni valores.
// Estado: ROJO por MÓDULO AUSENTE (@/esperados/unidos); los controles marcados «verde hoy» prueban que la siembra y la base hacen lo que estas pruebas suponen.
// Datos inventados (FICT*); la base debe terminar en `_test`. No corre scripts/integracion.mjs.
import { PrismaClient } from "@prisma/client";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { enSoloLectura } from "@/conciliacion/leer";
import { leerEsperados } from "@/esperados/leer";
import { claveDeEsperado, type EsperadoGuardado } from "@/esperados/planificar";
import { FILA, insertar, intentar, retirar, sqlInsertar, type Valor } from "./apoyo/esperados-filas";
import { enRollbackComoApp, type TxApp } from "./apoyo/inv-app-real";
import {
  BRUTO_AJENO, VALOR_AJENO, cargarLeerUnidos, codigosDe, comoTexto, exigirBasePruebas, iso, repararObsoletos, sembrarEscenario, sembrarObsoletos,
  type Escenario, type Obsoletos, type ResultadoUnionPrueba,
} from "./apoyo/esperados-pantalla-siembra";

const db = new PrismaClient();
let e: Escenario;
let o: Obsoletos;

beforeAll(async () => {
  await exigirBasePruebas(db);
  e = await sembrarEscenario(db, "pantalla");
  o = await sembrarObsoletos(db, e);
}, 180_000);
afterAll(async () => {
  try {
    await repararObsoletos(db, e, o);
  } finally {
    await db.$disconnect();
  }
}, 120_000);

// Todo lo que la lectura escriba en la consola se junta aquí (log, info, warn y error).
const espias = (["log", "info", "warn", "error"] as const).map((m) => vi.spyOn(console, m).mockImplementation(() => undefined));
const consola = (): string => espias.flatMap((s) => s.mock.calls.map((c) => c.map(String).join(" "))).join("\n");
afterEach(() => espias.forEach((s) => s.mockClear()));
afterAll(() => espias.forEach((s) => s.mockRestore()));

const SIN_DATOS = "sin ids ni valores";
/** El texto no trae ninguno de esos datos. */
function sinNinguno(texto: string, datos: readonly string[], que: string): void {
  for (const dato of datos) expect(texto, `${que}: trae «${SIN_DATOS}»`).not.toContain(dato);
}

const contarFilas = async (tx: Pick<PrismaClient, "$queryRawUnsafe">): Promise<number> =>
  (await tx.$queryRawUnsafe<{ n: number }[]>("SELECT count(*)::int AS n FROM movimiento_esperado"))[0]!.n;

/** Las filas vigentes de A y B, por cuota. */
async function vigentes(lector: Parameters<typeof leerEsperados>[0], ...ids: string[]): Promise<readonly EsperadoGuardado[]> {
  return leerEsperados(lector, ids);
}
const deCuota = (filas: readonly EsperadoGuardado[], instrumentoId: string, cuota: number): EsperadoGuardado => {
  const f = filas.find((x) => x.instrumentoId === instrumentoId && x.cuota === cuota);
  if (f === undefined) throw new Error(`la siembra no dejó el esperado de la cuota ${cuota}`);
  return f;
};

/** La fila AJENA (CASO OBLIGATORIO): de A, con la clave natural libre (cuota 4), su clave real, versión 1 y montos coherentes consigo misma, pero con el decretoId del decreto de B. */
const filaAjena = (): Record<string, Valor> =>
  FILA({ instrumentoId: e.a.id, decretoId: e.decretoDeBId }, {
    cuota: 4, fechaAnuncio: e.fechasPasadas.anuncio, fechaDerecho: e.fechasPasadas.ex, fechaPago: e.fechasPasadas.pago, cantidad: 7,
    valorPorAccion: VALOR_AJENO, bruto: BRUTO_AJENO, brutoCop: "69.14", netoCop: "69.14",
  });

/** La versión siguiente de un esperado guardado (retira la vigente y la reemplaza), con los cambios dados. Solo para esperados COP sin retención. */
function siguiente(g: EsperadoGuardado, cambios: Record<string, Valor> = {}): Record<string, Valor> {
  const texto = (d: { toFixed: () => string } | null): string | null => (d === null ? null : d.toFixed());
  return FILA({ instrumentoId: g.instrumentoId, decretoId: g.decretoId }, {
    version: g.version + 1, tipoDividendo: g.tipoDividendo, fechaAnuncio: iso(g.fechaAnuncio), cuota: g.cuota, decretoVersion: g.decretoVersion, estado: "ESPERADO", motivo: null,
    fechaDerecho: iso(g.fechaDerecho), fechaPago: iso(g.fechaPago), cantidad: Number(g.cantidad), cantidadFija: g.cantidadFija, monedaDecreto: g.monedaDecreto,
    valorPorAccion: g.valorPorAccion.toFixed(), bruto: texto(g.bruto), brutoCop: texto(g.brutoCop), retencionCop: null, netoCop: texto(g.netoCop), retencionOrigen: "SIN_DATO",
    retencionTasa: null, trmValor: null, trmDesde: null, provisional: false, ...cambios,
  });
}

/** Como inv_app: retira la versión vigente de `g` e inserta su siguiente con `cambios`; la base debe ACEPTAR la fila (si no, el caso no prueba la unión). */
async function reemplazarComoApp(tx: TxApp, g: EsperadoGuardado, cambios: Record<string, Valor>): Promise<void> {
  expect(await retirar(tx, g.clave, g.version), "se retiró la vigente").toBe(1);
  expect(await intentar(tx, sqlInsertar(siguiente(g, cambios))), "la base ACEPTA la fila reemplazante").toBeNull();
}

const cuotasDe = (r: ResultadoUnionPrueba): number[] => r.unidos.map((u) => u.esperado.cuota).sort((x, y) => x - y);
const sinSembrar = async (): Promise<void> => undefined;
const DATOS_AJENOS = (): string[] => [e.a.id, e.b.id, e.a.nemotecnico, e.b.nemotecnico, e.decretoDeBId, VALOR_AJENO, BRUTO_AJENO, claveAjena()];
const claveAjena = (): string => String(filaAjena()["clave"]);

describe("la siembra y la base hacen lo que estas pruebas suponen (controles, verde hoy)", () => {
  it("A, B y U tienen sus cuatro esperados vigentes, ESPERADO, cada uno apuntando al decreto vigente de su especie", async () => {
    const filas = await vigentes(db, e.a.id, e.b.id, e.u.id);
    const nombre = (id: string): string => (id === e.a.id ? "A" : id === e.b.id ? "B" : "U");
    expect(filas.map((f) => [nombre(f.instrumentoId), f.cuota, f.estado, f.version]).sort()).toEqual([["A", 1, "ESPERADO", 1], ["A", 2, "ESPERADO", 1], ["B", 4, "ESPERADO", 1], ["U", 1, "ESPERADO", 1]]);
    for (const f of filas) {
      const decreto = await db.dividendoDecretado.findFirstOrThrow({ where: { id: f.decretoId }, select: { instrumentoId: true, cuota: true, version: true, reemplazadoEn: true, anulada: true } });
      expect([decreto.instrumentoId, decreto.cuota, decreto.version, decreto.reemplazadoEn, decreto.anulada]).toEqual([f.instrumentoId, f.cuota, f.decretoVersion, null, false]);
    }
    expect(deCuota(filas, e.u.id, 1).monedaDecreto).toBe("USD");
  });

  it("C quedó con su esperado apuntando a una versión RETIRADA del decreto, y D con un decreto vigente ANULADO", async () => {
    const [fc] = await vigentes(db, o.c.id);
    const [fd] = await vigentes(db, o.d.id);
    expect(fc?.estado).toBe("ESPERADO");
    expect((await db.dividendoDecretado.findFirstOrThrow({ where: { id: fc!.decretoId }, select: { reemplazadoEn: true } })).reemplazadoEn).not.toBeNull();
    expect(fd?.estado).toBe("ESPERADO");
    expect((await db.dividendoDecretado.findFirstOrThrow({ where: { instrumentoId: o.d.id, reemplazadoEn: null }, select: { anulada: true } })).anulada).toBe(true);
  });

  it("la BASE ACEPTA como inv_app la fila ajena (A con el decreto de B): la defensa es la pantalla, no la base", async () => {
    await enRollbackComoApp(db, sinSembrar, async (tx) => {
      expect(await intentar(tx, sqlInsertar(filaAjena())), "la base debía aceptarla").toBeNull();
      const dentro = (await leerEsperados(tx, [e.a.id])).filter((f) => f.cuota === 4);
      expect(dentro.map((f) => [f.instrumentoId, f.decretoId, f.version, f.clave])).toEqual([[e.a.id, e.decretoDeBId, 1, claveAjena()]]);
      expect(claveAjena()).toBe(claveDeEsperado({ instrumentoId: e.a.id, tipoDividendo: "ORDINARIO", fechaAnuncio: new Date(`${e.fechasPasadas.anuncio}T00:00:00.000Z`), cuota: 4 }));
    });
  });
});

describe("leerEsperadosUnidos: lo coherente se une, con su hora de cálculo", () => {
  it("A, B y U: los cuatro esperados salen unidos a su decreto, con calculadoEn, sin descartes y sin nada por revisar; vencido = pago anterior a hoy", async () => {
    const leer = await cargarLeerUnidos();
    const r = await enSoloLectura(db, (tx) => leer(tx, [e.a.id, e.b.id, e.u.id], e.hoy));
    expect(r.unidos).toHaveLength(4);
    expect([r.descartados, r.porRevisar]).toEqual([[], 0]);
    for (const u of r.unidos) {
      expect(u.esperado.decretoId).toBe(u.decreto.id);
      expect([u.esperado.cuota, u.esperado.decretoVersion]).toEqual([u.decreto.cuota, u.decreto.version]);
      expect(u.esperado.calculadoEn).toBeInstanceOf(Date);
      expect(Number.isNaN(u.esperado.calculadoEn.getTime())).toBe(false);
    }
    const de = (especie: string, cuota: number) => r.unidos.find((u) => u.esperado.instrumentoId === especie && u.esperado.cuota === cuota)!;
    expect([de(e.a.id, 1).vencido, de(e.a.id, 2).vencido, de(e.b.id, 4).vencido, de(e.u.id, 1).vencido]).toEqual([true, false, true, true]);
    expect(r.unidos.map((u) => u.esperado.clave).sort()).toEqual((await vigentes(db, e.a.id, e.b.id, e.u.id)).map((f) => f.clave).sort());
  });

  it("solo une las especies pedidas, y sin especies no devuelve nada", async () => {
    const leer = await cargarLeerUnidos();
    const soloB = await leer(db, [e.b.id], e.hoy);
    expect(soloB.unidos.map((u) => u.esperado.cuota)).toEqual([4]);
    expect(await leer(db, [], e.hoy)).toEqual({ unidos: [], descartados: [], porRevisar: 0 });
  });

  it("no escribe nada: la tabla tiene las mismas filas antes y después, y corre dentro de una transacción de SOLO LECTURA", async () => {
    const leer = await cargarLeerUnidos();
    const antes = await contarFilas(db);
    await leer(db, [e.a.id, e.b.id, e.u.id, o.c.id, o.d.id], e.hoy);
    await enSoloLectura(db, (tx) => leer(tx, [e.a.id, e.b.id, e.u.id, o.c.id, o.d.id], e.hoy));
    expect(await contarFilas(db)).toBe(antes);
  });

  it("como inv_app la lectura funciona (puede leer calculadoEn) y tampoco escribe", async () => {
    const leer = await cargarLeerUnidos();
    await enRollbackComoApp(db, sinSembrar, async (tx) => {
      const antes = await contarFilas(tx);
      const r = await leer(tx, [e.a.id, e.b.id, e.u.id], e.hoy);
      expect(r.unidos).toHaveLength(4);
      expect(r.unidos.every((u) => u.esperado.calculadoEn instanceof Date)).toBe(true);
      expect(await contarFilas(tx)).toBe(antes);
    });
  });
});

describe("CASO OBLIGATORIO: la fila de A con el decreto de B (la base la acepta; la pantalla no)", () => {
  async function conFilaAjena(instrumentoIds: readonly string[]): Promise<{ resultado: ResultadoUnionPrueba; salida: string }> {
    const leer = await cargarLeerUnidos();
    let resultado!: ResultadoUnionPrueba;
    await enRollbackComoApp(db, sinSembrar, async (tx) => {
      expect(await intentar(tx, sqlInsertar(filaAjena())), "la base ACEPTA la fila ajena").toBeNull();
      resultado = await leer(tx, instrumentoIds, e.hoy);
    });
    return { resultado, salida: consola() };
  }

  it("con A y B leídas, la fila ajena NO se une y se descarta con ESPECIE_DISTINTA (una vez); las tres coherentes de A y B siguen unidas", async () => {
    const { resultado } = await conFilaAjena([e.a.id, e.b.id]);
    expect(codigosDe(resultado)).toEqual(["ESPECIE_DISTINTA"]);
    expect(resultado.descartados).toHaveLength(1);
    expect(resultado.unidos.map((u) => u.esperado.clave)).not.toContain(claveAjena());
    expect(cuotasDe(resultado)).toEqual([1, 2, 4]);
    expect(resultado.porRevisar).toBe(0);
  });

  it("lo descartado se informa solo con códigos: ni el resultado de los descartes ni la consola traen ids, claves, nemotécnicos ni valores", async () => {
    const { resultado, salida } = await conFilaAjena([e.a.id, e.b.id]);
    expect(resultado.descartados).toHaveLength(1);
    sinNinguno(comoTexto(resultado.descartados), DATOS_AJENOS(), "descartados");
    sinNinguno(comoTexto(resultado.porRevisar), DATOS_AJENOS(), "porRevisar");
    sinNinguno(salida, DATOS_AJENOS(), "consola");
    for (const codigo of codigosDe(resultado)) expect(codigo).toMatch(/^[A-Z][A-Z0-9_]*$/);
  });

  it("leyendo solo A (el decreto de B no se lee) la fila ajena tampoco se une: se descarta una vez, con el código que sea, y las dos de A siguen unidas", async () => {
    const { resultado } = await conFilaAjena([e.a.id]);
    expect(resultado.descartados).toHaveLength(1);
    expect(resultado.unidos.map((u) => u.esperado.clave)).not.toContain(claveAjena());
    expect(cuotasDe(resultado)).toEqual([1, 2]);
  });
});

describe("variantes: cada incoherencia se descarta con SU código (como inv_app, la base acepta todas)", () => {
  async function descartaCon(g: (filas: readonly EsperadoGuardado[]) => EsperadoGuardado, cambios: (g: EsperadoGuardado, filas: readonly EsperadoGuardado[]) => Record<string, Valor>): Promise<ResultadoUnionPrueba> {
    const leer = await cargarLeerUnidos();
    let resultado!: ResultadoUnionPrueba;
    await enRollbackComoApp(db, sinSembrar, async (tx) => {
      const filas = await vigentes(tx, e.a.id);
      const original = g(filas);
      await reemplazarComoApp(tx, original, cambios(original, filas));
      resultado = await leer(tx, [e.a.id], e.hoy);
    });
    return resultado;
  }

  it("el decretoId de la cuota 2 en una fila de la cuota 1 de A: CUOTA_DISTINTA", async () => {
    const r = await descartaCon((f) => deCuota(f, e.a.id, 1), (_g, filas) => ({ decretoId: deCuota(filas, e.a.id, 2).decretoId, decretoVersion: 1 }));
    expect(codigosDe(r)).toEqual(["CUOTA_DISTINTA"]);
    expect(cuotasDe(r)).toEqual([2]);
  });

  it("decretoVersion 2 con el decreto vigente en la versión 1: VERSION_DISTINTA", async () => {
    const r = await descartaCon((f) => deCuota(f, e.a.id, 2), () => ({ decretoVersion: 2 }));
    expect(codigosDe(r)).toEqual(["VERSION_DISTINTA"]);
    expect(cuotasDe(r)).toEqual([1]);
  });

  it("el bruto alterado en el último decimal (0,000001): MONTO_INCOHERENTE", async () => {
    const r = await descartaCon((f) => deCuota(f, e.a.id, 1), (g) => ({ bruto: g.bruto!.plus("0.000001").toFixed() }));
    expect(codigosDe(r)).toEqual(["MONTO_INCOHERENTE"]);
    expect(cuotasDe(r)).toEqual([2]);
  });

  it("la fecha de pago falsificada (un día después): FECHAS_DISTINTAS", async () => {
    const r = await descartaCon((f) => deCuota(f, e.a.id, 1), (g) => ({ fechaPago: iso(new Date(g.fechaPago.getTime() + 86_400_000)) }));
    expect(codigosDe(r)).toEqual(["FECHAS_DISTINTAS"]);
    expect(cuotasDe(r)).toEqual([2]);
  });

  it("la fecha de derecho falsificada (un día antes): FECHAS_DISTINTAS", async () => {
    const r = await descartaCon((f) => deCuota(f, e.a.id, 1), (g) => ({ fechaDerecho: iso(new Date(g.fechaDerecho.getTime() - 86_400_000)) }));
    expect(codigosDe(r)).toEqual(["FECHAS_DISTINTAS"]);
    expect(cuotasDe(r)).toEqual([2]);
  });

  it("el valor por acción distinto del decreto (con su bruto coherente consigo mismo): VALOR_DISTINTO", async () => {
    // 100 acciones × 4,291732 = 429,1732: coherente con la fila, no con el decreto (4,291731).
    const r = await descartaCon((f) => deCuota(f, e.a.id, 1), () => ({ valorPorAccion: "4.291732", bruto: "429.173200" }));
    expect(codigosDe(r)).toEqual(["VALOR_DISTINTO"]);
    expect(cuotasDe(r)).toEqual([2]);
  });

  it("el decreto ANULADO vigente: el esperado que sigue apuntando a él se descarta con DECRETO_ANULADO", async () => {
    const leer = await cargarLeerUnidos();
    const anulado = await db.dividendoDecretado.findFirstOrThrow({ where: { instrumentoId: o.d.id, reemplazadoEn: null }, select: { id: true, version: true } });
    let resultado!: ResultadoUnionPrueba;
    await enRollbackComoApp(db, sinSembrar, async (tx) => {
      const [g] = await vigentes(tx, o.d.id);
      await reemplazarComoApp(tx, g!, { decretoId: anulado.id, decretoVersion: anulado.version });
      resultado = await leer(tx, [o.d.id], e.hoy);
    });
    expect(codigosDe(resultado)).toEqual(["DECRETO_ANULADO"]);
    expect(resultado.unidos).toEqual([]);
  });
});

describe("el decreto cambió después de calcular el esperado (camino real, sin tocar la base)", () => {
  it("el esperado de C apunta a una versión RETIRADA del decreto: no se une y se descarta con DECRETO_NO_VIGENTE", async () => {
    const leer = await cargarLeerUnidos();
    const r = await enSoloLectura(db, (tx) => leer(tx, [o.c.id], e.hoy));
    expect(r.unidos).toEqual([]);
    expect(codigosDe(r)).toEqual(["DECRETO_NO_VIGENTE"]);
    expect(r.porRevisar).toBe(0);
  });

  it("una especie sin decretos vigentes que casen con sus esperados no pinta nada y no tumba a las demás: C y A juntas", async () => {
    const leer = await cargarLeerUnidos();
    const r = await leer(db, [o.c.id, e.a.id], e.hoy);
    expect(r.unidos.map((u) => u.esperado.instrumentoId)).not.toContain(o.c.id);
    expect(cuotasDe(r)).toEqual([1, 2]);
    expect(codigosDe(r)).toEqual(["DECRETO_NO_VIGENTE"]);
  });
});

describe("REVISAR se cuenta, SIN_DERECHO y ANULADO no", () => {
  /** Una fila de A con una clave natural libre y sin montos (la forma que la base exige fuera de ESPERADO). */
  const filaSinMontos = (decretoId: string, cuota: number, estado: string, motivo: string | null, cantidad: number): Record<string, Valor> =>
    FILA({ instrumentoId: e.a.id, decretoId }, {
      cuota, fechaAnuncio: e.fechasPasadas.anuncio, fechaDerecho: e.fechasPasadas.ex, fechaPago: e.fechasPasadas.pago, estado, motivo, cantidad, bruto: null, brutoCop: null, netoCop: null,
    });

  it("una fila REVISAR cuenta en porRevisar, no se pinta y no es un descarte", async () => {
    const leer = await cargarLeerUnidos();
    let resultado!: ResultadoUnionPrueba;
    await enRollbackComoApp(db, sinSembrar, async (tx) => {
      const cuota1 = deCuota(await vigentes(tx, e.a.id), e.a.id, 1);
      await insertar(tx, filaSinMontos(cuota1.decretoId, 5, "REVISAR", "DECRETO_REPETIDO", 100));
      resultado = await leer(tx, [e.a.id], e.hoy);
    });
    expect(resultado.porRevisar).toBe(1);
    expect(resultado.descartados).toEqual([]);
    expect(cuotasDe(resultado)).toEqual([1, 2]);
    expect(resultado.unidos.every((u) => u.esperado.estado === "ESPERADO")).toBe(true);
  });

  it("dos filas REVISAR (una por cada motivo) cuentan dos", async () => {
    const leer = await cargarLeerUnidos();
    let resultado!: ResultadoUnionPrueba;
    await enRollbackComoApp(db, sinSembrar, async (tx) => {
      const cuota1 = deCuota(await vigentes(tx, e.a.id), e.a.id, 1);
      await insertar(tx, filaSinMontos(cuota1.decretoId, 5, "REVISAR", "DECRETO_REPETIDO", 100));
      await insertar(tx, filaSinMontos(cuota1.decretoId, 6, "REVISAR", "TENENCIA_NEGATIVA", -3));
      resultado = await leer(tx, [e.a.id], e.hoy);
    });
    expect(resultado.porRevisar).toBe(2);
    expect(resultado.unidos).toHaveLength(2);
  });

  it("SIN_DERECHO y ANULADO no se cuentan ni se pintan ni se descartan", async () => {
    const leer = await cargarLeerUnidos();
    let resultado!: ResultadoUnionPrueba;
    await enRollbackComoApp(db, sinSembrar, async (tx) => {
      const cuota1 = deCuota(await vigentes(tx, e.a.id), e.a.id, 1);
      await insertar(tx, filaSinMontos(cuota1.decretoId, 5, "SIN_DERECHO", null, 0));
      await insertar(tx, filaSinMontos(cuota1.decretoId, 6, "ANULADO", null, 100));
      resultado = await leer(tx, [e.a.id], e.hoy);
    });
    expect([resultado.porRevisar, resultado.descartados]).toEqual([0, []]);
    expect(cuotasDe(resultado)).toEqual([1, 2]);
  });
});
