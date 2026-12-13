// La historia de la BVC (E2b-Y) contra la base de PRUEBAS, sin red. NO se corre esta noche: su rojo corre mañana bajo el
// candado de integración (integracion-candado.sh, vitest.integracion.config.ts, solo este archivo).
//  1. `importarCatalogo` y `importarHistoria` con la base real (como dueño, igual que la vía B): NUEVO, IGUAL, DIFIERE,
//     OTRA_FUENTE y RETIRADO; nunca se retira ni se pisa un cierre; el segundo ensayo da NUEVO = 0.
//  2. Lo mismo que inserta `guardarHistoria`, insertado con un rol que NO es dueño (pg_write_all_data, como en
//     precios-integridad.test.ts): los disparadores lo aceptan si trae la verificación que da la certificación de ese día
//     y lo rechazan si no. La vía B corre como dueño y los disparadores no la alcanzan: por eso `guardarHistoria` replica
//     sus reglas, y esta prueba comprueba que la réplica y el disparador dicen lo mismo.
// Especies FICT, precios y fechas inventados (2024 y 2018); cada corrida usa nemotécnicos propios.
import { randomBytes } from "node:crypto";
import { Prisma, PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { leerCsvCierres } from "@/precios/csv-cierres";
import { importarCatalogo } from "@/precios/historia/catalogo";
import { importarHistoria } from "@/precios/historia/importar-historia";
import { idsDe, sembrar, type Ids } from "../ayudas/integridad-precios";

const db = new PrismaClient();
const corrida = Date.now().toString(36).toUpperCase().slice(-5);
const utc = (iso: string) => new Date(`${iso}T00:00:00Z`);
const AHORA = new Date("2024-06-20T23:00:00Z");
const NO_DUENO = "pg_write_all_data";

const csv = (filas: readonly string[]) => {
  const r = leerCsvCierres(new TextEncoder().encode(`nemotecnico,fecha,cierre,volumen\n${filas.join("\n")}\n`));
  if (!r.ok) throw new Error(JSON.stringify(r));
  return r;
};
const filas = async (instrumentoId: string) =>
  (await db.precioCierre.findMany({ where: { instrumentoId }, orderBy: [{ fecha: "asc" }, { traidoEn: "asc" }] })).map((p) => [
    p.fecha.toISOString().slice(0, 10), p.precio.toString(), p.fuente, p.estado, p.reemplazadoEn !== null,
  ]);
const retiradas = (instrumentoId: string) => db.precioCierre.count({ where: { instrumentoId, reemplazadoEn: { not: null } } });

beforeAll(async () => {
  const base = (await db.$queryRaw<{ db: string }[]>`SELECT current_database() AS db`)[0]?.db ?? "";
  if (!base.endsWith("_test")) throw new Error(`Se negó a correr sobre «${base}»`);
});
afterAll(async () => {
  await db.$disconnect();
});

describe("importarCatalogo contra la base", () => {
  const a = `PHC${corrida}A`;
  const b = `PHC${corrida}B`;

  it("crea solo lo que falta (ACCION, nombre = nemotécnico, activa), sin tocar lo que existe, y el segundo ensayo da 0 por crear", async () => {
    const previa = await db.instrumento.create({ data: { tipo: "ACCION", nemotecnico: a, nombre: "Nombre del dueño ficticio", activo: false } });
    const ensayo = await importarCatalogo(db, [a, b], { aplicar: false });
    expect(ensayo).toEqual({ enLista: 2, existentes: 1, creados: 1, aplicado: false });
    expect(await db.instrumento.count({ where: { nemotecnico: b } })).toBe(0);
    expect(await importarCatalogo(db, [a, b], { aplicar: true })).toEqual({ enLista: 2, existentes: 1, creados: 1, aplicado: true });
    expect(await db.instrumento.findFirst({ where: { nemotecnico: b } })).toMatchObject({ tipo: "ACCION", nombre: b, activo: true, moneda: "COP" });
    expect(await db.instrumento.findUniqueOrThrow({ where: { id: previa.id } })).toMatchObject({ nombre: "Nombre del dueño ficticio", activo: false });
    expect(await importarCatalogo(db, [a, b], { aplicar: false })).toMatchObject({ creados: 0 });
  });

  it("encuentra por simboloTrii: la especie de Trii con ese símbolo no se duplica", async () => {
    const c = `PHC${corrida}C`;
    await db.instrumento.create({ data: { tipo: "ACCION", nemotecnico: `PHC${corrida}X`, simboloTrii: c, nombre: "Ficticia Trii" } });
    expect(await importarCatalogo(db, [c], { aplicar: true })).toMatchObject({ existentes: 1, creados: 0 });
    expect(await db.instrumento.count({ where: { nemotecnico: c } })).toBe(0);
  });
});

describe("importarHistoria contra la base", () => {
  const nemo = (s: string) => `PHH${corrida}${s}`;
  let porLotes = ""; // una especie sin lotes: la historia no los exige
  let conVigenteBvc = "";
  const BARRAS = (n: string) => [`${n},2024-06-17,2001.5,30`, `${n},2024-06-18,2002,`, `${n},2024-06-19,2003.25,12`];

  beforeAll(async () => {
    porLotes = (await db.instrumento.create({ data: { tipo: "ACCION", nemotecnico: nemo("A"), nombre: "Ficticia sin lotes" } })).id;
    conVigenteBvc = (await db.instrumento.create({ data: { tipo: "ACCION", nemotecnico: nemo("B"), nombre: "Ficticia con otra fuente" } })).id;
  });

  it("especie sin lotes: el ensayo no escribe; aplicar inserta 3 NUEVO; el segundo ensayo da NUEVO = 0 y todo IGUAL", async () => {
    const ensayo = await importarHistoria(db, csv(BARRAS(nemo("A"))), { ahora: AHORA, aplicar: false });
    expect(ensayo.guardado.clasificaciones).toEqual({ IGUAL: 0, DIFIERE: 0, OTRA_FUENTE: 0, RETIRADO: 0, NUEVO: 3 });
    expect(await filas(porLotes)).toEqual([]);
    const aplicado = await importarHistoria(db, csv(BARRAS(nemo("A"))), { ahora: AHORA, aplicar: true });
    expect(aplicado).toMatchObject({ aplicado: true, sinEspecie: [] });
    expect(aplicado.guardado.fallidas).toEqual([]);
    expect(await filas(porLotes)).toEqual([
      ["2024-06-17", "2001.5", "yahoo", "NO_VERIFICADO", false], ["2024-06-18", "2002", "yahoo", "NO_VERIFICADO", false], ["2024-06-19", "2003.25", "yahoo", "NO_VERIFICADO", false],
    ]);
    const segundo = await importarHistoria(db, csv(BARRAS(nemo("A"))), { ahora: AHORA, aplicar: false });
    expect(segundo.guardado.clasificaciones).toEqual({ IGUAL: 3, DIFIERE: 0, OTRA_FUENTE: 0, RETIRADO: 0, NUEVO: 0 });
  });

  it("nunca pisa: un precio distinto es DIFIERE, un vigente de otra fuente OTRA_FUENTE, una fila retirada RETIRADO; el número de retiradas no cambia", async () => {
    await db.precioCierre.create({ data: { instrumentoId: conVigenteBvc, fecha: utc("2024-06-17"), precio: new Prisma.Decimal("1"), fuente: "yahoo", estado: "NO_VERIFICADO" } });
    await db.precioCierre.create({ data: { instrumentoId: conVigenteBvc, fecha: utc("2024-06-18"), precio: new Prisma.Decimal("2"), fuente: "bvc", estado: "NO_VERIFICADO" } });
    const retirado = await db.precioCierre.create({ data: { instrumentoId: conVigenteBvc, fecha: utc("2024-06-19"), precio: new Prisma.Decimal("3"), fuente: "yahoo", estado: "NO_VERIFICADO" } });
    await db.precioCierre.update({ where: { id: retirado.id }, data: { reemplazadoEn: new Date() } });
    const antes = { filas: await filas(conVigenteBvc), retiradas: await retiradas(conVigenteBvc) };
    const r = await importarHistoria(db, csv(BARRAS(nemo("B"))), { ahora: AHORA, aplicar: true });
    expect(r.guardado.clasificaciones).toEqual({ IGUAL: 0, DIFIERE: 1, OTRA_FUENTE: 1, RETIRADO: 1, NUEVO: 0 });
    expect(await filas(conVigenteBvc)).toEqual(antes.filas);
    expect(await retiradas(conVigenteBvc)).toBe(antes.retiradas);
  });

  it("nunca retira por una omisión: un cierre vigente en un día sin negociación sigue vigente", async () => {
    const id = (await db.instrumento.create({ data: { tipo: "ACCION", nemotecnico: nemo("C"), nombre: "Ficticia omisiones" } })).id;
    await db.precioCierre.create({ data: { instrumentoId: id, fecha: utc("2024-06-17"), precio: new Prisma.Decimal("2001.5"), fuente: "yahoo", estado: "NO_VERIFICADO" } });
    const r = await importarHistoria(db, csv([`${nemo("C")},2024-06-17,2001.5,0`]), { ahora: AHORA, aplicar: true });
    expect(r.guardado.omitidas.SIN_NEGOCIACION).toBe(1);
    expect(await retiradas(id)).toBe(0);
    expect(await filas(id)).toEqual([["2024-06-17", "2001.5", "yahoo", "NO_VERIFICADO", false]]);
  });

  it("un día con certificación de A&V sale VERIFICADO si cuadra (la verificación de siempre)", async () => {
    const id = (await db.instrumento.create({ data: { tipo: "ACCION", nemotecnico: nemo("D"), nombre: "Ficticia verificada" } })).id;
    const usuario = (await db.usuario.create({ data: { email: `dueno-phh-${corrida.toLowerCase()}@ejemplo.invalid`, rol: "DUENO" } })).id;
    const carga = await db.cargaArchivo.create({ data: { tipoFuente: "AV_CERTIFICACION", nombreArchivo: `cert-${corrida}.ficticio.pdf`, sha256: randomBytes(32).toString("hex"), estado: "CARGADO", cargadoPorId: usuario } });
    const cert = await db.certificacion.create({ data: { cargaId: carga.id, fechaCorte: utc("2024-06-18"), saldoEfectivo: new Prisma.Decimal(0) } });
    await db.certificacionPosicion.create({ data: { certificacionId: cert.id, instrumentoId: id, cantidad: 10n, precioValoracion: new Prisma.Decimal("2010"), valorMercado: new Prisma.Decimal("20100") } });
    await importarHistoria(db, csv(BARRAS(nemo("D"))), { ahora: AHORA, aplicar: true });
    expect((await filas(id)).map((f) => f[3])).toEqual(["NO_VERIFICADO", "VERIFICADO", "NO_VERIFICADO"]);
  });
});

describe("lo que inserta guardarHistoria, con un rol que NO es dueño (los disparadores)", () => {
  class Deshacer extends Error {}
  const LECTURAS = `GRANT SELECT ON TABLE precio_cierre, certificacion, certificacion_posicion TO ${NO_DUENO}`;

  /** En una transacción que siempre se deshace: siembra como superusuario y corre `sql` como no dueño; devuelve el error o null. */
  async function comoNoDueno(sql: (ids: Ids) => string): Promise<string | null> {
    const ids = idsDe(randomBytes(4).toString("hex"));
    let error: string | null = null;
    try {
      await db.$transaction(async (tx) => {
        for (const s of sembrar(ids)) await tx.$executeRawUnsafe(s);
        await tx.$executeRawUnsafe(LECTURAS);
        await tx.$executeRawUnsafe(`SET LOCAL ROLE ${NO_DUENO}`);
        try {
          await tx.$executeRawUnsafe(sql(ids));
        } catch (e) {
          error = e instanceof Error ? e.message : String(e);
        }
        throw new Deshacer();
      }, { timeout: 30_000 });
    } catch (e) {
      if (!(e instanceof Deshacer)) throw e;
    }
    return error;
  }
  it("un día sin certificación: yahoo, vigente, NO_VERIFICADO y sin referencia entra (es toda la historia)", async () => {
    expect(await comoNoDueno((ids) => `INSERT INTO precio_cierre (id, "instrumentoId", fecha, precio, fuente, estado) VALUES ('hist-${ids.sufijo}-a', '${ids.inst}', DATE '2018-05-10', 3719.41, 'yahoo', 'NO_VERIFICADO')`)).toBeNull();
  });

  it("un día con certificación que cuadra: entra solo con la verificación que da la certificación (VERIFICADO, referencia y desviación)", async () => {
    const ok = await comoNoDueno((ids) =>
      `INSERT INTO precio_cierre (id, "instrumentoId", fecha, precio, fuente, estado, "fuenteReferencia", "precioReferencia", "desviacionPct") VALUES ('hist-${ids.sufijo}-b', '${ids.inst}', DATE '2018-05-08', 4613.27, 'yahoo', 'VERIFICADO', 'certificacion:2018-05-08', 4613.27, 0)`);
    expect(ok).toBeNull();
    const mentira = await comoNoDueno((ids) => `INSERT INTO precio_cierre (id, "instrumentoId", fecha, precio, fuente, estado) VALUES ('hist-${ids.sufijo}-c', '${ids.inst}', DATE '2018-05-08', 4613.27, 'yahoo', 'NO_VERIFICADO')`);
    expect(mentira).toMatch(/la verificación no es la que da la certificación/);
  });

  it("lo que la historia nunca inserta, el disparador lo rechaza: otra fuente, un día futuro y una fila ya retirada", async () => {
    expect(await comoNoDueno((ids) => `INSERT INTO precio_cierre (id, "instrumentoId", fecha, precio, fuente, estado) VALUES ('hist-${ids.sufijo}-d', '${ids.inst}', DATE '2018-05-10', 1, 'bvc', 'NO_VERIFICADO')`)).toMatch(/solo guarda cierres de yahoo/);
    expect(await comoNoDueno((ids) => `INSERT INTO precio_cierre (id, "instrumentoId", fecha, precio, fuente, estado) VALUES ('hist-${ids.sufijo}-e', '${ids.inst}', (now() + interval '3 days')::date, 1, 'yahoo', 'NO_VERIFICADO')`)).toMatch(/días futuros/);
    expect(await comoNoDueno((ids) => `INSERT INTO precio_cierre (id, "instrumentoId", fecha, precio, fuente, estado, "reemplazadoEn") VALUES ('hist-${ids.sufijo}-f', '${ids.inst}', DATE '2018-05-10', 1, 'yahoo', 'NO_VERIFICADO', now())`)).toMatch(/nace vigente/);
  });
});
