// INV-SPEC-18 · F4 · ROJO · BAJO-1 de la revisión de seguridad (e6b779e8c, hallazgo 1) en INTEGRACIÓN: con la clave de inv_app REAL (privilegios.sql tal cual, SET LOCAL ROLE inv_app, todo en ROLLBACK)
// se inserta un esperado USD con provisional=true y una TRM OFICIAL REAL (sembrada por el dueño en valor_serie_oficial) que NO es la de un provisional: la que empieza DESPUÉS del pago o la que ya
// CUBRE el pago. La BASE LO ACEPTA (solo exige coherencia interna: pesos con trm, neto = bruto − retención…) y la UNIÓN debe DESCARTARLO con TRM_INCOHERENTE (hoy lo une: el rojo).
// Contrato del verde: rama provisional=true exige trmDesde ≤ día de pago Y vigencia.hasta < día de pago (hasta nulo descarta). El control legítimo (la TRM 14-16 de mayo, el pago el 19) se une, hoy y después.
// La siembra del dueño (en la misma transacción): una especie con un decreto en pesos (cuota 1) y su esperado bueno, un decreto en dólares (cuota 2, pago el 19) y TRES vigencias de TRM ficticias:
// V1 14-16 (termina antes del pago: la de un provisional), V2 17-21 (cubre el pago) y V3 22-24 (empieza después del pago; las vigencias no se solapan). Datos inventados (FICT*); la base debe terminar en `_test`.
// Contra la base `inversiones_spec18b_test`, de a un archivo:
//   DATABASE_URL=postgresql://inversiones:inversiones_dev@localhost:5438/inversiones_spec18b_test?schema=public npx --no-install vitest run -c vitest.integracion.config.ts tests/integracion/esperados-pantalla-provisional.test.ts
import { createHash } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { fechaEnBogota } from "@/precios/horario";
import { ANUNCIO, EX, FILA, PAGO, insertar, intentar, sembrarBase, sqlInsertar, unico, type Base, type Valor } from "./apoyo/esperados-filas";
import { enRollbackComoApp, exigirBaseYSuperusuario, type TxApp } from "./apoyo/inv-app-real";
import { cargarLeerUnidos, codigosDe } from "./apoyo/esperados-pantalla-siembra";

const db = new PrismaClient();
const hoy = fechaEnBogota(new Date());

beforeAll(async () => {
  await exigirBaseYSuperusuario(db);
});
afterAll(async () => {
  await db.$disconnect();
});

interface Vigencia {
  readonly desde: string;
  readonly hasta: string;
  readonly valor: string;
}
/** V1 termina antes del pago (el 19); V2 lo cubre (empieza el 17 y rige hasta el 21); V3 empieza después del pago. */
const V1: Vigencia = { desde: "2027-05-14", hasta: "2027-05-16", valor: "3940.50" };
const V2: Vigencia = { desde: "2027-05-17", hasta: "2027-05-21", valor: "3950.25" };
const V3: Vigencia = { desde: "2027-05-22", hasta: "2027-05-24", valor: "3960.75" };

interface Siembra {
  readonly b: Base;
  readonly decretoUsdId: string;
}

async function sembrarTrm(tx: TxApp, v: Vigencia): Promise<void> {
  await tx.$executeRawUnsafe(
    `INSERT INTO valor_serie_oficial (id, serie, desde, hasta, valor, fuente) VALUES ('trm-prov-${unico()}', 'TRM', DATE '${v.desde}', DATE '${v.hasta}', ${v.valor}, 'sfc:ficticia-provisional')`,
  );
}

/** La siembra completa: especie con decreto COP (cuota 1) y su esperado bueno, decreto USD (cuota 2) con su fila de origen, y las tres vigencias de la TRM. */
async function sembrar(tx: TxApp): Promise<Siembra> {
  const b = await sembrarBase(tx);
  await insertar(tx, FILA(b));
  const u = await tx.usuario.create({ data: { email: `esperados-prov-${unico()}@ejemplo.invalid`, rol: "DUENO" } });
  const carga = await tx.cargaArchivo.create({ data: { tipoFuente: "REGISTRO_DECRETOS", nombreArchivo: "decretos-usd.ficticio.csv", sha256: "e".repeat(64), estado: "CARGADO", cargadoPorId: u.id } });
  const claveNatural = createHash("sha256").update(JSON.stringify(["REGISTRO_DECRETOS", b.instrumentoId, "ORDINARIO", ANUNCIO, 2, 1])).digest("hex");
  const fila = await tx.filaFuente.create({ data: { tipoFuente: "REGISTRO_DECRETOS", claveNatural, ocurrencia: 1, primeraCargaId: carga.id, primeraFilaNo: 2, crudo: { ficticio: true } } });
  const decretoUsdId = `dd-usd-prov-${unico()}`;
  await tx.$executeRaw`INSERT INTO "dividendo_decretado" ("id", "instrumentoId", "tipo", "valorPorAccion", "fechaPago", "referenciaOficial", "filaFuenteId", "fechaAnuncio", "cuota", "fechaEx", "version", "anulada", "moneda")
     VALUES (${decretoUsdId}, ${b.instrumentoId}, 'ORDINARIO'::"TipoDividendo", 0.2, ${PAGO}::date, 'https://www.superfinanciera.gov.co/ficticio/decreto?id=1239', ${fila.id}, ${ANUNCIO}::date, 2, ${EX}::date, 1, false, 'USD'::"Moneda")`;
  for (const v of [V1, V2, V3]) await sembrarTrm(tx, v);
  return { b, decretoUsdId };
}

/** Un esperado en dólares PROVISIONAL (cuota 2) como inv_app, con la TRM de `v` y los pesos coherentes con ella (20 USD × valor). La base debe ACEPTARLO. */
async function insertarProvisional(tx: TxApp, s: Siembra, v: Vigencia, cambios: Record<string, Valor> = {}): Promise<void> {
  const pesos = (20 * Number(v.valor)).toFixed(2);
  const fila = FILA({ instrumentoId: s.b.instrumentoId, decretoId: s.decretoUsdId }, {
    cuota: 2, monedaDecreto: "USD", valorPorAccion: "0.2", bruto: "20.000000", brutoCop: pesos, netoCop: pesos, trmValor: v.valor, trmDesde: v.desde, provisional: true, ...cambios,
  });
  expect(await intentar(tx, sqlInsertar(fila)), "la BASE ACEPTA el provisional (coherente por dentro)").toBeNull();
}

/** Lo que la unión dice de la especie de la siembra. */
async function unidas(tx: TxApp, s: Siembra): Promise<{ readonly cuotas: number[]; readonly codigos: string[]; readonly porRevisar: number }> {
  const leer = await cargarLeerUnidos();
  const r = await leer(tx, [s.b.instrumentoId], hoy);
  return { cuotas: r.unidos.map((u) => u.esperado.cuota).sort((x, y) => x - y), codigos: codigosDe(r), porRevisar: r.porRevisar };
}

describe("BAJO-1: un provisional=true con una TRM oficial REAL que no es la de un provisional", () => {
  const FALSOS: readonly (readonly [string, Vigencia])[] = [
    ["la TRM que empieza DESPUÉS del pago (22-24 de mayo, pago el 19): desde > pago", V3],
    ["la TRM que ya CUBRE el pago (17-21 de mayo, pago el 19): debía salir provisional=false", V2],
  ];

  it.each(FALSOS.map((f) => [f[0], f[1]] as const))("la base acepta y la unión descarta con TRM_INCOHERENTE: %s", async (_nombre, vigencia) => {
    let s!: Siembra;
    await enRollbackComoApp(db, async (tx) => void (s = await sembrar(tx)), async (tx) => {
      expect(await unidas(tx, s), "antes: solo el esperado bueno de la cuota 1").toEqual({ cuotas: [1], codigos: [], porRevisar: 0 });
      await insertarProvisional(tx, s, vigencia);
      expect(await unidas(tx, s), "la cuota 1 (buena) sigue; la 2 (provisional con TRM ajena) se descarta").toEqual({ cuotas: [1], codigos: ["TRM_INCOHERENTE"], porRevisar: 0 });
    });
  });

  it("(control) el provisional legítimo (la TRM 14-16 de mayo termina antes del pago, con sus pesos) se une", async () => {
    let s!: Siembra;
    await enRollbackComoApp(db, async (tx) => void (s = await sembrar(tx)), async (tx) => {
      await insertarProvisional(tx, s, V1);
      expect(await unidas(tx, s)).toEqual({ cuotas: [1, 2], codigos: [], porRevisar: 0 });
    });
  });

  it("(control) con la TRM que cubre el pago y provisional=false (la de verdad) también se une: la regla solo acota el provisional", async () => {
    let s!: Siembra;
    await enRollbackComoApp(db, async (tx) => void (s = await sembrar(tx)), async (tx) => {
      await insertarProvisional(tx, s, V2, { provisional: false });
      expect(await unidas(tx, s)).toEqual({ cuotas: [1, 2], codigos: [], porRevisar: 0 });
    });
  });

  it("(control) el valor sigue cruzándose: un provisional con la ventana legítima pero un trmValor que no es el oficial se descarta", async () => {
    let s!: Siembra;
    await enRollbackComoApp(db, async (tx) => void (s = await sembrar(tx)), async (tx) => {
      await insertarProvisional(tx, s, V1, { trmValor: "3999.99", brutoCop: "79999.80", netoCop: "79999.80" });
      expect(await unidas(tx, s)).toEqual({ cuotas: [1], codigos: ["TRM_INCOHERENTE"], porRevisar: 0 });
    });
  });
});
