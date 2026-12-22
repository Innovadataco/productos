// INV-SPEC-18 · F3c (ROJO) · N1 de la revisión de seguridad (delta e006a27ff): con la clave de inv_app, una fila con una `clave` REAL (la de un dividendo N1) y campos naturales distintos (N2) pasa las tres
// defensas que hay (el índice de la clave natural, el disparador de la secuencia y el diferido de la sucesora) y, al recalcular N1, el esperado nuevo choca con el índice de la vigente por `clave`:
// 23505, CONFLICTO_CONCURRENTE, y como guardarPlan es UNA transacción, ningún esperado se escribe, para siempre. El arreglo (opción A, en la migración, aún no desplegada): un BEFORE INSERT para todo rol
// que NO sea el dueño exige que `clave` sea el sha256 (hex) del JSON canónico de [tipo, instrumentoId, tipoDividendo, fechaAnuncio 'AAAA-MM-DD', cuota], idéntico byte a byte al de
// `claveDeEsperado` (src/esperados/planificar.ts: JSON.stringify, sin espacios; los textos escapados como to_json(text)::text; la cuota como entero; la fecha con to_char(…, 'YYYY-MM-DD')).
// Contrato de los nombres que fijan estas pruebas:
//   - función `inv_esperados_clave_natural` (SECURITY INVOKER, search_path pg_catalog, public, pg_temp; usa pg_has_role como la de la secuencia: el dueño y el superusuario quedan exentos);
//   - disparador `movimiento_esperado_clave_natural` BEFORE INSERT FOR EACH ROW (su nombre NO termina en `_solo_insercion`);
//   - el rechazo es un check_violation (SQLSTATE 23514) con el texto «la clave no corresponde a sus campos naturales».
// El dueño exento sigue reparando como siempre: retirando la fila falsa (UPDATE de `reemplazadoEn`), sin DDL.
// Las pruebas corren como inv_app REAL (privilegios.sql aplicado tal cual, SET LOCAL ROLE inv_app), todo en ROLLBACK. La ida y vuelta módulo↔base usa filas REALES del módulo (calcularObjetivos,
// planificar y guardarPlan) con identificadores de especie con caracteres raros y fechas de borde, y compara la clave guardada con la que recalcula la base. Datos inventados; fechas de 2027 y 2028. Solo bases *_test.
import { Prisma, PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { calcularObjetivos } from "@/esperados/objetivos";
import { guardarPlan } from "@/esperados/guardar";
import { claveDeEsperado, planificar, type Escritura, type Plan } from "@/esperados/planificar";
import type { ContextoRecalculo } from "@/esperados/contexto";
import type { DecretoDeEsperado, Esperado } from "@/esperados/tipos";
import { D, compra, dia } from "../unit/esperados/apoyo";
import { ANUNCIO, FILA, claveDe, claveFicticia, claveReal, insertar, intentar, intentarCon, rechazado, retirar, sembrarBase, sqlInsertar, unico, versionesDe, type Base } from "./apoyo/esperados-filas";
import { enRollbackComoApp, exigirBaseYSuperusuario, type TxApp } from "./apoyo/inv-app-real";

const db = new PrismaClient();

const CLAVE_NATURAL = /23514[\s\S]*la clave no corresponde a sus campos naturales/;

beforeAll(async () => {
  await exigirBaseYSuperusuario(db);
});
afterAll(async () => {
  await db.$disconnect();
});

/** Un campo natural cambiado a otro valor VÁLIDO (la clave real de la fila original no es la de la nueva). */
const OTRO_CAMPO: ReadonlyArray<readonly [string, (otraEspecie: string) => Record<string, string | number>]> = [
  ["cuota", () => ({ cuota: 7 })],
  ["tipoDividendo", () => ({ tipoDividendo: "EXTRAORDINARIO" })],
  ["fechaAnuncio", () => ({ fechaAnuncio: "2027-03-18" })],
  ["instrumentoId", (otraEspecie) => ({ instrumentoId: otraEspecie })],
];

/** Siembra la base de siempre y una segunda especie (para el campo `instrumentoId`). */
async function sembrarConOtraEspecie(tx: TxApp): Promise<{ b: Base; otraEspecie: string }> {
  const b = await sembrarBase(tx);
  const otra = await tx.instrumento.create({ data: { tipo: "ACCION", nemotecnico: `FICTO${unico().toUpperCase()}`, nombre: "Otra acción ficticia" } });
  return { b, otraEspecie: otra.id };
}

describe("inv_app (no dueño): la clave debe ser el sha256 de sus campos naturales (N1)", () => {
  it("(1) una clave que no corresponde a sus campos (sha256 de nada: sesenta y cuatro «a») se rechaza con 23514", async () => {
    let b!: Base;
    await enRollbackComoApp(db, async (tx) => void (b = await sembrarBase(tx)), async (tx) => {
      rechazado(await intentar(tx, sqlInsertar(FILA(b, { clave: claveFicticia("a") }))), CLAVE_NATURAL, "clave inventada");
    });
  });

  it("(2) los campos naturales de un dividendo real con la clave de OTRO dividendo (la de la cuota 2) se rechazan", async () => {
    let b!: Base;
    await enRollbackComoApp(db, async (tx) => void (b = await sembrarBase(tx)), async (tx) => {
      rechazado(await intentar(tx, sqlInsertar(FILA(b, { cuota: 1, clave: claveDe(b, 2) }))), CLAVE_NATURAL, "natural de la cuota 1 con la clave de la cuota 2");
    });
  });

  it.each(OTRO_CAMPO)("(3) la clave REAL de un dividendo con otro valor en `%s` (el caso N1 exacto) se rechaza", async (_campo, cambio) => {
    let s!: { b: Base; otraEspecie: string };
    await enRollbackComoApp(db, async (tx) => void (s = await sembrarConOtraEspecie(tx)), async (tx) => {
      rechazado(await intentar(tx, sqlInsertar(FILA(s.b, { ...cambio(s.otraEspecie), clave: claveDe(s.b) }))), CLAVE_NATURAL, "clave de N1 con los campos de N2");
    });
  });

  it("(3b) N1 de punta a punta: la fila falsa se rechaza y el recálculo del dividendo real escribe su esperado (hoy: CONFLICTO_CONCURRENTE y nada se escribe)", async () => {
    let b!: Base;
    await enRollbackComoApp(db, async (tx) => void (b = await sembrarBase(tx)), async (tx) => {
      const falso = await intentar(tx, sqlInsertar(FILA(b, { cuota: 7, clave: claveDe(b) })));
      const esperado = objetivoUnico(b);
      const plan: Plan = planificar([esperado], []);
      expect(plan.escrituras).toHaveLength(1);
      expect(plan.escrituras[0]!.clave).toBe(claveDe(b));
      // Con la fila falsa dentro, esto lanza ErrorEsperados(CONFLICTO_CONCURRENTE) (23505 en movimiento_esperado_vigente_key): el bloqueo de N1.
      expect(await guardarPlan(tx, plan)).toEqual({ escritas: 1 });
      expect(await versionesDe(tx, claveDe(b))).toEqual([{ version: 1, vigente: true }]);
      rechazado(falso, CLAVE_NATURAL, "la fila falsa de N1");
    });
  });

  it.each([["ninguno (la base)", null] as const, ...OTRO_CAMPO.map(([campo]) => [campo, campo] as const)])("(4) control: la clave correcta de los campos naturales entra (otro valor en: %s)", async (_nombre, campo) => {
    let s!: { b: Base; otraEspecie: string };
    await enRollbackComoApp(db, async (tx) => void (s = await sembrarConOtraEspecie(tx)), async (tx) => {
      const cambio = campo === null ? {} : OTRO_CAMPO.find(([c]) => c === campo)![1](s.otraEspecie);
      expect(await intentar(tx, sqlInsertar(FILA(s.b, cambio)))).toBeNull();
    });
  });
});

describe("el dueño y el superusuario quedan exentos (su reparación sigue siendo retirar la fila)", () => {
  it("(5) el dueño inserta con una clave arbitraria y la retira con un UPDATE de reemplazadoEn, sin DDL", async () => {
    let b!: Base;
    await enRollbackComoApp(db, async (tx) => {
      b = await sembrarBase(tx);
      await insertar(tx, FILA(b, { cuota: 7, clave: claveFicticia("a") }));
      await insertar(tx, FILA(b, { cuota: 8, clave: claveDe(b) }));
    }, async (tx) => {
      expect(await versionesDe(tx, claveFicticia("a"))).toEqual([{ version: 1, vigente: true }]);
      expect(await versionesDe(tx, claveDe(b))).toEqual([{ version: 1, vigente: true }]);
    });
    await enRollbackComoApp(db, async (tx) => {
      b = await sembrarBase(tx);
      await insertar(tx, FILA(b, { cuota: 8, clave: claveDe(b) }));
      expect(await retirar(tx, claveDe(b), 1)).toBe(1);
      expect(await intentar(tx, "SET CONSTRAINTS movimiento_esperado_retiro_sucesor IMMEDIATE")).toBeNull();
    }, async (tx) => {
      expect(await versionesDe(tx, claveDe(b))).toEqual([{ version: 1, vigente: false }]);
    });
  });

  it("(5b) tras retirar la fila falsa (clave real, campos de otro dividendo), el recálculo del dividendo real entra como la versión 2 de su clave (la v1 retirada cuenta)", async () => {
    let b!: Base;
    await enRollbackComoApp(db, async (tx) => {
      b = await sembrarBase(tx);
      await insertar(tx, FILA(b, { cuota: 7, clave: claveDe(b) }));
      expect(await retirar(tx, claveDe(b), 1)).toBe(1);
    }, async (tx) => {
      expect(await guardarPlan(tx, planificar([objetivoUnico(b)], []))).toEqual({ escritas: 1 });
      expect(await versionesDe(tx, claveDe(b))).toEqual([{ version: 1, vigente: false }, { version: 2, vigente: true }]);
    });
  });
});

// ───────────── Ida y vuelta módulo↔base ─────────────

const DECRETO_ORDINARIO = "ORDINARIO" as const;
type TipoDeDividendo = typeof DECRETO_ORDINARIO | "EXTRAORDINARIO";

/** El esperado del dividendo ORDINARIO de siempre (cuota 1, anuncio 2027-03-17) de la especie de `b`, calculado por el módulo. */
function objetivoUnico(b: Base): Esperado {
  const decreto: DecretoDeEsperado = {
    id: b.decretoId, instrumentoId: b.instrumentoId, tipo: DECRETO_ORDINARIO, cuota: 1, fechaAnuncio: dia(ANUNCIO), valorPorAccion: D("37.91"), moneda: "COP",
    fechaEx: dia("2027-05-12"), fechaPago: dia("2027-05-19"), version: 1, anulada: false, reemplazadoEn: null,
  };
  const [e] = calcularObjetivos(contextoDe([decreto], [b.instrumentoId]), dia("2026-12-22"));
  return e!;
}

/** El contexto mínimo de recalcular: decretos vigentes en pesos, 100 acciones compradas mucho antes, sin pagos reales, sin TRM, sin parámetro y nada guardado. */
function contextoDe(decretos: readonly DecretoDeEsperado[], especies: readonly string[]): ContextoRecalculo {
  return {
    decretos: { vigentes: decretos, anulados: [] },
    movimientos: new Map(especies.map((id) => [id, [compra(dia("2025-01-05"), 100n)]] as const)),
    grupos: [], trmPorFechaDePago: new Map(), trmDePagosReales: new Map(), parametro: null, guardados: [],
  };
}

/** Identificadores de especie con caracteres raros (los que la tabla admite: texto sin el carácter nulo). Cada uno lleva un sufijo único por corrida. */
const IDS_RAROS: readonly string[] = [
  "fict-normal",
  'fict"comillas"dobles',
  "fict'comilla'simple'--;DROP",
  "fict\\barra\\invertida\\",
  "fict-acentuación-ñandú-ÁÉÍÓÚ-üÜ",
  "fict-emoji-😀-𝄞",
  "fict\ttabulador",
  "fict\nsalto\r\nde línea",
  "fict\u0001\u0007\u001b\u001fcontrol",
  "fict con espacios  dobles ",
  "fict%s%%-%d-%1$s",
  "fict$1$$-${x}-$a",
  "fict\u007f\u0080\u2028\u2029\u00a0\u200b",
  "fict/<>&=?#\u0301é",
];

/** Fechas de anuncio de borde: 1 y 28 de febrero de 2027, 1 de marzo, 29 de febrero bisiesto (2028), 31 de diciembre y 1 de enero entre años. */
const FECHAS_BORDE = ["2027-01-01", "2027-02-28", "2027-03-01", "2027-12-31", "2028-01-01", "2028-02-28", "2028-02-29", "2028-12-31"] as const;
const TIPOS: readonly TipoDeDividendo[] = ["ORDINARIO", "EXTRAORDINARIO"];

const masDias = (iso: string, dias: number): Date => new Date(dia(iso).getTime() + dias * 86_400_000);

interface Caso {
  readonly instrumentoId: string;
  readonly tipo: TipoDeDividendo;
  readonly anuncio: string;
  readonly cuota: number;
}

/**
 * Los casos: cada especie rara con las cuotas 1 a 12 (la fecha y el tipo rotan con la especie y la cuota) y una especie más con el producto completo de las ocho fechas de borde y los
 * dos tipos de dividendo. Así cada cuota, cada fecha y cada tipo aparece con varias especies, y cada especie rara con todas las cuotas.
 */
function casosDe(ids: readonly string[], especieDelProducto: string): Caso[] {
  const porCuota = ids.flatMap((instrumentoId, i) =>
    Array.from({ length: 12 }, (_, k): Caso => ({ instrumentoId, tipo: TIPOS[(i + k) % 2]!, anuncio: FECHAS_BORDE[(i + k) % FECHAS_BORDE.length]!, cuota: k + 1 })),
  );
  const producto = FECHAS_BORDE.flatMap((anuncio) => TIPOS.map((tipo): Caso => ({ instrumentoId: especieDelProducto, tipo, anuncio, cuota: 1 })));
  return [...porCuota, ...producto];
}

/** El decreto del que sale cada caso: en pesos, ex 14 días después del anuncio y pago 7 días después de la ex. El id es el de la única fila de decreto de la especie (la llave lo exige). */
const decretoDeCaso = (c: Caso, decretoId: string): DecretoDeEsperado => ({
  id: decretoId, instrumentoId: c.instrumentoId, tipo: c.tipo, cuota: c.cuota, fechaAnuncio: dia(c.anuncio), valorPorAccion: D("37.91"), moneda: "COP",
  fechaEx: masDias(c.anuncio, 14), fechaPago: masDias(c.anuncio, 21), version: 1, anulada: false, reemplazadoEn: null,
});

interface Siembra {
  readonly bases: ReadonlyMap<string, Base>;
  readonly plan: Plan;
  readonly casos: readonly Caso[];
}

/** Siembra una especie por cada id (con su decreto) y arma, con el módulo, el plan de TODOS los casos. */
async function sembrarYPlanificar(tx: TxApp): Promise<Siembra> {
  const sufijo = unico();
  const ids = IDS_RAROS.map((id) => `${id}~${sufijo}`);
  const especieDelProducto = `fict-producto~${sufijo}`;
  const bases = new Map<string, Base>();
  for (const id of [...ids, especieDelProducto]) bases.set(id, await sembrarBase(tx, id));
  const casos = casosDe(ids, especieDelProducto);
  const decretos = casos.map((c) => decretoDeCaso(c, bases.get(c.instrumentoId)!.decretoId));
  const objetivos = calcularObjetivos(contextoDe(decretos, [...bases.keys()]), dia("2026-12-22"));
  return { bases, plan: planificar(objetivos, []), casos };
}

const SQL_CLAVE_QUE_RECALCULA_LA_BASE = Prisma.sql`encode(sha256(convert_to('["DIVIDENDO",' || to_json("instrumentoId")::text || ',' || to_json("tipoDividendo"::text)::text || ',' || to_json(to_char("fechaAnuncio", 'YYYY-MM-DD'))::text || ',' || "cuota"::text || ']', 'UTF8')), 'hex')`;

describe("ida y vuelta módulo↔base: la clave que calcula el módulo es la que recalcula la base", () => {
  it("(6) control: TODAS las filas reales del módulo entran como inv_app (cuotas 1 a 12, ids raros, fechas de borde, los dos tipos) y la clave guardada es la de la base", async () => {
    let s!: Siembra;
    await enRollbackComoApp(db, async (tx) => void (s = await sembrarYPlanificar(tx)), async (tx) => {
      expect(s.plan.escrituras, "el módulo debe planificar un esperado por caso").toHaveLength(s.casos.length);
      expect(s.plan.conteos.nuevos).toBe(s.casos.length);
      expect(await guardarPlan(tx, s.plan)).toEqual({ escritas: s.casos.length });

      const especies = [...s.bases.keys()];
      const guardadas = await tx.$queryRaw<{ clave: string; instrumentoId: string; tipoDividendo: string; fechaAnuncio: string; cuota: number; recalculada: string }[]>`
        SELECT clave, "instrumentoId", "tipoDividendo"::text AS "tipoDividendo", to_char("fechaAnuncio", 'YYYY-MM-DD') AS "fechaAnuncio", cuota::int AS cuota, ${SQL_CLAVE_QUE_RECALCULA_LA_BASE} AS recalculada
        FROM movimiento_esperado WHERE "instrumentoId" IN (${Prisma.join(especies)}) AND "reemplazadoEn" IS NULL`;
      expect(guardadas).toHaveLength(s.casos.length);
      expect(guardadas.filter((g) => g.clave !== g.recalculada).map((g) => `${JSON.stringify(g.instrumentoId)} ${g.tipoDividendo} ${g.fechaAnuncio} cuota ${g.cuota}`), "claves distintas a la que recalcula la base").toEqual([]);
      for (const g of guardadas) expect(g.clave).toBe(claveReal({ instrumentoId: g.instrumentoId, tipoDividendo: g.tipoDividendo, fechaAnuncio: g.fechaAnuncio, cuota: g.cuota }));
      // Cada caso quedó con la clave de claveDeEsperado: ni uno solo cambió de identidad al pasar por la base.
      expect(new Set(guardadas.map((g) => g.clave))).toEqual(new Set(s.plan.escrituras.map((e) => claveDeEsperado(e.esperado))));
    });
  });

  it("(6b) cada especie rara: la MISMA fila real del módulo con la clave alterada en un carácter se rechaza (el control de arriba no pasa por no mirar)", async () => {
    let s!: Siembra;
    await enRollbackComoApp(db, async (tx) => void (s = await sembrarYPlanificar(tx)), async (tx) => {
      const primeraDeCada = new Map<string, Escritura>();
      for (const e of s.plan.escrituras) if (!primeraDeCada.has(e.esperado.instrumentoId)) primeraDeCada.set(e.esperado.instrumentoId, e);
      expect(primeraDeCada.size).toBe(s.bases.size);
      const aceptadas: string[] = [];
      const sinMensaje: string[] = [];
      for (const e of primeraDeCada.values()) {
        const x = e.esperado;
        const alterada = `${e.clave.slice(0, 63)}${e.clave.endsWith("0") ? "1" : "0"}`;
        const error = await intentarCon(tx, () => tx.movimientoEsperado.create({
          data: {
            tipo: "DIVIDENDO", clave: alterada, version: 1, instrumentoId: x.instrumentoId, tipoDividendo: x.tipoDividendo, fechaAnuncio: x.fechaAnuncio, cuota: x.cuota,
            decretoId: x.decretoId, decretoVersion: x.decretoVersion, estado: x.estado, motivo: x.motivo, fechaDerecho: x.fechaDerecho, fechaPago: x.fechaPago, cantidad: x.cantidad,
            cantidadFija: x.cantidadFija, monedaDecreto: x.monedaDecreto, valorPorAccion: x.valorPorAccion, bruto: x.bruto, brutoCop: x.brutoCop, retencionCop: x.retencionCop,
            netoCop: x.netoCop, retencionOrigen: x.retencionOrigen, retencionTasa: x.retencionTasa, trmValor: x.trmValor, trmDesde: x.trmDesde, provisional: x.provisional,
          },
          select: { id: true },
        }));
        if (error === null) aceptadas.push(JSON.stringify(x.instrumentoId));
        else if (!/la clave no corresponde a sus campos naturales/.test(error)) sinMensaje.push(`${JSON.stringify(x.instrumentoId)}: ${error.slice(0, 160)}`);
      }
      expect(aceptadas, "especies cuya fila con la clave alterada la base ACEPTÓ (debía rechazarla)").toEqual([]);
      expect(sinMensaje, "rechazos por otra razón que la clave").toEqual([]);
    });
  });
});

// ───────────── Mutación de la función: la ida y vuelta de arriba MUERDE si el formato de la base se aparta del del módulo ─────────────

/** Inserta, como inv_app, UNA fila real del módulo por especie (con su clave de claveDeEsperado) y clasifica el resultado de cada una. */
async function insertarUnaRealPorEspecie(tx: TxApp, s: Siembra): Promise<{ total: number; aceptadas: string[]; rechazadasPorClave: string[]; otras: string[] }> {
  const primeraDeCada = new Map<string, Escritura>();
  for (const e of s.plan.escrituras) if (!primeraDeCada.has(e.esperado.instrumentoId)) primeraDeCada.set(e.esperado.instrumentoId, e);
  const resultado = { total: primeraDeCada.size, aceptadas: [] as string[], rechazadasPorClave: [] as string[], otras: [] as string[] };
  for (const e of primeraDeCada.values()) {
    const x = e.esperado;
    const error = await intentarCon(tx, () => tx.movimientoEsperado.create({
      data: {
        tipo: "DIVIDENDO", clave: e.clave, version: 1, instrumentoId: x.instrumentoId, tipoDividendo: x.tipoDividendo, fechaAnuncio: x.fechaAnuncio, cuota: x.cuota,
        decretoId: x.decretoId, decretoVersion: x.decretoVersion, estado: x.estado, motivo: x.motivo, fechaDerecho: x.fechaDerecho, fechaPago: x.fechaPago, cantidad: x.cantidad,
        cantidadFija: x.cantidadFija, monedaDecreto: x.monedaDecreto, valorPorAccion: x.valorPorAccion, bruto: x.bruto, brutoCop: x.brutoCop, retencionCop: x.retencionCop,
        netoCop: x.netoCop, retencionOrigen: x.retencionOrigen, retencionTasa: x.retencionTasa, trmValor: x.trmValor, trmDesde: x.trmDesde, provisional: x.provisional,
      },
      select: { id: true },
    }));
    const nombre = JSON.stringify(x.instrumentoId);
    if (error === null) resultado.aceptadas.push(nombre);
    else if (/la clave no corresponde a sus campos naturales/.test(error)) resultado.rechazadasPorClave.push(nombre);
    else resultado.otras.push(`${nombre}: ${error.slice(0, 160)}`);
  }
  return resultado;
}

/** Reemplaza (CREATE OR REPLACE, como el dueño) el cuerpo de la función por el original con `cambio` aplicado; el cambio debe CAMBIAR el texto (si no, la mutación no muerde y la prueba lo dice). */
async function mutarFuncion(tx: TxApp, cambio: (cuerpo: string) => string): Promise<void> {
  const filas = await tx.$queryRawUnsafe<{ prosrc: string }[]>(`SELECT prosrc FROM pg_proc WHERE proname = 'inv_esperados_clave_natural' AND pronamespace = 'public'::regnamespace`);
  const original = filas[0]!.prosrc;
  const mutado = cambio(original);
  expect(mutado, "la mutación no cambió el cuerpo de la función").not.toBe(original);
  expect(mutado).not.toContain("$mut$");
  await tx.$executeRawUnsafe(`CREATE OR REPLACE FUNCTION "inv_esperados_clave_natural"() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $mut$${mutado}$mut$`);
}

describe("mutación de inv_esperados_clave_natural: con otro formato la ida y vuelta (filas reales del módulo) FALLA; con la función original pasa", () => {
  it("(7) control positivo: con la función original TODAS las filas reales (una por especie, ids raros incluidos) entran y ninguna se rechaza", async () => {
    let s!: Siembra;
    await enRollbackComoApp(db, async (tx) => void (s = await sembrarYPlanificar(tx)), async (tx) => {
      const r = await insertarUnaRealPorEspecie(tx, s);
      expect(r.total).toBe(s.bases.size);
      expect(r.rechazadasPorClave, "rechazos de filas legítimas con la función original").toEqual([]);
      expect(r.otras).toEqual([]);
      expect(r.aceptadas).toHaveLength(r.total);
    });
  });

  const TODAS = "todas" as const;
  const ALGUNA = "alguna" as const;
  it.each([
    ["un espacio tras cada coma del JSON", TODAS, (c: string) => c.replaceAll("',' ||", "', ' ||")],
    ["la fecha como DD/MM/AAAA", TODAS, (c: string) => c.replace("'YYYY-MM-DD'", "'DD/MM/YYYY'")],
    ["la cuota como texto JSON entre comillas", TODAS, (c: string) => c.replace('|| NEW."cuota"::text ||', '|| pg_catalog.to_json(NEW."cuota"::text)::text ||')],
    ["sin el primer elemento (el tipo)", TODAS, (c: string) => c.replace("pg_catalog.to_json(NEW.\"tipo\")::text || ',' || ", "")],
    ["el id de la especie sin los escapes de JSON (comillas crudas)", ALGUNA, (c: string) => c.replace('pg_catalog.to_json(NEW."instrumentoId")::text', `'"' || NEW."instrumentoId" || '"'`)],
  ] as const)("(7b) variante: %s", async (_nombre, alcance, cambio) => {
    let s!: Siembra;
    await enRollbackComoApp(db, async (tx) => {
      s = await sembrarYPlanificar(tx);
      await mutarFuncion(tx, cambio);
    }, async (tx) => {
      const r = await insertarUnaRealPorEspecie(tx, s);
      expect(r.otras, "rechazos por otra razón que la clave").toEqual([]);
      if (alcance === TODAS) {
        expect(r.aceptadas, "la variante dejó pasar filas legítimas: la ida y vuelta no la ve").toEqual([]);
        expect(r.rechazadasPorClave).toHaveLength(r.total);
      } else {
        expect(r.rechazadasPorClave.length, "la variante no rechazó ninguna especie con caracteres que JSON escapa").toBeGreaterThan(0);
        expect(r.rechazadasPorClave.some((n) => n.includes("comillas"))).toBe(true);
      }
    });
  });
});

describe("guardarPlan como inv_app sigue verde con la clave exigida (guarda: verde a propósito)", () => {
  it("una escritura NUEVA, una VERSION sobre ella y una NUEVA sobre una clave con historia (la v1 retirada) pasan, con claves del módulo", async () => {
    let b!: Base;
    await enRollbackComoApp(db, async (tx) => void (b = await sembrarBase(tx)), async (tx) => {
      const e1 = objetivoUnico(b);
      const clave = claveDeEsperado(e1);
      expect(clave).toBe(claveDe(b));
      expect(await guardarPlan(tx, planificar([e1], []))).toEqual({ escritas: 1 });
      const cambiado: Esperado = { ...e1, cantidad: 120n, bruto: new Prisma.Decimal("4549.20"), brutoCop: new Prisma.Decimal("4549.20"), netoCop: new Prisma.Decimal("4549.20") };
      const vigente = { ...e1, clave, version: 1 };
      // guardarPlan deja el disparador diferido en IMMEDIATE hasta el final de la transacción (una transacción por llamada en producción): aquí se devuelve a DEFERRED entre llamadas.
      await tx.$executeRawUnsafe("SET CONSTRAINTS movimiento_esperado_retiro_sucesor DEFERRED");
      expect(await guardarPlan(tx, planificar([cambiado], [vigente]))).toEqual({ escritas: 1 });
      expect(await versionesDe(tx, clave)).toEqual([{ version: 1, vigente: false }, { version: 2, vigente: true }]);
      await tx.$executeRawUnsafe("SET CONSTRAINTS movimiento_esperado_retiro_sucesor DEFERRED");
      expect(await retirar(tx, clave, 2)).toBe(1);
      expect(await guardarPlan(tx, planificar([e1], []))).toEqual({ escritas: 1 });
      expect(await versionesDe(tx, clave)).toEqual([{ version: 1, vigente: false }, { version: 2, vigente: false }, { version: 3, vigente: true }]);
    });
  });
});
