// INV-SPEC-18 · F1 (ROJO) · el esquema de los movimientos esperados contra la base de PRUEBAS: la tabla `movimiento_esperado` y `parametro_esperados_version`
// con las columnas, CHECK, índices y disparadores del diseño. ROJO hoy por TABLA AUSENTE (la migración es de la F3).
// Diseño: movimiento_esperado es genérica (tipo CHECK = 'DIVIDENDO'), clave sha256 SIN versión, `version`, solo inserción y retiro con inv_solo_retiro('calculadoEn'),
// único (tipo, clave, version) y único parcial vigente (tipo, clave) WHERE reemplazadoEn IS NULL, `movimientoRealId` con CHECK IS NULL (preparado para la SPEC 20),
// `monedaDecreto` (NO `moneda`: el candado espejo-check exige una sola migración con `_moneda_cop_chk`) y CERO columnas cifradas. parametro_esperados_version: versionada,
// solo inserción, v1 sembrada por la migración (toleranciaPct 2,00; toleranciaPesos 2000; retencionPorDefectoPct NULA) con CHECK de rangos.
// SUPUESTOS del tdd-guide (se ajustan en la F3 si el diseño dice otra cosa; están juntos en `FILA` y en «coherencia»): los nombres de columna son los del tipo `Esperado`
// de src/esperados/tipos.ts; la coherencia por estado es SIN_DERECHO y ANULADO sin montos, REVISAR con motivo (y los demás sin él), una moneda COP sin TRM y sin provisional;
// la clave es sha256 en hexadecimal (64); movimientoRealId aún no tiene llave foránea (solo el CHECK).
// F3a (decisiones aprobadas por Fábrica Inv y el Líder): (1) `retencionTasa` NUMERIC(12,10): la tasa sale del módulo redondeada a 10 decimales; (2) los montos caben en columnas
// NUMERIC(24,6) (18 cifras enteras y 6 decimales: 999.999.999.999.999.999,999999; todo el PIB de Colombia son unos 2·10^15 pesos) y `cantidad` es BIGINT (el tope
// de la tenencia: 9.223.372.036.854.775.807 acciones); lo que no cabe se rechaza con «numeric field overflow» / «out of range», nunca se redondea en silencio;
// (3) el CHECK de `retencionPorDefectoPct` es 0 ≤ pct < 100 (NO ≤ 100: con 100 el módulo ya dice «no informado»); (4) la v1 del parámetro (2,00 % y $2.000) la siembra la migración.
// Cada caso corre en una transacción que siempre se deshace: no deja filas. Datos inventados; fechas de 2027.
// F3c (ROJO, la migración se corrige EN SITIO; revisiones de base de datos M-1, M-2, B-4 y de seguridad M1): (a) índice único parcial de la clave NATURAL de los vigentes;
// (b) tope de la versión (CHECK `movimiento_esperado_version_tope_chk`, 100000; la secuencia exacta para el no dueño está en esperados-version-secuencia.test.ts); (c) cuatro CHECK de
// coherencia de montos (`_cop_bruto_chk`, `_pesos_centavos_chk`, `_bruto_positivo_chk`, `_tenencia_negativa_chk`); (e) `parametro_esperados_version_autor_chk` (version = 1 OR autorId IS NOT NULL).
// Los nombres NO usan `_moneda_cop_chk` (sufijo reservado: espejo-check.test.ts y reglas-datos-oficiales.test.ts) ni `_solo_insercion` (reglas-base.test.ts lista esos disparadores).
import { Prisma, PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const db = new PrismaClient();
const corrida = Date.now().toString(36);
let n = 0;
const unico = () => `${corrida}-${(n += 1)}`;

type Tx = Prisma.TransactionClient;
class Deshacer extends Error {}

/** Corre `cuerpo` en una transacción que siempre se deshace; devuelve el error que lanzó o null. */
async function enTransaccionDeshecha(cuerpo: (tx: Tx) => Promise<void>): Promise<string | null> {
  let error: string | null = null;
  try {
    await db.$transaction(async (tx) => {
      try {
        await cuerpo(tx);
      } catch (e) {
        error = e instanceof Error ? e.message : String(e);
      }
      throw new Deshacer();
    }, { timeout: 20_000 });
  } catch (e) {
    if (!(e instanceof Deshacer)) throw e;
  }
  return error;
}

/** Un decreto ficticio (con su fila de origen) para que el esperado tenga a qué apuntar. */
async function decretoFicticio(tx: Tx): Promise<{ instrumentoId: string; decretoId: string }> {
  const u = await tx.usuario.create({ data: { email: `esperados-${unico()}@ejemplo.invalid`, rol: "DUENO" } });
  const instrumentoId = (await tx.instrumento.create({ data: { tipo: "ACCION", nemotecnico: `FICT${unico()}`, nombre: "Acción ficticia" } })).id;
  const carga = await tx.cargaArchivo.create({ data: { tipoFuente: "REGISTRO_DECRETOS", nombreArchivo: "decretos.ficticio.csv", sha256: "c".repeat(64), estado: "CARGADO", cargadoPorId: u.id } });
  const fila = await tx.filaFuente.create({ data: { tipoFuente: "REGISTRO_DECRETOS", claveNatural: unico().padStart(64, "0"), ocurrencia: 1, primeraCargaId: carga.id, primeraFilaNo: n, crudo: { ficticio: true } } });
  const decretoId = `dd-${unico()}`;
  await tx.$executeRawUnsafe(
    `INSERT INTO "dividendo_decretado" ("id", "instrumentoId", "tipo", "valorPorAccion", "fechaPago", "referenciaOficial", "filaFuenteId", "fechaAnuncio", "cuota", "fechaEx", "version", "anulada", "moneda")
     VALUES ('${decretoId}', '${instrumentoId}', 'ORDINARIO'::"TipoDividendo", 37.91, '2027-05-19', 'https://www.superfinanciera.gov.co/ficticio/decreto?id=1237', '${fila.id}', '2027-03-17', 1, '2027-05-12', 1, false, 'COP'::"Moneda")`,
  );
  return { instrumentoId, decretoId };
}

type Valor = string | number | bigint | boolean | null;
const lit = (v: Valor): string => (v === null ? "NULL" : typeof v === "string" ? `'${v.replace(/'/g, "''")}'` : String(v));
/** Una clave sha256 inventada (64 hexadecimales). */
const claveFicticia = (c = "a"): string => c.repeat(64);

/** La fila base: un esperado COP, vigente, de la acción ficticia. Un valor `null` en `cambios` pone NULL. */
const fila = (b: { instrumentoId: string; decretoId: string }, cambios: Record<string, Valor> = {}): Record<string, Valor> => ({
  id: `esp-${unico()}`, tipo: "DIVIDENDO", clave: claveFicticia(), version: 1, instrumentoId: b.instrumentoId, tipoDividendo: "ORDINARIO", fechaAnuncio: "2027-03-17", cuota: 1,
  decretoId: b.decretoId, decretoVersion: 1, estado: "ESPERADO", motivo: null, fechaDerecho: "2027-05-12", fechaPago: "2027-05-19", cantidad: 100, cantidadFija: true,
  monedaDecreto: "COP", valorPorAccion: "37.91", bruto: "3791.00", brutoCop: "3791.00", retencionCop: null, netoCop: "3791.00", retencionOrigen: "SIN_DATO", retencionTasa: null,
  trmValor: null, trmDesde: null, provisional: false, movimientoRealId: null, ...cambios,
});

async function insertar(tx: Tx, f: Record<string, Valor>): Promise<string> {
  const columnas = Object.keys(f).map((k) => `"${k}"`).join(", ");
  await tx.$executeRawUnsafe(`INSERT INTO "movimiento_esperado" (${columnas}) VALUES (${Object.values(f).map(lit).join(", ")})`);
  return String(f["id"]);
}

/** Inserta (en una transacción deshecha) la fila base con `cambios` y devuelve el error, si hubo. */
const conCambios = (cambios: Record<string, Valor>): Promise<string | null> =>
  enTransaccionDeshecha(async (tx) => {
    await insertar(tx, fila(await decretoFicticio(tx), cambios));
  });

/** El caso debe RECHAZARSE y por la restricción dicha: si la base lo aceptó (error null), el mensaje lo dice en vez de un TypeError. */
async function rechazadoPor(caso: Promise<string | null>, patron: RegExp): Promise<void> {
  const error = await caso;
  expect(error, "la base ACEPTÓ el caso (debía rechazarlo)").not.toBeNull();
  expect(error ?? "").toMatch(patron);
}

beforeAll(async () => {
  const nombreBase = (await db.$queryRaw<{ db: string }[]>`SELECT current_database() AS db`)[0]?.db ?? "";
  if (!nombreBase.endsWith("_test")) throw new Error(`Se negó a correr sobre «${nombreBase}»: solo bases *_test`);
});

afterAll(async () => {
  await db.$disconnect();
});

const columnasDe = async (tabla: string) =>
  db.$queryRaw<{ column_name: string; data_type: string; numeric_precision: number | null; numeric_scale: number | null }[]>`SELECT column_name, data_type, numeric_precision::int AS numeric_precision, numeric_scale::int AS numeric_scale FROM information_schema.columns WHERE table_schema = 'public' AND table_name = ${tabla} ORDER BY ordinal_position`;

describe("las tablas y sus columnas", () => {
  it("movimiento_esperado existe con las columnas del diseño", async () => {
    const c = (await columnasDe("movimiento_esperado")).map((x) => x.column_name);
    expect(c.length, "la tabla movimiento_esperado no existe").toBeGreaterThan(0);
    for (const col of ["id", "tipo", "clave", "version", "instrumentoId", "tipoDividendo", "fechaAnuncio", "cuota", "decretoId", "decretoVersion", "estado", "motivo", "fechaDerecho", "fechaPago", "cantidad", "cantidadFija", "monedaDecreto", "valorPorAccion", "brutoCop", "retencionCop", "netoCop", "retencionOrigen", "retencionTasa", "trmValor", "trmDesde", "provisional", "movimientoRealId", "calculadoEn", "reemplazadoEn"]) {
      expect(c, col).toContain(col);
    }
  });

  it("la columna de la moneda del decreto es `monedaDecreto`; no hay una columna llamada `moneda`", async () => {
    const c = (await columnasDe("movimiento_esperado")).map((x) => x.column_name);
    expect(c).toContain("monedaDecreto");
    expect(c).not.toContain("moneda");
  });

  it("la tasa es NUMERIC(12,10); los montos, NUMERIC(24,6); el valor por acción, NUMERIC(20,6) como el decreto; la cantidad, BIGINT", async () => {
    const c = new Map((await columnasDe("movimiento_esperado")).map((x) => [x.column_name, x]));
    expect(c.size, "la tabla movimiento_esperado no existe").toBeGreaterThan(0);
    const tipo = (col: string) => { const x = c.get(col); return `${x?.data_type}(${x?.numeric_precision},${x?.numeric_scale})`; };
    expect(tipo("retencionTasa")).toBe("numeric(12,10)");
    for (const col of ["bruto", "brutoCop", "retencionCop", "netoCop"]) expect(tipo(col), col).toBe("numeric(24,6)");
    expect(tipo("valorPorAccion")).toBe("numeric(20,6)");
    expect(c.get("cantidad")?.data_type).toBe("bigint");
  });

  it("no hay ninguna columna cifrada (ni bytea ni json ni nombre de cifrado): lo privado de los esperados no se guarda en la tabla", async () => {
    const c = await columnasDe("movimiento_esperado");
    expect(c.length, "la tabla movimiento_esperado no existe").toBeGreaterThan(0);
    expect(c.filter((x) => ["bytea", "json", "jsonb"].includes(x.data_type)).map((x) => x.column_name)).toEqual([]);
    expect(c.filter((x) => /cifr|crudo|nonce|cipher/i.test(x.column_name)).map((x) => x.column_name)).toEqual([]);
  });

  it("parametro_esperados_version existe con la tolerancia en %, la tolerancia en pesos y la retención por defecto", async () => {
    const c = (await columnasDe("parametro_esperados_version")).map((x) => x.column_name);
    expect(c.length, "la tabla parametro_esperados_version no existe").toBeGreaterThan(0);
    for (const col of ["id", "version", "toleranciaPct", "toleranciaPesos", "retencionPorDefectoPct"]) expect(c, col).toContain(col);
  });
});

describe("parametro_esperados_version: la v1 sembrada, los rangos y la solo inserción", () => {
  it("la v1 la siembra la migración: tolerancia 2,00 %, 2.000 pesos y retención por defecto NULA (nunca un número fijo)", async () => {
    const v = await db.$queryRawUnsafe<{ pct: boolean; pesos: boolean; ret: boolean; n: number }[]>(
      `SELECT ("toleranciaPct" = 2.00) AS pct, ("toleranciaPesos" = 2000) AS pesos, ("retencionPorDefectoPct" IS NULL) AS ret, (SELECT count(*)::int FROM parametro_esperados_version) AS n FROM parametro_esperados_version WHERE version = 1`,
    );
    expect(v).toEqual([{ pct: true, pesos: true, ret: true, n: expect.any(Number) }]);
    expect(v[0]!.n).toBeGreaterThanOrEqual(1);
  });

  /** Una versión nueva copiada de la v1 con otros valores: el SQL no necesita conocer las demás columnas. */
  const nueva = (cambios: Record<string, Valor>) => enTransaccionDeshecha(async (tx) => {
    const siguiente = ((await tx.$queryRawUnsafe<{ v: number }[]>(`SELECT max(version)::int AS v FROM parametro_esperados_version`))[0]?.v ?? 0) + 1;
    // Desde F3c una versión >= 2 exige autor (parametro_esperados_version_autor_chk): por omisión lleva el de un dueño ficticio; `autorId: null` lo quita.
    const autor = (await tx.usuario.create({ data: { email: `par-autor-${unico()}@ejemplo.invalid`, rol: "DUENO" } })).id;
    const json = JSON.stringify({ id: `par-${unico()}`, version: siguiente, autorId: autor, ...cambios });
    await tx.$executeRawUnsafe(`INSERT INTO parametro_esperados_version SELECT (jsonb_populate_record(NULL::parametro_esperados_version, to_jsonb(p) || '${json}'::jsonb)).* FROM parametro_esperados_version p WHERE p.version = 1`);
  });

  it("(control) una versión nueva con valores en rango entra", async () => {
    expect(await nueva({ toleranciaPct: 3, toleranciaPesos: 3100, retencionPorDefectoPct: 7 })).toBeNull();
  });

  it.each([
    ["toleranciaPct negativa", { toleranciaPct: -0.01 }],
    ["toleranciaPct mayor que 100", { toleranciaPct: 100.01 }],
    ["toleranciaPesos negativa", { toleranciaPesos: -1 }],
    ["retencionPorDefectoPct negativa", { retencionPorDefectoPct: -1 }],
    ["retencionPorDefectoPct igual a 100 (el módulo ya la trata como «no informado»)", { retencionPorDefectoPct: 100 }],
    ["retencionPorDefectoPct mayor que 100", { retencionPorDefectoPct: 100.01 }],
  ])("%s: la base la rechaza (CHECK de rango)", async (_nombre, cambios) => {
    expect(await nueva(cambios)).toMatch(/check constraint/i);
  });

  it.each([["0", 0], ["99.99", 99.99]])("retencionPorDefectoPct %s: está en [0, 100) y entra", async (_texto, pct) => {
    expect(await nueva({ retencionPorDefectoPct: pct })).toBeNull();
  });

  it("solo inserción: la v1 no se edita ni se borra", async () => {
    expect(await enTransaccionDeshecha(async (tx) => void (await tx.$executeRawUnsafe(`UPDATE parametro_esperados_version SET "toleranciaPct" = 9 WHERE version = 1`)))).toMatch(/solo inserción/);
    expect(await enTransaccionDeshecha(async (tx) => void (await tx.$executeRawUnsafe(`DELETE FROM parametro_esperados_version WHERE version = 1`)))).toMatch(/solo inserción/);
  });

  it("la versión es única", async () => {
    expect(await nueva({ version: 1 })).toMatch(/duplicate key|23505/);
  });

  // B-4 (revisión de base de datos): una versión >= 2 sin autor dejaba una fila sin responsable. La v1 sembrada (sin autor) pasa porque el CHECK la exime por su número.
  it("autorId: una versión 2 o mayor SIN autor se rechaza (parametro_esperados_version_autor_chk); con autor entra", async () => {
    await rechazadoPor(nueva({ autorId: null }), /parametro_esperados_version_autor_chk/);
    await rechazadoPor(nueva({ autorId: null, toleranciaPct: 3 }), /parametro_esperados_version_autor_chk/);
    expect(await nueva({ toleranciaPct: 3 })).toBeNull();
  });

  it("el CHECK del autor dice «version = 1 OR autorId IS NOT NULL», y la v1 sembrada (sin autor) existe y pasa", async () => {
    const def = await db.$queryRawUnsafe<{ def: string }[]>(`SELECT pg_get_constraintdef(oid) AS def FROM pg_constraint WHERE conrelid = 'public.parametro_esperados_version'::regclass AND conname = 'parametro_esperados_version_autor_chk'`);
    expect(def, "no existe parametro_esperados_version_autor_chk").toHaveLength(1);
    expect(def[0]!.def).toMatch(/version\W+=\W+1/);
    expect(def[0]!.def).toMatch(/"autorId" IS NOT NULL/);
    const v1 = await db.$queryRawUnsafe<{ id: string; sin_autor: boolean }[]>(`SELECT id, "autorId" IS NULL AS sin_autor FROM parametro_esperados_version WHERE version = 1`);
    expect(v1).toEqual([{ id: "parametro-esperados-v1", sin_autor: true }]);
  });
});

describe("movimiento_esperado: lo que entra", () => {
  it("(control) un esperado válido entra, nace vigente y calculadoEn lo pone la base aunque el cliente mande otro", async () => {
    let leida: unknown = null;
    const error = await enTransaccionDeshecha(async (tx) => {
      const id = await insertar(tx, fila(await decretoFicticio(tx), { calculadoEn: "2019-01-02T00:00:00Z" }));
      leida = await tx.$queryRawUnsafe(`SELECT "calculadoEn" = now() AS hoy, "reemplazadoEn" IS NULL AS vigente FROM movimiento_esperado WHERE id = '${id}'`);
    });
    expect(error).toBeNull();
    expect(leida).toEqual([{ hoy: true, vigente: true }]);
  });

  it("tipo: solo 'DIVIDENDO'", async () => {
    expect(await conCambios({ tipo: "OTRO" })).toMatch(/check constraint/i);
  });

  it("movimientoRealId: CHECK IS NULL (preparado para la SPEC 20; hoy ningún esperado apunta a un movimiento real)", async () => {
    expect(await conCambios({ movimientoRealId: "mov-ficticio-1" })).toMatch(/check constraint/i);
  });

  it("clave: sha256 en hexadecimal (64)", async () => {
    expect(await conCambios({ clave: "abc" })).toMatch(/check constraint/i);
    expect(await conCambios({ clave: "G".repeat(64) })).toMatch(/check constraint/i);
  });

  it("estado: solo ESPERADO, SIN_DERECHO, ANULADO y REVISAR («vencido» no se guarda; CONFIRMADO llega con la SPEC 20)", async () => {
    for (const estado of ["VENCIDO", "CONFIRMADO"]) expect(await conCambios({ estado }), estado).toMatch(/check constraint|invalid input value for enum/i);
  });

  it("nace vigente: una fila con reemplazadoEn no se inserta", async () => {
    expect(await conCambios({ reemplazadoEn: "2027-01-01T00:00:00Z" })).toMatch(/nace vigente/);
  });

  it("la moneda del decreto: COP o USD", async () => {
    expect(await conCambios({ monedaDecreto: "EUR" })).toMatch(/invalid input value for enum|check constraint/i);
  });
});

describe("movimiento_esperado: la precisión de las columnas (tasa NUMERIC(12,10), montos NUMERIC(24,6), cantidad BIGINT)", () => {
  const TOPE = "999999999999999999.999999";
  const TOPE_PESOS = "999999999999999999.990000";
  const lectura = (cambios: Record<string, Valor>) => {
    let leida: unknown = null;
    return enTransaccionDeshecha(async (tx) => {
      const id = await insertar(tx, fila(await decretoFicticio(tx), cambios));
      leida = await tx.$queryRawUnsafe(`SELECT "retencionTasa"::text AS tasa, bruto::text AS bruto, "brutoCop"::text AS bruto_cop, "netoCop"::text AS neto, cantidad::text AS cantidad FROM movimiento_esperado WHERE id = '${id}'`);
    }).then((error) => ({ error, leida }));
  };

  it("la tasa guarda 10 decimales exactos (1/3 = 0.3333333333) y lo que se escribe es lo que se lee", async () => {
    const r = await lectura({ retencionOrigen: "APRENDIDA", retencionTasa: "0.3333333333", retencionCop: "1.00", netoCop: "3790.00" });
    expect(r.error).toBeNull();
    expect(r.leida).toEqual([expect.objectContaining({ tasa: "0.3333333333" })]);
  });

  it("los montos guardan 6 decimales exactos y un bruto del tope (18 cifras enteras y 6 decimales) entra y se lee igual", async () => {
    // Los pesos (brutoCop, netoCop) son de centavos como mucho (movimiento_esperado_pesos_centavos_chk): el tope en pesos lleva dos decimales; el bruto en la moneda del decreto, los seis.
    const r = await lectura({ bruto: TOPE, brutoCop: TOPE_PESOS, netoCop: TOPE_PESOS, cantidad: 9223372036854775807n });
    expect(r.error).toBeNull();
    expect(r.leida).toEqual([{ tasa: null, bruto: TOPE, bruto_cop: TOPE_PESOS, neto: TOPE_PESOS, cantidad: "9223372036854775807" }]);
    const seis = await lectura({ valorPorAccion: "0.123457", bruto: "0.864199", brutoCop: "0.86", netoCop: "0.86", cantidad: 7 });
    expect(seis.error).toBeNull();
    expect(seis.leida).toEqual([expect.objectContaining({ bruto: "0.864199" })]);
  });

  it.each([
    ["un monto de 19 cifras enteras (10^18)", { bruto: "1000000000000000000", brutoCop: "1000000000000000000", netoCop: "1000000000000000000" }, /numeric field overflow/i],
    ["un bruto en dólares con 19 cifras enteras", { monedaDecreto: "USD", bruto: "1000000000000000000", brutoCop: null, netoCop: null, provisional: true }, /numeric field overflow/i],
    ["una cantidad de una acción más que el tope de BIGINT", { cantidad: 9223372036854775808n }, /out of range/i],
    ["una tasa de 100 (NUMERIC(12,10) llega a 99,9999999999)", { retencionOrigen: "APRENDIDA", retencionTasa: "100", retencionCop: "1.00", netoCop: "3790.00" }, /numeric field overflow/i],
  ])("%s: la base lo rechaza claro, no lo redondea ni lo recorta", async (_nombre, cambios, mensaje) => {
    expect(await conCambios(cambios)).toMatch(mensaje);
  });
});

describe("movimiento_esperado: coherencia por estado y moneda", () => {
  it("(control) SIN_DERECHO sin montos, ANULADO sin montos y REVISAR con motivo entran", async () => {
    const sinMontos = { bruto: null, brutoCop: null, retencionCop: null, netoCop: null };
    expect(await conCambios({ estado: "SIN_DERECHO", cantidad: 0, ...sinMontos })).toBeNull();
    expect(await conCambios({ estado: "ANULADO", ...sinMontos })).toBeNull();
    expect(await conCambios({ estado: "REVISAR", motivo: "TENENCIA_NEGATIVA", cantidad: -5, ...sinMontos })).toBeNull();
  });

  it.each([
    ["SIN_DERECHO con monto", { estado: "SIN_DERECHO", cantidad: 0 }],
    ["ANULADO con monto neto", { estado: "ANULADO" }],
    ["REVISAR sin motivo", { estado: "REVISAR", motivo: null }],
    ["ESPERADO con motivo", { motivo: "DECRETO_REPETIDO" }],
    ["COP con TRM", { trmValor: "4000.00", trmDesde: "2027-05-19" }],
    ["COP provisional", { provisional: true }],
  ])("%s: la base lo rechaza", async (_nombre, cambios) => {
    expect(await conCambios(cambios)).toMatch(/check constraint/i);
  });

  it("USD provisional sin ninguna TRM (neto nulo) entra; USD con TRM entra", async () => {
    expect(await conCambios({ monedaDecreto: "USD", valorPorAccion: "0.2", bruto: "20.000000", brutoCop: null, netoCop: null, provisional: true })).toBeNull();
    expect(await conCambios({ monedaDecreto: "USD", valorPorAccion: "0.2", bruto: "20.000000", brutoCop: "79005.00", netoCop: "79005.00", trmValor: "3950.25", trmDesde: "2027-05-17", provisional: true })).toBeNull();
  });
});

describe("movimiento_esperado: versiones y una sola vigente", () => {
  it("único vigente (tipo, clave): una segunda versión sin retirar la primera se rechaza; retirada la primera, entra", async () => {
    expect(await enTransaccionDeshecha(async (tx) => {
      const b = await decretoFicticio(tx);
      await insertar(tx, fila(b));
      await insertar(tx, fila(b, { version: 2 }));
    })).toMatch(/duplicate key|23505/);
    expect(await enTransaccionDeshecha(async (tx) => {
      const b = await decretoFicticio(tx);
      const v1 = await insertar(tx, fila(b));
      await tx.$executeRawUnsafe(`UPDATE movimiento_esperado SET "reemplazadoEn" = now() WHERE id = '${v1}'`);
      await insertar(tx, fila(b, { version: 2 }));
    })).toBeNull();
  });

  it("único (tipo, clave, version): la misma versión no se repite, ni siquiera con la anterior ya retirada", async () => {
    expect(await enTransaccionDeshecha(async (tx) => {
      const b = await decretoFicticio(tx);
      const v1 = await insertar(tx, fila(b));
      await tx.$executeRawUnsafe(`UPDATE movimiento_esperado SET "reemplazadoEn" = now() WHERE id = '${v1}'`);
      await insertar(tx, fila(b));
    })).toMatch(/duplicate key|23505/);
  });

  it("dos claves distintas conviven vigentes", async () => {
    expect(await enTransaccionDeshecha(async (tx) => {
      const b = await decretoFicticio(tx);
      await insertar(tx, fila(b));
      await insertar(tx, fila(b, { clave: claveFicticia("b"), cuota: 2 }));
    })).toBeNull();
  });
});

describe("movimiento_esperado: inv_solo_retiro('calculadoEn') muerde UPDATE, DELETE y reabrir", () => {
  const con = (cuerpo: (tx: Tx, id: string) => Promise<void>) => enTransaccionDeshecha(async (tx) => cuerpo(tx, await insertar(tx, fila(await decretoFicticio(tx)))));

  it("no se borra, ni con SET LOCAL inv.reversion = 'on'", async () => {
    expect(await con(async (tx, id) => void (await tx.$executeRawUnsafe(`DELETE FROM movimiento_esperado WHERE id = '${id}'`)))).toMatch(/no se borra/);
    expect(await con(async (tx, id) => {
      await tx.$executeRawUnsafe("SET LOCAL inv.reversion = 'on'");
      await tx.$executeRawUnsafe(`DELETE FROM movimiento_esperado WHERE id = '${id}'`);
    })).toMatch(/no se borra/);
  });

  it("no se edita nada: cambiar la cantidad o el neto se rechaza, también con inv.reversion", async () => {
    expect(await con(async (tx, id) => void (await tx.$executeRawUnsafe(`UPDATE movimiento_esperado SET cantidad = 999 WHERE id = '${id}'`)))).toMatch(/solo se puede marcar el retiro/);
    expect(await con(async (tx, id) => {
      await tx.$executeRawUnsafe("SET LOCAL inv.reversion = 'on'");
      await tx.$executeRawUnsafe(`UPDATE movimiento_esperado SET "netoCop" = 1 WHERE id = '${id}'`);
    })).toMatch(/solo se puede marcar el retiro/);
  });

  it("solo se marca el retiro, con la hora de la base, y sin cambiar nada más", async () => {
    let leida: unknown = null;
    expect(await con(async (tx, id) => {
      await tx.$executeRawUnsafe(`UPDATE movimiento_esperado SET "reemplazadoEn" = '2019-01-02T00:00:00Z' WHERE id = '${id}'`);
      leida = await tx.$queryRawUnsafe(`SELECT "reemplazadoEn" = now() AS hoy FROM movimiento_esperado WHERE id = '${id}'`);
    })).toBeNull();
    expect(leida).toEqual([{ hoy: true }]);
    expect(await con(async (tx, id) => void (await tx.$executeRawUnsafe(`UPDATE movimiento_esperado SET cantidad = 999, "reemplazadoEn" = now() WHERE id = '${id}'`)))).toMatch(/al retirar solo cambia reemplazadoEn/);
  });

  it("lo retirado no se reabre ni se vuelve a fechar", async () => {
    for (const valor of ["NULL", "now() + interval '1 day'"]) {
      expect(await con(async (tx, id) => {
        await tx.$executeRawUnsafe(`UPDATE movimiento_esperado SET "reemplazadoEn" = now() WHERE id = '${id}'`);
        await tx.$executeRawUnsafe(`UPDATE movimiento_esperado SET "reemplazadoEn" = ${valor} WHERE id = '${id}'`);
      }), valor).toMatch(/no se reabre ni se vuelve a fechar/);
    }
  });
});

// ───────────── F3c · lo que cambia al corregir la migración en sitio ─────────────

const NOMBRES_NUEVOS_CHECK_ESPERADO = [
  "movimiento_esperado_cop_bruto_chk",
  "movimiento_esperado_pesos_centavos_chk",
  "movimiento_esperado_bruto_positivo_chk",
  "movimiento_esperado_tenencia_negativa_chk",
  "movimiento_esperado_version_tope_chk",
] as const;

describe("movimiento_esperado y su parámetro: la lista exacta de CHECK, índices y disparadores (F3c)", () => {
  const nombres = async (consulta: string): Promise<string[]> => (await db.$queryRawUnsafe<{ n: string }[]>(consulta)).map((x) => x.n).sort();
  const checks = (tabla: string) => nombres(`SELECT conname AS n FROM pg_constraint WHERE conrelid = 'public.${tabla}'::regclass AND contype = 'c'`);
  const disparadores = (tabla: string) => nombres(`SELECT tgname AS n FROM pg_trigger WHERE tgrelid = 'public.${tabla}'::regclass AND NOT tgisinternal`);
  const indices = (tabla: string) => nombres(`SELECT indexname AS n FROM pg_indexes WHERE schemaname = 'public' AND tablename = '${tabla}'`);

  it("movimiento_esperado tiene 22 CHECK: los 17 de siempre y los cinco nuevos", async () => {
    const viejos = [
      "tipo", "clave", "versiones", "tipo_dividendo", "cuota", "fechas", "estado", "motivo", "cantidad", "valores", "sin_montos", "esperado", "neto", "retencion", "moneda_decreto", "usd_trm", "movimiento_real",
    ].map((x) => `movimiento_esperado_${x}_chk`);
    expect(await checks("movimiento_esperado")).toEqual([...viejos, ...NOMBRES_NUEVOS_CHECK_ESPERADO].sort());
  });

  it("parametro_esperados_version tiene 6 CHECK: los cinco de siempre y el del autor", async () => {
    const nombresEsperados = ["version", "tolerancia_pct", "tolerancia_pesos", "retencion", "motivo", "autor"].map((x) => `parametro_esperados_version_${x}_chk`);
    expect(await checks("parametro_esperados_version")).toEqual(nombresEsperados.sort());
  });

  it("disparadores: cuatro en movimiento_esperado (la clave natural, el retiro, retiro_sucesor y la secuencia de la versión) y uno en el parámetro", async () => {
    // movimiento_esperado_clave_natural (F3c · N1): BEFORE INSERT, exige a todo no dueño que `clave` sea el sha256 de sus campos naturales. Su nombre no acaba en `_solo_insercion`.
    expect(await disparadores("movimiento_esperado")).toEqual(["movimiento_esperado_clave_natural", "movimiento_esperado_retiro", "movimiento_esperado_retiro_sucesor", "movimiento_esperado_version_secuencia"]);
    expect(await disparadores("parametro_esperados_version")).toEqual(["parametro_esperados_version_solo_insercion"]);
  });

  it("índices de movimiento_esperado: los seis de siempre y el único parcial de la clave natural", async () => {
    expect(await indices("movimiento_esperado")).toEqual([
      "movimiento_esperado_decretoId_idx",
      "movimiento_esperado_instrumentoId_fechaPago_idx",
      "movimiento_esperado_parametrosVersionId_idx",
      "movimiento_esperado_pkey",
      "movimiento_esperado_version_key",
      "movimiento_esperado_vigente_key",
      "movimiento_esperado_vigente_natural_key",
    ]);
  });
});

describe("movimiento_esperado: una sola vigente por clave NATURAL, no solo por el hash (M-1)", () => {
  // Prisma no entrega el nombre del índice en un 23505 (solo `Key (columnas)=(valores) already exists.`): lo que identifica al índice es su lista de columnas.
  const NATURAL = /23505[\s\S]*Key \(tipo, \W*instrumentoId\W*, \W*tipoDividendo\W*, \W*fechaAnuncio\W*, cuota\)=/;

  it("el índice es único parcial sobre (tipo, instrumentoId, tipoDividendo, fechaAnuncio, cuota) WHERE reemplazadoEn IS NULL", async () => {
    const d = await db.$queryRawUnsafe<{ indexdef: string }[]>(`SELECT indexdef FROM pg_indexes WHERE schemaname = 'public' AND indexname = 'movimiento_esperado_vigente_natural_key'`);
    expect(d, "el índice movimiento_esperado_vigente_natural_key no existe").toHaveLength(1);
    expect(d[0]!.indexdef).toBe(
      `CREATE UNIQUE INDEX movimiento_esperado_vigente_natural_key ON public.movimiento_esperado USING btree (tipo, "instrumentoId", "tipoDividendo", "fechaAnuncio", cuota) WHERE ("reemplazadoEn" IS NULL)`,
    );
  });

  it("dos vigentes con claves hash distintas y la misma clave natural: el segundo se rechaza con 23505", async () => {
    await rechazadoPor(enTransaccionDeshecha(async (tx) => {
      const b = await decretoFicticio(tx);
      await insertar(tx, fila(b));
      await insertar(tx, fila(b, { clave: claveFicticia("b") }));
    }), NATURAL);
  });

  it("cada campo de la clave natural la distingue: otra cuota, otro anuncio o otro tipo de dividendo conviven con claves distintas", async () => {
    expect(await enTransaccionDeshecha(async (tx) => {
      const b = await decretoFicticio(tx);
      await insertar(tx, fila(b));
      await insertar(tx, fila(b, { clave: claveFicticia("b"), cuota: 2 }));
      await insertar(tx, fila(b, { clave: claveFicticia("c"), fechaAnuncio: "2027-03-18" }));
      await insertar(tx, fila(b, { clave: claveFicticia("d"), tipoDividendo: "EXTRAORDINARIO" }));
    })).toBeNull();
  });

  it("retirar y reinsertar sigue funcionando: con la primera retirada, otra versión de la misma clave y hasta otro hash de la misma clave natural entran", async () => {
    expect(await enTransaccionDeshecha(async (tx) => {
      const b = await decretoFicticio(tx);
      const v1 = await insertar(tx, fila(b));
      await tx.$executeRawUnsafe(`UPDATE movimiento_esperado SET "reemplazadoEn" = now() WHERE id = '${v1}'`);
      await insertar(tx, fila(b, { version: 2 }));
    })).toBeNull();
    expect(await enTransaccionDeshecha(async (tx) => {
      const b = await decretoFicticio(tx);
      const v1 = await insertar(tx, fila(b));
      await tx.$executeRawUnsafe(`UPDATE movimiento_esperado SET "reemplazadoEn" = now() WHERE id = '${v1}'`);
      await insertar(tx, fila(b, { clave: claveFicticia("b") }));
    })).toBeNull();
  });
});

describe("movimiento_esperado: el tope de la versión (seguridad M1)", () => {
  it("version 100001 y 2147483647 se rechazan con movimiento_esperado_version_tope_chk (aun para el dueño: el CHECK vale para todos)", async () => {
    await rechazadoPor(conCambios({ version: 100001 }), /movimiento_esperado_version_tope_chk/);
    await rechazadoPor(conCambios({ version: 2147483647 }), /movimiento_esperado_version_tope_chk/);
  });

  it("(control) el tope mismo, 100000, y la versión 1 entran", async () => {
    expect(await conCambios({ version: 100000 })).toBeNull();
    expect(await conCambios({ version: 1 })).toBeNull();
  });
});

describe("movimiento_esperado: CHECK de coherencia de los montos (M-2)", () => {
  const sinMontos = { bruto: null, brutoCop: null, retencionCop: null, netoCop: null };
  const usdConTrm = { monedaDecreto: "USD", valorPorAccion: "0.2", bruto: "20.000000", brutoCop: "79005.00", netoCop: "79005.00", trmValor: "3950.25" };

  // Todos los estados que produce el módulo (src/esperados/calcular.ts) deben seguir entrando: estos casos son el control de que los CHECK nuevos no sobran.
  it.each([
    ["COP sin retención (SIN_DATO)", {}],
    ["COP con retención APRENDIDA (tasa 0,1)", { retencionOrigen: "APRENDIDA", retencionTasa: "0.1", retencionCop: "379.10", netoCop: "3411.90" }],
    ["COP con retención POR_DEFECTO y tasa 0 (retención 0,00)", { retencionOrigen: "POR_DEFECTO", retencionTasa: "0", retencionCop: "0.00", netoCop: "3791.00", parametrosVersionId: "parametro-esperados-v1" }],
    ["COP con retención POR_DEFECTO y tasa 0,07", { retencionOrigen: "POR_DEFECTO", retencionTasa: "0.07", retencionCop: "265.37", netoCop: "3525.63", parametrosVersionId: "parametro-esperados-v1" }],
    ["USD con la TRM del día de pago (no provisional)", { ...usdConTrm, trmDesde: "2027-05-19", provisional: false }],
    ["USD con la TRM de un día anterior (provisional)", { ...usdConTrm, trmDesde: "2027-05-17", provisional: true }],
    ["USD con TRM y retención APRENDIDA", { ...usdConTrm, trmDesde: "2027-05-19", retencionOrigen: "APRENDIDA", retencionTasa: "0.1", retencionCop: "7900.50", netoCop: "71104.50" }],
    ["USD sin ninguna TRM (provisional, pesos nulos)", { monedaDecreto: "USD", valorPorAccion: "0.2", bruto: "20.000000", brutoCop: null, netoCop: null, provisional: true }],
    ["un bruto de centavos exactos escrito con seis decimales", { brutoCop: "3791.500000", netoCop: "3791.500000", bruto: "3791.500000" }],
    ["SIN_DERECHO (cantidad 0, sin montos)", { estado: "SIN_DERECHO", cantidad: 0, ...sinMontos }],
    ["ANULADO (sin montos)", { estado: "ANULADO", ...sinMontos }],
    ["REVISAR por tenencia negativa (cantidad negativa)", { estado: "REVISAR", motivo: "TENENCIA_NEGATIVA", cantidad: -5, ...sinMontos }],
    ["REVISAR por decreto repetido (cantidad positiva)", { estado: "REVISAR", motivo: "DECRETO_REPETIDO", cantidad: 100, ...sinMontos }],
    ["REVISAR por decreto repetido (cantidad cero)", { estado: "REVISAR", motivo: "DECRETO_REPETIDO", cantidad: 0, ...sinMontos }],
  ])("(control) entra: %s", async (_nombre, cambios) => {
    expect(await conCambios(cambios)).toBeNull();
  });

  it("un ESPERADO en COP sin brutoCop (ni netoCop) se rechaza: movimiento_esperado_cop_bruto_chk", async () => {
    await rechazadoPor(conCambios({ brutoCop: null, netoCop: null }), /movimiento_esperado_cop_bruto_chk/);
  });

  it.each([
    ["brutoCop con tres decimales", { brutoCop: "3791.005", netoCop: "3791.005" }],
    ["retencionCop con tres decimales", { retencionOrigen: "APRENDIDA", retencionTasa: "0.0000013192", retencionCop: "0.005", netoCop: "3790.995" }],
    ["el bruto en pesos de un USD con tres decimales", { ...usdConTrm, trmDesde: "2027-05-19", brutoCop: "79005.001", netoCop: "79005.001" }],
    ["netoCop con tres decimales (sin retención)", { brutoCop: "3791.125", netoCop: "3791.125" }],
  ])("%s: se rechaza con movimiento_esperado_pesos_centavos_chk", async (_nombre, cambios) => {
    await rechazadoPor(conCambios(cambios), /movimiento_esperado_pesos_centavos_chk/);
  });

  it("un ESPERADO con bruto 0 se rechaza (bruto_positivo_chk), en COP y en USD; con el menor bruto positivo, no", async () => {
    await rechazadoPor(conCambios({ bruto: "0", brutoCop: "0", netoCop: "0" }), /movimiento_esperado_bruto_positivo_chk/);
    await rechazadoPor(conCambios({ monedaDecreto: "USD", bruto: "0", brutoCop: null, netoCop: null, provisional: true }), /movimiento_esperado_bruto_positivo_chk/);
    expect(await conCambios({ valorPorAccion: "0.000001", bruto: "0.000001", brutoCop: "0.00", netoCop: "0.00" })).toBeNull();
  });

  it.each([
    ["cantidad 0", 0],
    ["cantidad positiva", 5],
  ])("REVISAR por TENENCIA_NEGATIVA con %s se rechaza (tenencia_negativa_chk): la tenencia negativa es una cantidad negativa", async (_nombre, cantidad) => {
    await rechazadoPor(conCambios({ estado: "REVISAR", motivo: "TENENCIA_NEGATIVA", cantidad, ...sinMontos }), /movimiento_esperado_tenencia_negativa_chk/);
  });
});
