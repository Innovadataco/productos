// INV-SPEC-18 · F4 · ROJO · arreglo de seguridad ALTO-1 en INTEGRACIÓN: con la clave de inv_app REAL (privilegios.sql tal cual, SET LOCAL ROLE inv_app, todo en ROLLBACK) se inserta un
// ESPERADO con el decreto, la versión, el valor, las fechas, la clave y el bruto correctos pero con los montos en pesos, la TRM o la retención FALSOS. La BASE LO ACEPTA (solo exige
// coherencia interna: neto = bruto − retención, nulos, centavos, tasa en [0, 1)) y la UNIÓN lo descarta con su código (PESOS_INCOHERENTE, TRM_INCOHERENTE o RETENCION_INCOHERENTE);
// OJO con lo que la base SÍ prohíbe (verificado en esta base): SIN_DATO ⇔ tasa nula, retencionCop no nula ⇔ (tasa y brutoCop no nulos), USD: brutoCop no nulo ⇔ trmValor no nulo ⇔ trmDesde no nulo,
// COP sin TRM ni provisional. Por eso el escenario literal del informe (retencionCop = 0 con SIN_DATO) NO entra como inv_app: entra con retencionCop NULO (mismo monto en la pantalla);
// de ahí que NO llegue a /dividendos (`datosEsperados`) ni a la hoja de vida (`esperadosDeLaHoja`).
// Todo corre dentro de la transacción de inv_app: `leerEsperadosUnidos`, `datosEsperados` y `esperadosDeLaHoja` aceptan la transacción como cliente (solo hacen `findMany`), así que
// nada se compromete y la base queda como estaba. La siembra del dueño (en la misma transacción): una especie con un decreto en pesos (cuota 1) y uno en dólares (cuota 2), el esperado
// bueno de la cuota 1 y la TRM oficial FICTICIA de esos días (vigencias 14-16 y 17-21 de mayo de 2027, con el pago el 19: la vigente que lo cubre empieza el 17, ≠ día de pago).
// La unión lee la TRM oficial UNA vez (unidos.ts) y la cruza con la guardada: aquí se prueba con la tabla real. Datos inventados (FICT*); la base debe terminar en `_test`.
// Contra la base `inversiones_spec18b_test`, de a un archivo:
//   DATABASE_URL=postgresql://inversiones:inversiones_dev@localhost:5438/inversiones_spec18b_test?schema=public npx --no-install vitest run -c vitest.integracion.config.ts tests/integracion/esperados-pantalla-montos.test.ts
import { createHash } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { esperadosDeLaHoja } from "@/app/operar/hoja/esperados";
import { claveDeDecretoVigente } from "@/app/operar/hoja/vista-plegables";
import { leerTodosLosEsperadosUnidos } from "@/esperados/unidos";
import type { DatosEspecie } from "@/operar/hoja/tipos";
import { fechaEnBogota } from "@/precios/horario";
import { ANUNCIO, EX, FILA, PAGO, claveDe, insertar, intentar, rechazado, retirar, sembrarBase, sqlInsertar, unico, type Base, type Valor } from "./apoyo/esperados-filas";
import { enRollbackComoApp, exigirBaseYSuperusuario, type TxApp } from "./apoyo/inv-app-real";
import { cargarDatosEsperados, cargarLeerUnidos, codigosDe, comoTexto, textosDelAviso } from "./apoyo/esperados-pantalla-siembra";

const db = new PrismaClient();
const hoy = fechaEnBogota(new Date());

beforeAll(async () => {
  await exigirBaseYSuperusuario(db);
});
afterAll(async () => {
  await db.$disconnect();
});

// ───────────── La siembra del dueño ─────────────

interface Siembra {
  readonly b: Base;
  readonly nemotecnico: string;
  /** El decreto en dólares (cuota 2) de la misma especie. */
  readonly decretoUsdId: string;
}

/** Las cifras ficticias de la TRM oficial: V1 (14-16 mayo) para el provisional; V2 (17-21 mayo) rige el día de pago, 19, con desde ≠ día de pago. */
const TRM_V1 = { desde: "2027-05-14", hasta: "2027-05-16", valor: "3940.50" } as const;
const TRM_V2 = { desde: "2027-05-17", hasta: "2027-05-21", valor: "3950.25" } as const;

async function sembrarTrm(tx: TxApp, v: { readonly desde: string; readonly hasta: string; readonly valor: string }): Promise<void> {
  await tx.$executeRawUnsafe(
    `INSERT INTO valor_serie_oficial (id, serie, desde, hasta, valor, fuente) VALUES ('trm-montos-${unico()}', 'TRM', DATE '${v.desde}', DATE '${v.hasta}', ${v.valor}, 'sfc:ficticia-montos')`,
  );
}

/** La siembra completa: especie con decreto COP (cuota 1) y su esperado bueno, decreto USD (cuota 2) con su fila de origen, y las dos vigencias de la TRM. */
async function sembrar(tx: TxApp): Promise<Siembra> {
  const b = await sembrarBase(tx);
  await insertar(tx, FILA(b));
  const especie = await tx.instrumento.findFirstOrThrow({ where: { id: b.instrumentoId }, select: { nemotecnico: true } });
  const u = await tx.usuario.create({ data: { email: `esperados-montos-${unico()}@ejemplo.invalid`, rol: "DUENO" } });
  const carga = await tx.cargaArchivo.create({ data: { tipoFuente: "REGISTRO_DECRETOS", nombreArchivo: "decretos-usd.ficticio.csv", sha256: "d".repeat(64), estado: "CARGADO", cargadoPorId: u.id } });
  const claveNatural = createHash("sha256").update(JSON.stringify(["REGISTRO_DECRETOS", b.instrumentoId, "ORDINARIO", ANUNCIO, 2, 1])).digest("hex");
  const fila = await tx.filaFuente.create({ data: { tipoFuente: "REGISTRO_DECRETOS", claveNatural, ocurrencia: 1, primeraCargaId: carga.id, primeraFilaNo: 2, crudo: { ficticio: true } } });
  const decretoUsdId = `dd-usd-${unico()}`;
  await tx.$executeRaw`INSERT INTO "dividendo_decretado" ("id", "instrumentoId", "tipo", "valorPorAccion", "fechaPago", "referenciaOficial", "filaFuenteId", "fechaAnuncio", "cuota", "fechaEx", "version", "anulada", "moneda")
     VALUES (${decretoUsdId}, ${b.instrumentoId}, 'ORDINARIO'::"TipoDividendo", 0.2, ${PAGO}::date, 'https://www.superfinanciera.gov.co/ficticio/decreto?id=1238', ${fila.id}, ${ANUNCIO}::date, 2, ${EX}::date, 1, false, 'USD'::"Moneda")`;
  await sembrarTrm(tx, TRM_V1);
  await sembrarTrm(tx, TRM_V2);
  return { b, nemotecnico: especie.nemotecnico ?? "FICT", decretoUsdId };
}

// ───────────── Lo que se mira ─────────────

/** El esperado bueno de la cuota 1 (pesos) reemplazado por su versión 2 con los montos que se den: retira la v1 e inserta la v2 como inv_app; la base debe ACEPTARLA. */
async function reemplazarCop(tx: TxApp, s: Siembra, montos: Record<string, Valor>): Promise<void> {
  expect(await retirar(tx, claveDe(s.b), 1), "se retiró la vigente").toBe(1);
  expect(await intentar(tx, sqlInsertar(FILA(s.b, { version: 2, ...montos }))), "la BASE ACEPTA la fila falsa (coherente por dentro)").toBeNull();
}

/** Un esperado en dólares (cuota 2) como inv_app, sobre el decreto USD de la siembra; `cambios` sobrescribe. La base debe ACEPTARLO. */
async function insertarUsd(tx: TxApp, s: Siembra, cambios: Record<string, Valor>): Promise<void> {
  const fila = FILA({ instrumentoId: s.b.instrumentoId, decretoId: s.decretoUsdId }, {
    cuota: 2, monedaDecreto: "USD", valorPorAccion: "0.2", bruto: "20.000000", brutoCop: "79005.00", netoCop: "79005.00", trmValor: "3950.25", trmDesde: TRM_V2.desde, provisional: false, ...cambios,
  });
  expect(await intentar(tx, sqlInsertar(fila)), "la BASE ACEPTA el esperado en dólares (coherente por dentro)").toBeNull();
}

/** Corre `accion` y deshace lo que haya escrito (SAVEPOINT): cada variante parte del mismo estado. */
async function enVariante<T>(tx: TxApp, accion: () => Promise<T>): Promise<T> {
  await tx.$executeRawUnsafe("SAVEPOINT variante");
  try {
    return await accion();
  } finally {
    await tx.$executeRawUnsafe("ROLLBACK TO SAVEPOINT variante");
  }
}

/** Lo que la unión dice de la especie de la siembra. */
async function unidas(tx: TxApp, s: Siembra): Promise<{ readonly cuotas: number[]; readonly codigos: string[]; readonly porRevisar: number }> {
  const leer = await cargarLeerUnidos();
  const r = await leer(tx, [s.b.instrumentoId], hoy);
  return { cuotas: r.unidos.map((u) => u.esperado.cuota).sort((x, y) => x - y), codigos: codigosDe(r), porRevisar: r.porRevisar };
}

const datosDeEspecie = (s: Siembra): DatosEspecie => ({ instrumento: { id: s.b.instrumentoId, nemotecnico: s.nemotecnico, nombre: "Acción ficticia" } }) as unknown as DatosEspecie;
const comoCliente = (tx: TxApp): PrismaClient => tx as unknown as PrismaClient;

// ───────────── El escenario del hallazgo ─────────────

describe("el escenario del hallazgo (ALTO-1): 900 000 000,00 con el decreto, la clave, la versión y el bruto buenos", () => {
  it("la base lo ACEPTA como inv_app; la unión lo descarta con PESOS_INCOHERENTE; no aparece en /dividendos ni en la hoja", async () => {
    let s!: Siembra;
    await enRollbackComoApp(db, async (tx) => void (s = await sembrar(tx)), async (tx) => {
      const datosEsperados = await cargarDatosEsperados();
      const avisos = await textosDelAviso();
      const claveDeLaHoja = claveDeDecretoVigente(s.b.decretoId, 1);

      // Antes: el esperado bueno se une, se pinta en /dividendos y cuelga de su decreto en la hoja.
      expect(await unidas(tx, s)).toEqual({ cuotas: [1], codigos: [], porRevisar: 0 });
      const antes = await datosEsperados(tx, hoy);
      if (antes.tipo !== "OK") throw new Error("datosEsperados devolvió ERROR con la base sana");
      const descartadosAntes = (await leerTodosLosEsperadosUnidos(tx, hoy)).descartados.length;
      expect((await esperadosDeLaHoja(comoCliente(tx), datosDeEspecie(s), hoy)).has(claveDeLaHoja)).toBe(true);

      // La fila del hallazgo.
      await reemplazarCop(tx, s, { brutoCop: "900000000.00", retencionCop: null, netoCop: "900000000.00", retencionOrigen: "SIN_DATO", retencionTasa: null });
      const vigente = await tx.$queryRawUnsafe<{ bruto: string; brutoCop: string; version: number }[]>(
        `SELECT bruto::text AS bruto, "brutoCop"::text AS "brutoCop", version::int AS version FROM movimiento_esperado WHERE clave = '${claveDe(s.b)}' AND "reemplazadoEn" IS NULL`,
      );
      expect(vigente.map((v) => [Number(v.bruto), Number(v.brutoCop), v.version])).toEqual([[3791, 900000000, 2]]);

      // Después: la unión la descarta con su código y nada del monto llega a las pantallas.
      expect(await unidas(tx, s)).toEqual({ cuotas: [], codigos: ["PESOS_INCOHERENTE"], porRevisar: 0 });
      const despues = await datosEsperados(tx, hoy);
      if (despues.tipo !== "OK") throw new Error("datosEsperados devolvió ERROR con la base sana");
      expect(despues.filas).toHaveLength(antes.filas.length - 1);
      expect(comoTexto(despues.aviso)).toContain(avisos.descartados(descartadosAntes + 1));
      for (const prohibido of ["900.000.000", "900000000", "900,000,000"]) {
        expect(comoTexto(despues.filas), `filas de /dividendos: ${prohibido}`).not.toContain(prohibido);
        expect(comoTexto(despues.aviso), `aviso: ${prohibido}`).not.toContain(prohibido);
      }
      const hoja = await esperadosDeLaHoja(comoCliente(tx), datosDeEspecie(s), hoy);
      expect(hoja.has(claveDeLaHoja), "la hoja no cuelga el esperado falso de su decreto").toBe(false);
      expect(comoTexto([...hoja.values()])).not.toContain("900");
    });
  });
});

// ───────────── Pesos (COP) ─────────────

describe("PESOS_INCOHERENTE: los montos en pesos de un COP coherentes por dentro pero que no son los del cálculo", () => {
  const FALSOS: readonly (readonly [string, Record<string, Valor>])[] = [
    ["brutoCop 0,01 de más (neto igual)", { brutoCop: "3791.01", netoCop: "3791.01" }],
    ["brutoCop 0,01 de menos (neto igual)", { brutoCop: "3790.99", netoCop: "3790.99" }],
    ["brutoCop 900 000 000,00 sin retención y SIN_DATO (el hallazgo, con la retención nula que la base exige)", { brutoCop: "900000000.00", retencionCop: null, netoCop: "900000000.00" }],
    ["brutoCop del doble con retención aprendida bien calculada sobre ese doble", { brutoCop: "7582.00", retencionOrigen: "APRENDIDA", retencionTasa: "0.1", retencionCop: "758.20", netoCop: "6823.80" }],
  ];

  it.each(FALSOS.map((f) => [f[0], f[1]] as const))("la base acepta y la unión descarta: %s", async (_nombre, montos) => {
    let s!: Siembra;
    await enRollbackComoApp(db, async (tx) => void (s = await sembrar(tx)), async (tx) => {
      await reemplazarCop(tx, s, montos);
      expect(await unidas(tx, s)).toEqual({ cuotas: [], codigos: ["PESOS_INCOHERENTE"], porRevisar: 0 });
    });
  });

  it("la base PROHÍBE un neto que no es bruto − retención (CHECK): la unión nunca llega a verlo", async () => {
    let s!: Siembra;
    await enRollbackComoApp(db, async (tx) => void (s = await sembrar(tx)), async (tx) => {
      expect(await retirar(tx, claveDe(s.b), 1)).toBe(1);
      rechazado(await intentar(tx, sqlInsertar(FILA(s.b, { version: 2, netoCop: "3791.01" }))), /23514/, "neto 0,01 de más sin retención");
    });
  });

  it("controles: el esperado coherente se une (versión 2 idéntica y con retención aprendida bien calculada)", async () => {
    let s!: Siembra;
    await enRollbackComoApp(db, async (tx) => void (s = await sembrar(tx)), async (tx) => {
      await enVariante(tx, async () => {
        await reemplazarCop(tx, s, {});
        expect((await unidas(tx, s)).cuotas).toEqual([1]);
      });
      await enVariante(tx, async () => {
        await reemplazarCop(tx, s, { retencionOrigen: "APRENDIDA", retencionTasa: "0.1", retencionCop: "379.10", netoCop: "3411.90" });
        expect(await unidas(tx, s)).toEqual({ cuotas: [1], codigos: [], porRevisar: 0 });
      });
    });
  });
});

// ───────────── Retención ─────────────

describe("RETENCION_INCOHERENTE: la retención que dice el esperado no es la del cálculo con su tasa", () => {
  const FALSAS: readonly (readonly [string, Record<string, Valor>])[] = [
    ["retencionCop 0,01 de más (neto coherente con la guardada)", { retencionOrigen: "APRENDIDA", retencionTasa: "0.1", retencionCop: "379.11", netoCop: "3411.89" }],
    ["retencionCop 0,01 de menos (neto coherente con la guardada)", { retencionOrigen: "APRENDIDA", retencionTasa: "0.1", retencionCop: "379.09", netoCop: "3411.91" }],
    ["retencionCop de otra tasa (0,2 sobre el mismo bruto) con la tasa 0,1 guardada y el neto coherente con ella", { retencionOrigen: "APRENDIDA", retencionTasa: "0.1", retencionCop: "758.20", netoCop: "3032.80" }],
  ];

  it.each(FALSAS.map((f) => [f[0], f[1]] as const))("la base acepta y la unión descarta: %s", async (_nombre, montos) => {
    let s!: Siembra;
    await enRollbackComoApp(db, async (tx) => void (s = await sembrar(tx)), async (tx) => {
      await reemplazarCop(tx, s, montos);
      expect(await unidas(tx, s)).toEqual({ cuotas: [], codigos: ["RETENCION_INCOHERENTE"], porRevisar: 0 });
    });
  });
});

// ───────────── TRM ─────────────

describe("USD con la TRM oficial de la base de pruebas (valor_serie_oficial)", () => {
  it("(control) con la TRM del día de pago (la vigencia que empieza el 17 y rige el 19) se une; sin TRM (provisional, pesos nulos) también; con la TRM de otro día (provisional) también", async () => {
    let s!: Siembra;
    await enRollbackComoApp(db, async (tx) => void (s = await sembrar(tx)), async (tx) => {
      await enVariante(tx, async () => {
        await insertarUsd(tx, s, {});
        expect(await unidas(tx, s)).toEqual({ cuotas: [1, 2], codigos: [], porRevisar: 0 });
      });
      await enVariante(tx, async () => {
        await insertarUsd(tx, s, { brutoCop: null, netoCop: null, trmValor: null, trmDesde: null, provisional: true });
        expect((await unidas(tx, s)).cuotas).toEqual([1, 2]);
      });
      await enVariante(tx, async () => {
        await insertarUsd(tx, s, { brutoCop: "78810.00", netoCop: "78810.00", trmValor: TRM_V1.valor, trmDesde: TRM_V1.desde, provisional: true });
        expect((await unidas(tx, s)).cuotas).toEqual([1, 2]);
      });
    });
  });

  const FALSAS: readonly (readonly [string, Record<string, Valor>, string])[] = [
    ["trmValor falso (9999.99) con el bruto en pesos calculado con ella", { trmValor: "9999.99", brutoCop: "199999.80", netoCop: "199999.80" }, "TRM_INCOHERENTE"],
    ["trmValor 0,000001 por encima de la oficial", { trmValor: "3950.250001", brutoCop: "79005.00", netoCop: "79005.00" }, "TRM_INCOHERENTE"],
    ["trmDesde de un día sin vigencia oficial (el 10 de mayo)", { trmDesde: "2027-05-10" }, "TRM_INCOHERENTE"],
    ["provisional=false con la TRM de otro día cuya vigencia ya terminó (14-16 de mayo) antes del pago", { trmValor: TRM_V1.valor, trmDesde: TRM_V1.desde, brutoCop: "78810.00", netoCop: "78810.00", provisional: false }, "TRM_INCOHERENTE"],
    ["USD con TRM: brutoCop en dólares sin convertir (20.00)", { brutoCop: "20.00", netoCop: "20.00" }, "PESOS_INCOHERENTE"],
    ["USD con TRM: brutoCop 0,01 de más", { brutoCop: "79005.01", netoCop: "79005.01" }, "PESOS_INCOHERENTE"],
    ["USD con TRM y retención aprendida 0,01 de más", { retencionOrigen: "APRENDIDA", retencionTasa: "0.1", retencionCop: "7900.51", netoCop: "71104.49" }, "RETENCION_INCOHERENTE"],
  ];

  it.each(FALSAS.map((f) => [f[0], f] as const))("la base acepta y la unión descarta: %s", async (_nombre, [, cambios, codigo]) => {
    let s!: Siembra;
    await enRollbackComoApp(db, async (tx) => void (s = await sembrar(tx)), async (tx) => {
      await insertarUsd(tx, s, cambios);
      expect(await unidas(tx, s), "la cuota 1 (buena) sigue; la 2 (USD falsa) se descarta").toEqual({ cuotas: [1], codigos: [codigo], porRevisar: 0 });
    });
  });

  it("(control) la misma TRM del día con retención aprendida bien calculada (79005.00 × 0,1 = 7900.50) se une", async () => {
    let s!: Siembra;
    await enRollbackComoApp(db, async (tx) => void (s = await sembrar(tx)), async (tx) => {
      await insertarUsd(tx, s, { retencionOrigen: "APRENDIDA", retencionTasa: "0.1", retencionCop: "7900.50", netoCop: "71104.50" });
      expect(await unidas(tx, s)).toEqual({ cuotas: [1, 2], codigos: [], porRevisar: 0 });
    });
  });
});

// ───────────── Lo que la base ya prohíbe (defensa en profundidad: la unión también lo cruza, en unidad) ─────────────

describe("lo que la BASE ya rechaza a inv_app (no hace falta la unión, pero la unión también lo cruza: ver union-montos.test.ts)", () => {
  const COP: readonly (readonly [string, Record<string, Valor>, RegExp])[] = [
    ["SIN_DATO con retencionCop 0 (el escenario literal del informe)", { brutoCop: "900000000.00", retencionCop: "0", netoCop: "900000000.00" }, /movimiento_esperado_retencion_chk/],
    ["SIN_DATO con tasa", { retencionTasa: "0.1" }, /movimiento_esperado_retencion_chk/],
    ["APRENDIDA con tasa nula", { retencionOrigen: "APRENDIDA" }, /movimiento_esperado_retencion_chk/],
    ["APRENDIDA con tasa y sin retencionCop", { retencionOrigen: "APRENDIDA", retencionTasa: "0.1", netoCop: "3791.00" }, /movimiento_esperado_retencion_chk/],
    ["neto ≠ bruto − retención", { netoCop: "3791.01" }, /movimiento_esperado_neto_chk/],
    ["COP con trmValor", { trmValor: "3950.25" }, /movimiento_esperado_moneda_decreto_chk/],
    ["COP provisional", { provisional: true }, /movimiento_esperado_moneda_decreto_chk/],
  ];
  const USD: readonly (readonly [string, Record<string, Valor>, RegExp])[] = [
    ["USD sin TRM con pesos no nulos", { brutoCop: "79005.00", netoCop: "79005.00", trmValor: null, trmDesde: null, provisional: true }, /movimiento_esperado_usd_trm_chk/],
    ["USD con TRM y pesos nulos", { brutoCop: null, netoCop: null }, /movimiento_esperado_usd_trm_chk/],
    ["USD con trmDesde y sin trmValor", { brutoCop: null, netoCop: null, trmValor: null, provisional: true }, /movimiento_esperado_usd_trm_chk/],
  ];

  it.each(COP.map((c) => [c[0], c] as const))("COP: %s", async (_n, [, cambios, patron]) => {
    let s!: Siembra;
    await enRollbackComoApp(db, async (tx) => void (s = await sembrar(tx)), async (tx) => {
      expect(await retirar(tx, claveDe(s.b), 1)).toBe(1);
      rechazado(await intentar(tx, sqlInsertar(FILA(s.b, { version: 2, ...cambios }))), patron, _n);
    });
  });

  it.each(USD.map((c) => [c[0], c] as const))("USD: %s", async (_n, [, cambios, patron]) => {
    let s!: Siembra;
    await enRollbackComoApp(db, async (tx) => void (s = await sembrar(tx)), async (tx) => {
      const fila = FILA({ instrumentoId: s.b.instrumentoId, decretoId: s.decretoUsdId }, {
        cuota: 2, monedaDecreto: "USD", valorPorAccion: "0.2", bruto: "20.000000", brutoCop: "79005.00", netoCop: "79005.00", trmValor: "3950.25", trmDesde: TRM_V2.desde, provisional: false, ...cambios,
      });
      rechazado(await intentar(tx, sqlInsertar(fila)), patron, _n);
    });
  });
});

// ───────────── Lo que se pinta ─────────────

describe("lo que llega a las pantallas: solo lo que coincide con el cálculo, y ningún valor del descartado", () => {
  it("con la fila USD falsa (trmValor inventado) /dividendos pinta una fila menos y la hoja no la cuelga; el aviso cuenta, no muestra", async () => {
    let s!: Siembra;
    await enRollbackComoApp(db, async (tx) => void (s = await sembrar(tx)), async (tx) => {
      const datosEsperados = await cargarDatosEsperados();
      const avisos = await textosDelAviso();
      const antes = await datosEsperados(tx, hoy);
      if (antes.tipo !== "OK") throw new Error("datosEsperados devolvió ERROR con la base sana");
      const descartadosAntes = (await leerTodosLosEsperadosUnidos(tx, hoy)).descartados.length;
      await insertarUsd(tx, s, { trmValor: "9999.99", brutoCop: "199999.80", netoCop: "199999.80" });
      const despues = await datosEsperados(tx, hoy);
      if (despues.tipo !== "OK") throw new Error("datosEsperados devolvió ERROR con la base sana");
      expect(despues.filas).toHaveLength(antes.filas.length);
      expect(comoTexto(despues.aviso)).toContain(avisos.descartados(descartadosAntes + 1));
      for (const prohibido of ["9999", "199.999", "199999"]) {
        expect(comoTexto(despues.filas), prohibido).not.toContain(prohibido);
        expect(comoTexto(despues.aviso), prohibido).not.toContain(prohibido);
      }
      const hoja = await esperadosDeLaHoja(comoCliente(tx), datosDeEspecie(s), hoy);
      expect(hoja.has(claveDeDecretoVigente(s.decretoUsdId, 1))).toBe(false);
      expect(hoja.has(claveDeDecretoVigente(s.b.decretoId, 1))).toBe(true);
    });
  });
});
