// D-039 F1 · la tabla umbral_senal_version (migración *_umbrales_senales) contra la base de PRUEBAS: la v1 sembrada vale 15/1/10/2 con autor nulo,
// el autor nulo solo cabe en la v1, el autor debe ser el dueño, la solo inserción, la hora que pone la base y cada CHECK en cada borde (con su
// control positivo). Todo con SQL directo: la prueba no depende del cliente de Prisma. Datos inventados.
// Regla del reloj (spec §4): la hora de la fila se compara con un margen (MARGEN_RELOJ_BASE_MS), nunca con «menos de 1 s».
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { MARGEN_RELOJ_BASE_MS } from "./apoyo/reloj-base";
import { exigirBaseDePruebas } from "./apoyo/base-de-pruebas";
import { esperarBloqueo } from "./apoyo/esperar-bloqueo";

const db = new PrismaClient();
const corrida = Date.now().toString(36).slice(-6);
let duenoId = "";
let familiaId = "";
let contador = 0;
const idsCreados: string[] = [];

interface Datos {
  version?: number;
  dividendoDiasAviso?: number | string;
  comisionPctAviso?: number | string;
  historiaDistanciaPctAviso?: number | string;
  puntasDiferenciaPctAviso?: number | string;
  puntasBandaPct?: number | string;
  puntasBandaToleranciaPct?: number | string;
  motivo?: string;
  autorId?: string | null;
}

/** INSERT como el dueño de la tabla (la conexión de pruebas): la versión siguiente a la mayor, salvo que la prueba fije la suya. */
async function insertar(cambios: Datos = {}): Promise<{ id: string; version: number; creadaEn: Date }> {
  contador += 1;
  const id = `us-${corrida}-${contador}`;
  const d = { dividendoDiasAviso: 15, comisionPctAviso: 1, historiaDistanciaPctAviso: 10, puntasDiferenciaPctAviso: 2, puntasBandaPct: 10, puntasBandaToleranciaPct: 0.5, motivo: "Versión ficticia de la prueba", autorId: duenoId, ...cambios };
  const filas = await db.$queryRawUnsafe<{ id: string; version: number; creadaEn: Date }[]>(
    `INSERT INTO umbral_senal_version (id, version, "dividendoDiasAviso", "comisionPctAviso", "historiaDistanciaPctAviso", "puntasDiferenciaPctAviso", "puntasBandaPct", "puntasBandaToleranciaPct", motivo, "autorId")
     VALUES ($1, COALESCE($2::int, (SELECT max(version) + 1 FROM umbral_senal_version)), $3::int, $4::numeric, $5::numeric, $6::numeric, $7::numeric, $8::numeric, $9, $10) RETURNING id, version, "creadaEn"`,
    id, d.version ?? null, d.dividendoDiasAviso, d.comisionPctAviso, d.historiaDistanciaPctAviso, d.puntasDiferenciaPctAviso, d.puntasBandaPct, d.puntasBandaToleranciaPct, d.motivo, d.autorId,
  );
  idsCreados.push(id);
  return filas[0]!;
}

beforeAll(async () => {
  await exigirBaseDePruebas(db);
  duenoId = (await db.usuario.create({ data: { email: `dueno-umbsen-${corrida}@ejemplo.invalid`, rol: "DUENO" } })).id;
  familiaId = (await db.usuario.create({ data: { email: `familia-umbsen-${corrida}@ejemplo.invalid`, rol: "FAMILIA" } })).id;
});

afterAll(async () => {
  // Solo inserción: el borrado de lo que esta prueba creó va con la reversión, en la base compartida de pruebas.
  const validos = idsCreados.filter((i) => /^us-[a-z0-9]+-\d+$/.test(i));
  if (validos.length > 0) {
    await exigirBaseDePruebas(db);
    await db.$transaction(async (tx) => {
      await tx.$executeRawUnsafe("SET LOCAL inv.reversion = 'on'");
      await tx.$executeRawUnsafe(`DELETE FROM umbral_senal_version WHERE id IN (${validos.map((i) => `'${i}'`).join(", ")})`);
    });
  }
  await db.$disconnect();
});

describe("umbral_senal_version · la siembra v1", () => {
  it("la v1 existe, vale 15 / 1 / 10 / 2 y no tiene autor", async () => {
    const v1 = await db.$queryRawUnsafe<Record<string, unknown>[]>(
      `SELECT version, "dividendoDiasAviso", "comisionPctAviso"::text AS comision, "historiaDistanciaPctAviso"::text AS historia, "puntasDiferenciaPctAviso"::text AS puntas, "puntasBandaPct"::text AS banda, "puntasBandaToleranciaPct"::text AS tolerancia, "autorId", motivo FROM umbral_senal_version WHERE version = 1`,
    );
    expect(v1).toHaveLength(1);
    expect(v1[0]).toMatchObject({ version: 1, dividendoDiasAviso: 15, comision: "1.00", historia: "10.00", puntas: "2.00", banda: "10.00", tolerancia: "0.50", autorId: null });
    expect(String(v1[0]!.motivo).trim().length).toBeGreaterThan(0);
  });

  it("la mayor versión sembrada es la v1 (nadie sembró otra)", async () => {
    const filas = await db.$queryRawUnsafe<{ n: bigint }[]>(`SELECT count(*) AS n FROM umbral_senal_version WHERE "autorId" IS NULL`);
    expect(Number(filas[0]!.n)).toBe(1);
  });
});

describe("umbral_senal_version · el autor", () => {
  it("control positivo: el dueño firma una versión nueva", async () => {
    await expect(insertar()).resolves.toMatchObject({ version: expect.any(Number) });
  });

  it("el autor nulo solo es posible en la v1: en cualquier otra versión, check_violation", async () => {
    await expect(insertar({ autorId: null })).rejects.toThrow(/umbral_senal_version_autor_chk|check/i);
  });

  it("la v1 con autor nulo no se puede repetir (la secuencia exige la siguiente a la mayor)", async () => {
    await expect(insertar({ autorId: null, version: 1 })).rejects.toThrow(/siguiente a la mayor/);
  });

  it("un autor que no es el dueño da error: la familia no firma", async () => {
    await expect(insertar({ autorId: familiaId })).rejects.toThrow(/dueño/);
  });

  it("un autor que no existe da error", async () => {
    await expect(insertar({ autorId: "no-existe" })).rejects.toThrow(/dueño|foreign key/i);
  });
});

describe("umbral_senal_version · solo inserción y la hora de la base", () => {
  it("UPDATE y DELETE fallan, también sobre la v1", async () => {
    const v = await insertar();
    await expect(db.$executeRawUnsafe(`UPDATE umbral_senal_version SET motivo = 'otro' WHERE id = '${v.id}'`)).rejects.toThrow(/solo inserción/);
    await expect(db.$executeRawUnsafe(`DELETE FROM umbral_senal_version WHERE id = '${v.id}'`)).rejects.toThrow(/solo inserción/);
    await expect(db.$executeRawUnsafe(`UPDATE umbral_senal_version SET "dividendoDiasAviso" = 20 WHERE version = 1`)).rejects.toThrow(/solo inserción/);
    await expect(db.$executeRawUnsafe(`DELETE FROM umbral_senal_version WHERE version = 1`)).rejects.toThrow(/solo inserción/);
  });

  it("creadaEn la pone la base (con margen por el salto del reloj)", async () => {
    const antes = Date.now();
    const v = await insertar();
    expect(Math.abs(v.creadaEn.getTime() - antes)).toBeLessThan(60_000 + MARGEN_RELOJ_BASE_MS);
  });

  it("la versión es única y de 1 en adelante; el motivo no puede estar vacío ni pasar de 2000", async () => {
    const v = await insertar();
    await expect(insertar({ version: v.version })).rejects.toThrow(/siguiente a la mayor/);
    await expect(insertar({ version: 0 })).rejects.toThrow(/siguiente a la mayor/);
    await expect(insertar({ motivo: "   " })).rejects.toThrow(/umbral_senal_version_motivo_chk|check/i);
    await expect(insertar({ motivo: "a".repeat(2001) })).rejects.toThrow(/umbral_senal_version_motivo_chk|check/i);
    await expect(insertar({ motivo: "a".repeat(2000) })).resolves.toBeDefined();
  });
});

const mayorVersion = async (): Promise<number> => Number((await db.$queryRawUnsafe<{ m: number }[]>("SELECT max(version) AS m FROM umbral_senal_version"))[0]!.m);
const SQLSTATE_CHECK = /23514|check_violation/;

describe("umbral_senal_version · la versión es siempre la siguiente a la mayor (sin tope que se pueda quemar)", () => {
  it("control positivo: la mayor + 1 entra", async () => {
    const m = await mayorVersion();
    await expect(insertar({ version: m + 1 })).resolves.toMatchObject({ version: m + 1 });
  });

  it("el tope del entero (2147483647) se rechaza con check_violation: no se puede quemar la numeración", async () => {
    await expect(insertar({ version: 2147483647 })).rejects.toThrow(SQLSTATE_CHECK);
    await expect(insertar({ version: 2147483647 })).rejects.toThrow(/siguiente a la mayor/);
  });

  it("saltarse una versión (mayor + 2), repetir la mayor o volver atrás se rechaza", async () => {
    const m = await mayorVersion();
    await expect(insertar({ version: m + 2 })).rejects.toThrow(SQLSTATE_CHECK);
    await expect(insertar({ version: m })).rejects.toThrow(SQLSTATE_CHECK);
    await expect(insertar({ version: 1 })).rejects.toThrow(SQLSTATE_CHECK);
    expect(await mayorVersion()).toBe(m);
  });

  it("tras un rechazo la siguiente sigue entrando (no queda nada bloqueado)", async () => {
    const m = await mayorVersion();
    await expect(insertar({ version: 2147483647 })).rejects.toThrow();
    await expect(insertar({ version: m + 1 })).resolves.toMatchObject({ version: m + 1 });
  });

  it("dos inserciones concurrentes de la MISMA versión: la segunda espera y falla con 23505 (índice único)", async () => {
    const otra = new PrismaClient();
    // Fuera del try para que el finally pueda soltar A y observar las promesas aunque algo lance antes.
    let soltarA: () => void = () => undefined;
    let a: Promise<unknown> = Promise.resolve();
    let resultadoB: Promise<string> = Promise.resolve("");
    try {
      const v = (await mayorVersion()) + 1;
      const sql = (id: string): string =>
        `INSERT INTO umbral_senal_version (id, version, "dividendoDiasAviso", "comisionPctAviso", "historiaDistanciaPctAviso", "puntasDiferenciaPctAviso", "puntasBandaPct", "puntasBandaToleranciaPct", motivo, "autorId") VALUES ('${id}', ${v}, 15, 1, 10, 2, 10, 0.5, 'concurrente ficticia', '${duenoId}')`;
      // Los ids cumplen el filtro de limpieza del afterAll (/^us-[a-z0-9]+-\d+$/): las filas de A y de B no quedan para siempre.
      contador += 1;
      const idA = `us-${corrida}-${contador}`;
      contador += 1;
      const idB = `us-${corrida}-${contador}`;
      idsCreados.push(idA, idB);
      const pausaA = new Promise<void>((r) => { soltarA = r; });
      let insertoA!: () => void;
      const aListo = new Promise<void>((r) => { insertoA = r; });
      const pid = async (tx: { $queryRaw: PrismaClient["$queryRaw"] }): Promise<number> => (await tx.$queryRaw<{ pid: number }[]>`SELECT pg_backend_pid() AS pid`)[0]!.pid;
      let pidA = 0;
      let pidB = 0;
      let pidBListo!: () => void;
      const bListo = new Promise<void>((r) => { pidBListo = r; });
      a = db.$transaction(async (tx) => { pidA = await pid(tx); await tx.$executeRawUnsafe(sql(idA)); insertoA(); await pausaA; }, { timeout: 30_000 });
      await Promise.race([aListo, a]); // si el INSERT de A falla antes de insertoA, `a` rechaza y no se cuelga
      const b = otra.$transaction(async (tx) => { pidB = await pid(tx); pidBListo(); await tx.$executeRawUnsafe(sql(idB)); }, { timeout: 30_000 });
      resultadoB = b.then(() => "entró", (e: unknown) => String(e));
      // Si B falla antes de avisar su pid, no se espera para siempre: el error de B sale como el de la prueba.
      await Promise.race([bListo, resultadoB.then((r) => { throw new Error(`B terminó antes de bloquearse: ${r}`); })]);
      // Con A todavía sin confirmar, la base debe reportar a B bloqueada por A (la sonda usa su propia conexión); recién entonces se suelta A.
      await esperarBloqueo(pidB, pidA);
      soltarA();
      await a;
      expect(await resultadoB).toMatch(/23505|unique/i);
    } finally {
      // Pase lo que pase (también si la sonda lanza): A se suelta y ambas promesas se observan antes de cerrar la conexión de B.
      soltarA();
      await a.catch(() => undefined);
      await resultadoB.catch(() => undefined);
      await otra.$disconnect();
    }
  });
});

describe("umbral_senal_version · los rangos, en cada borde (check_violation)", () => {
  const casos: ReadonlyArray<[string, keyof Datos, string, string, string]> = [
    // [nombre, columna, mínimo, máximo, constraint]
    ["días de aviso del dividendo", "dividendoDiasAviso", "1", "60", "umbral_senal_version_dividendo_chk"],
    ["comisión", "comisionPctAviso", "0.10", "5", "umbral_senal_version_comision_chk"],
    ["distancia de la historia", "historiaDistanciaPctAviso", "1", "50", "umbral_senal_version_historia_chk"],
    ["diferencia de las puntas", "puntasDiferenciaPctAviso", "0.10", "20", "umbral_senal_version_puntas_chk"],
    ["banda de las puntas", "puntasBandaPct", "1", "50", "umbral_senal_version_banda_chk"],
    ["tolerancia de la banda", "puntasBandaToleranciaPct", "0", "1", "umbral_senal_version_banda_tolerancia_chk"],
  ];
  const antes = (v: string): string => (v.includes(".") ? (Number(v) - 0.01).toFixed(2) : String(Number(v) - 1));
  const despues = (v: string): string => (v.includes(".") || v === "5" || v === "50" || v === "20" ? (Number(v) + 0.01).toFixed(2) : String(Number(v) + 1));

  it.each(casos)("%s: los bordes entran", async (_n, columna, min, max) => {
    await expect(insertar({ [columna]: min })).resolves.toBeDefined();
    await expect(insertar({ [columna]: max })).resolves.toBeDefined();
  });

  it.each(casos)("%s: un paso bajo el mínimo o sobre el máximo da check_violation", async (_n, columna, min, max, constraint) => {
    const bajo = columna === "dividendoDiasAviso" ? "0" : antes(min);
    const sobre = columna === "dividendoDiasAviso" ? "61" : despues(max);
    await expect(insertar({ [columna]: bajo })).rejects.toThrow(new RegExp(constraint));
    await expect(insertar({ [columna]: sobre })).rejects.toThrow(new RegExp(constraint));
  });
});

// E3' T1 · la tolerancia de la banda (migración *_umbrales_senales_banda_tolerancia): la v1 la recibe del DEFAULT del ADD COLUMN, y el DEFAULT no se queda.
describe("umbral_senal_version · puntasBandaToleranciaPct (PROVISIONAL, GATE 1 #4)", () => {
  it("la v1 existente lee 0,50 DESPUÉS del DROP DEFAULT, y la columna no tiene valor por omisión (column_default NULL)", async () => {
    const v1 = await db.$queryRawUnsafe<{ t: string }[]>(`SELECT "puntasBandaToleranciaPct"::text AS t FROM umbral_senal_version WHERE version = 1`);
    expect(v1).toEqual([{ t: "0.50" }]);
    const col = await db.$queryRawUnsafe<{ column_default: string | null; is_nullable: string; tipo: string }[]>(
      `SELECT column_default, is_nullable, format_type(a.atttypid, a.atttypmod) AS tipo FROM information_schema.columns c JOIN pg_attribute a ON a.attrelid = 'public.umbral_senal_version'::regclass AND a.attname = c.column_name
        WHERE c.table_schema = 'public' AND c.table_name = 'umbral_senal_version' AND c.column_name = 'puntasBandaToleranciaPct'`,
    );
    expect(col).toEqual([{ column_default: null, is_nullable: "NO", tipo: "numeric(5,2)" }]);
  });

  it.each(["0", "0.00", "0.5", "1", "1.00"])("el valor %s entra (como dueño de la tabla)", async (v) => {
    await expect(insertar({ puntasBandaToleranciaPct: v })).resolves.toBeDefined();
  });

  it.each(["1.01", "-0.01", "2", "-1"])("el valor %s lo rechaza la CHECK umbral_senal_version_banda_tolerancia_chk (23514)", async (v) => {
    await expect(insertar({ puntasBandaToleranciaPct: v })).rejects.toThrow(/umbral_senal_version_banda_tolerancia_chk/);
    await expect(insertar({ puntasBandaToleranciaPct: v })).rejects.toThrow(SQLSTATE_CHECK);
  });

  it("un INSERT que omite la columna da 23502 (NOT NULL, sin valor por omisión)", async () => {
    contador += 1;
    const id = `us-${corrida}-${contador}`; // cumple el filtro de limpieza del afterAll
    idsCreados.push(id);
    await expect(
      db.$executeRawUnsafe(
        `INSERT INTO umbral_senal_version (id, version, "dividendoDiasAviso", "comisionPctAviso", "historiaDistanciaPctAviso", "puntasDiferenciaPctAviso", "puntasBandaPct", motivo, "autorId")
         VALUES ('${id}', (SELECT max(version) + 1 FROM umbral_senal_version), 15, 1, 10, 2, 10, 'sin tolerancia ficticia', '${duenoId}')`,
      ),
    ).rejects.toThrow(/23502|not-null|null value/i);
  });

  it("un valor con más de 2 decimales se redondea en la base (por eso el validador lo rechaza antes): 0,505 entra como 0,51", async () => {
    const f = await insertar({ puntasBandaToleranciaPct: "0.505" });
    const r = await db.$queryRawUnsafe<{ t: string }[]>(`SELECT "puntasBandaToleranciaPct"::text AS t FROM umbral_senal_version WHERE id = '${f.id}'`);
    expect(r).toEqual([{ t: "0.51" }]);
  });
});
