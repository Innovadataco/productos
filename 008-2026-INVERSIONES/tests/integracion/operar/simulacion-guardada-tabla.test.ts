// D-038 R1 · la tabla simulacion_guardada contra PostgreSQL (base de PRUEBAS): solo inserción (también para el dueño y con la salida
// `inv.reversion`), el número (UNIQUE), los CHECK, el disparador de inserción (solo el DUENO; la hora la pone la base), las llaves, el reparto de
// permisos (inv_app, inv_lectura y los servicios, emulados con los GRANT de docker/migrador/privilegios.sql) y el barrido de inv_lectura.
//
// NUNCA queda una fila: cada caso corre dentro de una transacción que se deshace (la tabla no admite DELETE ni TRUNCATE, ni siquiera para
// limpiar; la SIM-000001 será la de Jelk). La numeración deja huecos por los rollback, como dice la spec. Solo datos ficticios.
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { precondicionPublic } from "../apoyo/precondicion-public";
import { conRol, daUsageDelEsquema, grantsDe, type RolEmulado } from "../apoyo/rol-simulaciones";

const db = new PrismaClient();
const corrida = randomBytes(4).toString("hex");
const T = "simulacion_guardada";
const HUELLA = "a".repeat(64);

class Deshacer extends Error {}
type Cliente = Pick<PrismaClient, "$executeRawUnsafe" | "$queryRawUnsafe">;

/** El SQLSTATE de un error de Prisma sobre SQL crudo (meta.code), o el mensaje si no lo trae. */
function codigoDe(error: unknown): string {
  const meta = (error as { meta?: { code?: string } }).meta;
  return meta?.code ?? (error instanceof Error ? error.message : String(error));
}

/** Corre `pasos` en una transacción que SIEMPRE se deshace; devuelve el código del primer error o null si ninguno falló. */
async function intentar(cliente: PrismaClient, pasos: (tx: Cliente) => Promise<void>): Promise<string | null> {
  let resultado: string | null = null;
  try {
    await cliente.$transaction(
      async (tx) => {
        try {
          await pasos(tx as unknown as Cliente);
        } catch (e) {
          resultado = codigoDe(e);
        }
        throw new Deshacer();
      },
      { timeout: 30_000 },
    );
  } catch (e) {
    if (!(e instanceof Deshacer)) throw e;
  }
  return resultado;
}

/**
 * Siembra, DENTRO de la transacción de la prueba (que se deshace), una fila AJENA y AÑEJA (creadaEn de 2019) que el rol emulado puede leer: se sale del rol
 * emulado (la sesión es del superusuario) y se vuelve a él. No fija el numero (lo da el DEFAULT de la secuencia: otra prueba puede tener ya el que fuera) ni
 * apaga disparadores: como superusuario, el de inserción no pisa la hora (solo la pisa a quien no es el dueño de la tabla) y el usuario ajeno es DUENO.
 * Así no hay que confirmar nada: la fila desaparece con el ROLLBACK. Con ella visible, una lectura sin filtro de la tabla se equivoca.
 */
async function sembrarAjenaAneja(tx: Cliente, emulado: string): Promise<void> {
  const ajeno = `ajeno-${corrida}-${randomBytes(3).toString("hex")}`;
  await tx.$executeRawUnsafe("RESET ROLE");
  await tx.$executeRawUnsafe(`INSERT INTO usuario (id, email, rol) VALUES ('${ajeno}', '${ajeno}@ejemplo.invalid', 'DUENO')`);
  await tx.$executeRawUnsafe(insertar({ usuarioId: ajeno, creadaEn: "2019-02-11 10:37:00+00" }));
  await tx.$executeRawUnsafe(`SET LOCAL ROLE ${emulado}`);
}

let duenoId = "";
let familiaId = "";

const literal = (v: string | number | null): string => (v === null ? "NULL" : typeof v === "number" ? String(v) : `'${v.replace(/'/g, "''")}'`);
/** Un INSERT válido de una simulación ficticia; `cambios` pisa columnas con SQL ya literal (o null). `sin` quita columnas. */
function insertar(cambios: Record<string, string | number | null> = {}, sin: readonly string[] = []): string {
  const fila: Record<string, string | number | null> = {
    id: `sim-${corrida}-${randomBytes(3).toString("hex")}`, usuarioId: duenoId, instrumentoId: "fic-especie", nemotecnico: "FICTICIA", lado: "COMPRAR",
    cantidad: 10, precioLimite: 1000.5, comisionista: "TRII", saldo: null, fuentePrecio: "ESCRITO_TRII", precioUsado: 1000.5, semilla: 1, trayectorias: 100,
    huella: HUELLA, formato: "simulacion-guardada-v1", entradas: "{}", precio: "{}", versiones: "{}", resultado: "{}", ...cambios,
  };
  const columnas = Object.keys(fila).filter((c) => !sin.includes(c));
  return `INSERT INTO ${T} (${columnas.map((c) => `"${c}"`).join(", ")}) VALUES (${columnas.map((c) => (["entradas", "precio", "versiones", "resultado"].includes(c) && typeof fila[c] === "string" ? `${literal(fila[c] as string)}::jsonb` : literal(fila[c]!))).join(", ")})`;
}

beforeAll(async () => {
  const base = (await db.$queryRaw<{ db: string }[]>`SELECT current_database() AS db`)[0]?.db ?? "";
  if (!base.endsWith("_test")) throw new Error(`Se negó a correr sobre «${base}»: solo bases *_test`);
  duenoId = (await db.usuario.create({ data: { email: `dueno-sim-${corrida}@ejemplo.invalid`, rol: "DUENO" } })).id;
  familiaId = (await db.usuario.create({ data: { email: `familia-sim-${corrida}@ejemplo.invalid`, rol: "FAMILIA" } })).id;
});
afterAll(async () => {
  await db.$disconnect();
});

describe("simulacion_guardada · la tabla y el número", () => {
  // La tabla NO se asume vacía: otras ramas (R5) guardan simulaciones de verdad y la limpia solo el `migrate reset` del inicio de la corrida completa.
  // Se cuentan solo las filas de los usuarios que crea esta prueba; con `ajena` se siembra, dentro del ROLLBACK, una fila de OTRO usuario y todo sigue igual.
  const sembrarAjena = async (tx: Cliente): Promise<void> => {
    const ajeno = `ajeno-${corrida}-${randomBytes(3).toString("hex")}`;
    await tx.$executeRawUnsafe(`INSERT INTO usuario (id, email, rol) VALUES ('${ajeno}', '${ajeno}@ejemplo.invalid', 'DUENO')`);
    await tx.$executeRawUnsafe(insertar({ usuarioId: ajeno }));
  };
  const propias = async (tx: Cliente): Promise<number> =>
    Number((await tx.$queryRawUnsafe<{ n: bigint }[]>(`SELECT count(*) AS n FROM ${T} WHERE "usuarioId" IN ('${duenoId}', '${familiaId}')`))[0]!.n);

  it.each([[false], [true]])("existe con las columnas del plan y ninguna fila de los usuarios de esta prueba (control: nada propio se quedó) · con fila ajena sembrada: %s", async (ajena) => {
    const cols = await db.$queryRawUnsafe<{ column_name: string }[]>(`SELECT column_name FROM information_schema.columns WHERE table_name = '${T}' AND table_schema = 'public'`);
    expect(cols.map((c) => c.column_name).sort()).toEqual([
      "cantidad", "comisionista", "creadaEn", "entradas", "formato", "fuentePrecio", "huella", "id", "instrumentoId", "lado", "nemotecnico", "numero",
      "precio", "precioLimite", "precioUsado", "resultado", "saldo", "semilla", "trayectorias", "usuarioId", "versiones",
    ]);
    let cuenta = -1;
    const error = await intentar(db, async (tx) => {
      if (ajena) await sembrarAjena(tx);
      cuenta = await propias(tx);
    });
    expect(error).toBeNull();
    expect(cuenta).toBe(0);
  });

  it.each([[false], [true]])("dos inserciones seguidas dan n y n+1 (secuencia de la base), y la hora la pone la base · con fila ajena sembrada: %s", async (ajena) => {
    let numeros: bigint[] = [];
    let horas: Date[] = [];
    const error = await intentar(db, async (tx) => {
      if (ajena) await sembrarAjena(tx);
      const antes = await propias(tx);
      await tx.$executeRawUnsafe(insertar());
      await tx.$executeRawUnsafe(insertar());
      expect((await propias(tx)) - antes).toBe(2);
      const filas = await tx.$queryRawUnsafe<{ numero: bigint; creadaEn: Date }[]>(`SELECT numero, "creadaEn" FROM ${T} WHERE "usuarioId" = '${duenoId}' ORDER BY numero`);
      numeros = filas.map((f) => f.numero);
      horas = filas.map((f) => f.creadaEn);
    });
    expect(error).toBeNull();
    expect(numeros).toHaveLength(2);
    expect(numeros[1]! - numeros[0]!).toBe(1n);
    expect(numeros[0]!).toBeGreaterThanOrEqual(1n);
    for (const h of horas) expect(Math.abs(Date.now() - h.getTime())).toBeLessThan(300_000);
  });

  it("un número repetido da 23505 (UNIQUE)", async () => {
    const error = await intentar(db, async (tx) => {
      await tx.$executeRawUnsafe(insertar({ numero: 900_000_001 }));
      await tx.$executeRawUnsafe(insertar({ numero: 900_000_001 }));
    });
    expect(error).toBe("23505");
  });

  it("el número 0 o negativo da 23514 (CHECK simulacion_guardada_numero_chk)", async () => {
    expect(await intentar(db, (tx) => tx.$executeRawUnsafe(insertar({ numero: 0 })).then(() => undefined))).toBe("23514");
    expect(await intentar(db, (tx) => tx.$executeRawUnsafe(insertar({ numero: -5 })).then(() => undefined))).toBe("23514");
  });
});

describe("simulacion_guardada · los CHECK (cada uno muerde; el control positivo es una fila válida)", () => {
  const grande = JSON.stringify({ x: "y".repeat(9000) });
  it("una fila válida entra (control positivo)", async () => {
    expect(await intentar(db, (tx) => tx.$executeRawUnsafe(insertar()).then(() => undefined))).toBeNull();
    expect(await intentar(db, (tx) => tx.$executeRawUnsafe(insertar({ saldo: 123456.5 })).then(() => undefined))).toBeNull();
    expect(await intentar(db, (tx) => tx.$executeRawUnsafe(insertar({ fuentePrecio: "SIN_CIERRE", precioUsado: null })).then(() => undefined))).toBeNull();
  });

  it.each([
    ["lado", { lado: "TOCAR" }],
    ["comisionista", { comisionista: "OTRO" }],
    ["cantidad cero", { cantidad: 0 }],
    ["cantidad de 10^13", { cantidad: 10_000_000_000_000 }],
    ["precioLimite cero", { precioLimite: 0 }],
    ["precioLimite de 10^13", { precioLimite: 10_000_000_000_000 }],
    ["saldo negativo", { saldo: -1 }],
    ["saldo de 10^13", { saldo: 10_000_000_000_000 }],
    ["fuente fuera de la lista", { fuentePrecio: "INVENTADA" }],
    ["SIN_CIERRE con precio usado", { fuentePrecio: "SIN_CIERRE", precioUsado: 10 }],
    ["una fuente con precio y sin precio usado", { fuentePrecio: "YAHOO", precioUsado: null }],
    ["precio usado cero", { precioUsado: 0 }],
    ["instrumentoId con mayúsculas o espacios", { instrumentoId: "Mal Id" }],
    ["instrumentoId vacío", { instrumentoId: "" }],
    ["nemotecnico vacío", { nemotecnico: "" }],
    ["huella que no es sha-256 hex", { huella: "xyz" }],
    ["huella en mayúsculas", { huella: "A".repeat(64) }],
    ["formato que no es de la familia", { formato: "otro-formato" }],
    ["semilla negativa", { semilla: -1 }],
    ["trayectorias cero", { trayectorias: 0 }],
    ["entradas que no es un objeto", { entradas: "[]" }],
    ["resultado que no es un objeto", { resultado: "3" }],
    ["entradas de más de 8 KiB", { entradas: grande }],
    ["precio de más de 4 KiB", { precio: JSON.stringify({ x: "y".repeat(5000) }) }],
    ["versiones de más de 8 KiB", { versiones: grande }],
    ["resultado de más de 64 KiB", { resultado: JSON.stringify({ x: "y".repeat(70_000) }) }],
  ] as const)("rechaza: %s (23514)", async (_caso, cambios) => {
    expect(await intentar(db, (tx) => tx.$executeRawUnsafe(insertar(cambios as Record<string, string | number | null>)).then(() => undefined))).toBe("23514");
  });

  it("los topes son justos: 8 KiB exactos de entradas y 64 KiB de resultado entran", async () => {
    // El tope mide el texto del jsonb, que lleva un espacio después de los dos puntos: {"x": "yyy"} son 9 bytes más que las y.
    const justo = (n: number) => `{"x": "${"y".repeat(n - 9)}"}`;
    expect(Buffer.byteLength(justo(8192))).toBe(8192);
    expect(await intentar(db, (tx) => tx.$executeRawUnsafe(insertar({ entradas: justo(8192), resultado: justo(65536) })).then(() => undefined))).toBeNull();
    expect(await intentar(db, (tx) => tx.$executeRawUnsafe(insertar({ entradas: justo(8193) })).then(() => undefined))).toBe("23514");
  });
});

describe("simulacion_guardada · solo inserción (criterio 1), también para el dueño y con inv.reversion", () => {
  const prep = (tx: Cliente) => tx.$executeRawUnsafe(insertar({ numero: 900_000_010 }, [])).then(() => undefined);

  it.each([
    ["UPDATE", `UPDATE ${T} SET lado = 'VENDER'`],
    ["DELETE", `DELETE FROM ${T}`],
    ["TRUNCATE", `TRUNCATE ${T}`],
  ])("%s da 23001 como dueño", async (_n, sentencia) => {
    expect(await intentar(db, async (tx) => { await prep(tx); await tx.$executeRawUnsafe(sentencia); })).toBe("23001");
  });

  it.each([
    ["UPDATE", `UPDATE ${T} SET lado = 'VENDER'`],
    ["DELETE", `DELETE FROM ${T}`],
    ["TRUNCATE", `TRUNCATE ${T}`],
  ])("%s da 23001 aunque se fije SET LOCAL inv.reversion = 'on' (no hay salida)", async (_n, sentencia) => {
    expect(await intentar(db, async (tx) => {
      await prep(tx);
      await tx.$executeRawUnsafe("SET LOCAL inv.reversion = 'on'");
      await tx.$executeRawUnsafe(sentencia);
    })).toBe("23001");
  });

  it("TRUNCATE da 23001 también con la tabla vacía (el disparador es de sentencia) y con CASCADE", async () => {
    expect(await intentar(db, (tx) => tx.$executeRawUnsafe(`TRUNCATE ${T}`).then(() => undefined))).toBe("23001");
    expect(await intentar(db, (tx) => tx.$executeRawUnsafe(`TRUNCATE usuario CASCADE`).then(() => undefined))).toBe("23001");
  });

  it("el mensaje es fijo: no trae la fila (ni NEW ni OLD)", async () => {
    let mensaje = "";
    await intentar(db, async (tx) => {
      await prep(tx);
      try { await tx.$executeRawUnsafe(`UPDATE ${T} SET nemotecnico = 'OTRA'`); } catch (e) { mensaje = (e as Error).message; }
    });
    expect(mensaje).toMatch(/solo inserción/);
    expect(mensaje).not.toMatch(/FICTICIA|OTRA|fic-especie/);
  });
});

describe("simulacion_guardada · el disparador de inserción (solo el DUENO; la hora, de la base)", () => {
  it("un usuario FAMILIA da check_violation (23514), también si es el dueño de la tabla quien inserta", async () => {
    let mensaje = "";
    const codigo = await intentar(db, async (tx) => {
      try { await tx.$executeRawUnsafe(insertar({ usuarioId: familiaId })); } catch (e) { mensaje = (e as Error).message; throw e; }
    });
    expect(codigo).toBe("23514");
    expect(mensaje).toMatch(/dueño/);
  });

  it("un usuario que no existe también se rechaza (check_violation: no llega a la llave)", async () => {
    expect(await intentar(db, (tx) => tx.$executeRawUnsafe(insertar({ usuarioId: "no-existe" })).then(() => undefined))).toBe("23514");
  });

  it("el dueño entra (control positivo)", async () => {
    expect(await intentar(db, (tx) => tx.$executeRawUnsafe(insertar()).then(() => undefined))).toBeNull();
  });
});

describe("simulacion_guardada · llaves", () => {
  it("una sola FK: usuarioId → usuario con RESTRICT; ninguna a precio_* ni a instrumento", async () => {
    const llaves = await db.$queryRawUnsafe<{ conname: string; destino: string; del: string; upd: string }[]>(
      `SELECT conname, confrelid::regclass::text AS destino, confdeltype AS del, confupdtype AS upd FROM pg_constraint WHERE conrelid = '${T}'::regclass AND contype = 'f'`,
    );
    expect(llaves).toEqual([{ conname: `${T}_usuarioId_fkey`, destino: "usuario", del: "r", upd: "r" }]);
    const haciaPrecios = await db.$queryRawUnsafe<{ n: bigint }[]>(
      `SELECT count(*) AS n FROM pg_constraint WHERE contype = 'f' AND confrelid::regclass::text LIKE 'precio\\_%' AND conrelid = '${T}'::regclass`,
    );
    expect(Number(haciaPrecios[0]!.n)).toBe(0);
  });

  it("no se puede borrar un usuario con simulaciones (RESTRICT: 23503)", async () => {
    expect(await intentar(db, async (tx) => {
      await tx.$executeRawUnsafe(insertar());
      await tx.$executeRawUnsafe(`DELETE FROM usuario WHERE id = '${duenoId}'`);
    })).toBe("23503");
  });

  it("hay un índice que empieza por usuarioId (lo exige el guardián de las FK)", async () => {
    const idx = await db.$queryRawUnsafe<{ def: string }[]>(`SELECT pg_get_indexdef(indexrelid) AS def FROM pg_index WHERE indrelid = '${T}'::regclass`);
    expect(idx.some((i) => /\("usuarioId", "creadaEn"\)/.test(i.def))).toBe(true);
  });
});

describe("simulacion_guardada · inv_app (emulado con sus GRANT)", () => {
  let app: RolEmulado;
  beforeAll(async () => { app = await conRol(db, "inv_app"); });
  afterAll(async () => { await app?.soltar(); });
  const comoApp = (pasos: (tx: Cliente) => Promise<void>) => intentar(app.cliente, pasos);

  it("corre con el rol limitado, no como el dueño", async () => {
    expect(await app.usuario()).toBe("pg_use_reserved_connections");
  });

  it.each([[false], [true]])("inserta (sin numero ni creadaEn): los pone la base, y lee con SELECT · con fila ajena añeja visible: %s", async (ajena) => {
    let fila: { numero: bigint; creadaEn: Date } | undefined;
    const id = `sim-${corrida}-${randomBytes(3).toString("hex")}`;
    const error = await comoApp(async (tx) => {
      if (ajena) await sembrarAjenaAneja(tx, app.emulado);
      await tx.$executeRawUnsafe(insertar({ id }, []));
      // Solo la fila que esta prueba inserta, por su id: no depende del orden ni de lo que haya en la tabla.
      const filas = await tx.$queryRawUnsafe<{ numero: bigint; creadaEn: Date }[]>(`SELECT numero, "creadaEn" FROM ${T} WHERE id = '${id}'`);
      expect(filas).toHaveLength(1);
      fila = filas[0];
    });
    expect(error).toBeNull();
    expect(fila!.numero).toBeGreaterThanOrEqual(1n);
    expect(Math.abs(Date.now() - fila!.creadaEn.getTime())).toBeLessThan(300_000);
  });

  // La siembra de la fila ajena no puede fijar un numero que otra prueba (R5 confirma filas de verdad) pueda tener ya: el índice UNIQUE del número no lo apaga nada.
  it("la siembra de la fila ajena no choca con un numero ya ocupado (ni con el 1): con una fila de numero 1 en la misma transacción, sembrar (dos veces) funciona", async () => {
    let visibles = -1;
    const error = await comoApp(async (tx) => {
      const otro = `ocupa-${corrida}-${randomBytes(3).toString("hex")}`;
      await tx.$executeRawUnsafe("RESET ROLE");
      await tx.$executeRawUnsafe(`INSERT INTO usuario (id, email, rol) VALUES ('${otro}', '${otro}@ejemplo.invalid', 'DUENO')`);
      // Antes, consume un valor de la secuencia (deja un hueco, que la spec admite): así el siguiente ya no es el 1 aunque la base esté recién reiniciada.
      await tx.$queryRawUnsafe("SELECT nextval('simulacion_guardada_numero_seq')");
      // Garantiza que el numero 1 esté ocupado, lo haya tomado ya otra prueba o no.
      await tx.$executeRawUnsafe(`${insertar({ usuarioId: otro, numero: 1 })} ON CONFLICT DO NOTHING`);
      // Las secuencias no vuelven atrás con el ROLLBACK: el valor que dará el DEFAULT NO puede ser el 1 que acaba de ocuparse (base recién reiniciada, prueba sola).
      const sec = (await tx.$queryRawUnsafe<{ is_called: boolean; last_value: bigint }[]>("SELECT is_called, last_value FROM simulacion_guardada_numero_seq"))[0]!;
      const siguiente = sec.is_called ? sec.last_value + 1n : sec.last_value;
      if (siguiente === 1n) throw new Error("precondición: el siguiente numero de la secuencia es el 1, que ya está ocupado");
      await tx.$executeRawUnsafe(`SET LOCAL ROLE ${app.emulado}`);
      await sembrarAjenaAneja(tx, app.emulado);
      await sembrarAjenaAneja(tx, app.emulado);
      visibles = Number((await tx.$queryRawUnsafe<{ n: bigint }[]>(`SELECT count(*) AS n FROM ${T} WHERE "creadaEn" < '2020-01-01'`))[0]!.n);
    });
    expect(error).toBeNull();
    expect(visibles).toBe(2);
  });

  it("nombrar numero o creadaEn da 42501 (antes de cualquier disparador)", async () => {
    expect(await comoApp((tx) => tx.$executeRawUnsafe(insertar({ numero: 5 })).then(() => undefined))).toBe("42501");
    expect(await comoApp((tx) => tx.$executeRawUnsafe(insertar({ creadaEn: "2019-02-11 10:37:00+00" })).then(() => undefined))).toBe("42501");
  });

  it.each([
    ["UPDATE", `UPDATE ${T} SET lado = 'VENDER'`],
    ["UPDATE de una columna", `UPDATE ${T} SET saldo = 1 WHERE false`],
    ["DELETE", `DELETE FROM ${T}`],
    ["TRUNCATE", `TRUNCATE ${T}`],
  ])("%s da 42501 (no tiene el privilegio)", async (_n, sentencia) => {
    expect(await comoApp(async (tx) => { await tx.$executeRawUnsafe(sentencia); })).toBe("42501");
  });

  it("ni con SET LOCAL inv.reversion = 'on' (no tiene UPDATE ni DELETE)", async () => {
    expect(await comoApp(async (tx) => {
      await tx.$executeRawUnsafe("SET LOCAL inv.reversion = 'on'");
      await tx.$executeRawUnsafe(`DELETE FROM ${T}`);
    })).toBe("42501");
  });

  it("un usuario FAMILIA lo rechaza la base (23514) aunque el rol de la app pueda insertar", async () => {
    expect(await comoApp((tx) => tx.$executeRawUnsafe(insertar({ usuarioId: familiaId })).then(() => undefined))).toBe("23514");
  });

  it("has_table_privilege de UPDATE, DELETE, TRUNCATE y REFERENCES da false; el de INSERT y SELECT, true", async () => {
    const r = await db.$queryRawUnsafe<Record<string, boolean>[]>(`SELECT
      has_table_privilege('${app.emulado}', '${T}', 'UPDATE') AS upd, has_table_privilege('${app.emulado}', '${T}', 'DELETE') AS del,
      has_table_privilege('${app.emulado}', '${T}', 'TRUNCATE') AS tru, has_table_privilege('${app.emulado}', '${T}', 'REFERENCES') AS ref,
      has_table_privilege('${app.emulado}', '${T}', 'TRIGGER') AS tri,
      has_any_column_privilege('${app.emulado}', '${T}', 'INSERT') AS ins, has_table_privilege('${app.emulado}', '${T}', 'SELECT') AS sel,
      has_any_column_privilege('${app.emulado}', '${T}', 'UPDATE') AS upd_col,
      has_column_privilege('${app.emulado}', '${T}', 'numero', 'INSERT') AS ins_numero, has_column_privilege('${app.emulado}', '${T}', 'creadaEn', 'INSERT') AS ins_hora`);
    expect(r[0]).toEqual({ upd: false, del: false, tru: false, ref: false, tri: false, ins: true, sel: true, upd_col: false, ins_numero: false, ins_hora: false });
  });

  it("los GRANT que se emularon son los del archivo (control: hay uno solo sobre la tabla)", () => {
    expect(grantsDe("inv_app").filter((g) => g.tabla === T)).toHaveLength(1);
  });
});

describe("simulacion_guardada · la hora la pone la base aunque se mande otra (rol sin ser el dueño)", () => {
  let app: RolEmulado;
  beforeAll(async () => {
    app = await conRol(db, "inv_app");
    // Solo para esta prueba: el rol emulado puede nombrar la hora (inv_app real NO puede), así se ve que el disparador la pisa.
    await db.$executeRawUnsafe(`GRANT INSERT ("creadaEn") ON TABLE ${T} TO ${app.emulado}`);
  });
  afterAll(async () => { await app?.soltar(); });

  it.each([[false], [true]])("un creadaEn de 2019 queda en la hora de la base · con fila ajena añeja visible: %s", async (ajena) => {
    let hora: Date | undefined;
    const id = `sim-${corrida}-${randomBytes(3).toString("hex")}`;
    const error = await intentar(app.cliente, async (tx) => {
      if (ajena) await sembrarAjenaAneja(tx, app.emulado);
      await tx.$executeRawUnsafe(insertar({ id, creadaEn: "2019-02-11 10:37:00+00" }));
      const filas = await tx.$queryRawUnsafe<{ h: Date }[]>(`SELECT "creadaEn" AS h FROM ${T} WHERE id = '${id}'`);
      expect(filas).toHaveLength(1);
      hora = filas[0]!.h;
    });
    expect(error).toBeNull();
    expect(Math.abs(Date.now() - hora!.getTime())).toBeLessThan(300_000);
    expect(hora!.getUTCFullYear()).not.toBe(2019);
  });
});

describe("simulacion_guardada · la tabla entera fuera de inv_ia, inv_precios e inv_alertas", () => {
  for (const rol of ["inv_ia", "inv_precios", "inv_alertas"] as const) {
    describe(rol, () => {
      let emulado: RolEmulado;
      beforeAll(async () => { emulado = await conRol(db, rol); });
      afterAll(async () => { await emulado?.soltar(); });

      it("control positivo: lee lo suyo (instrumento)", async () => {
        expect(await intentar(emulado.cliente, async (tx) => { await tx.$queryRawUnsafe("SELECT id FROM instrumento LIMIT 1"); })).toBeNull();
      });

      it.each([
        ["SELECT de la tabla", `SELECT * FROM ${T}`],
        ["SELECT de una columna", `SELECT id FROM ${T}`],
        ["SELECT de la secuencia", "SELECT last_value FROM simulacion_guardada_numero_seq"],
        ["INSERT", insertar()],
      ])("%s da 42501", async (_n, sentencia) => {
        expect(await intentar(emulado.cliente, async (tx) => { await tx.$queryRawUnsafe(sentencia); })).toBe("42501");
      });

      it("has_any_column_privilege de SELECT sobre la tabla da false", async () => {
        const r = await db.$queryRawUnsafe<{ p: boolean }[]>(`SELECT has_any_column_privilege('${emulado.emulado}', '${T}', 'SELECT') AS p`);
        expect(r[0]!.p).toBe(false);
      });
    });
  }
});

describe("simulacion_guardada · inv_lectura (el rol de lectura del Líder, emulado con sus GRANT)", () => {
  let lectura: RolEmulado;
  beforeAll(async () => { lectura = await conRol(db, "inv_lectura"); });
  afterAll(async () => { await lectura?.soltar(); });
  const como = (sentencia: string) => intentar(lectura.cliente, async (tx) => { await tx.$queryRawUnsafe(sentencia); });

  it("control positivo: el SELECT sobre la tabla de simulaciones SÍ funciona", async () => {
    expect(await como(`SELECT numero, "creadaEn", resultado FROM ${T} LIMIT 1`)).toBeNull();
    expect(await como(`SELECT * FROM ${T}`)).toBeNull();
  });

  it.each([
    ["INSERT", insertar()],
    ["UPDATE", `UPDATE ${T} SET lado = 'VENDER'`],
    ["DELETE", `DELETE FROM ${T}`],
    ["TRUNCATE", `TRUNCATE ${T}`],
  ])("%s sobre la tabla da 42501", async (_n, sentencia) => {
    expect(await como(sentencia)).toBe("42501");
  });

  it.each(["orden", "usuario", "instrumento", "decision", "alerta"])("SELECT sobre %s da 42501", async (tabla) => {
    expect(await como(`SELECT * FROM ${tabla}`)).toBe("42501");
  });

  it("nada sobre la secuencia del número", async () => {
    expect(await como("SELECT last_value FROM simulacion_guardada_numero_seq")).toBe("42501");
    expect(await como("SELECT nextval('simulacion_guardada_numero_seq')")).toBe("42501");
  });

  it("barrido: de TODAS las tablas de public (cualquier privilegio, también por columna), solo sale simulacion_guardada, y con solo SELECT", async () => {
    const tablas = await db.$queryRawUnsafe<{ relname: string; hay: boolean; escribe: boolean }[]>(`
      SELECT c.relname,
             has_table_privilege('${lectura.emulado}', c.oid, 'SELECT') OR has_any_column_privilege('${lectura.emulado}', c.oid, 'SELECT') AS hay,
             has_table_privilege('${lectura.emulado}', c.oid, 'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') OR has_any_column_privilege('${lectura.emulado}', c.oid, 'INSERT,UPDATE,REFERENCES') AS escribe
      FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p', 'v', 'm', 'f') ORDER BY 1`);
    expect(tablas.length).toBeGreaterThan(40);
    expect(tablas.filter((t) => t.hay).map((t) => t.relname)).toEqual([T]);
    expect(tablas.filter((t) => t.escribe).map((t) => t.relname)).toEqual([]);
  });

  it("barrido de control: el mismo barrido SÍ encuentra las tablas de un rol con permisos (inv_ia lee varias)", async () => {
    const ia = await conRol(db, "inv_ia");
    try {
      const r = await db.$queryRawUnsafe<{ n: bigint }[]>(`
        SELECT count(*) AS n FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'public' AND c.relkind = 'r' AND has_any_column_privilege('${ia.emulado}', c.oid, 'SELECT')`);
      expect(Number(r[0]!.n)).toBeGreaterThan(5);
    } finally {
      await ia.soltar();
    }
  });

  it("ninguna secuencia ni función de la base le sirve: USAGE y SELECT de la secuencia en false; del esquema, USAGE sí y CREATE no", async () => {
    const r = await db.$queryRawUnsafe<Record<string, boolean>[]>(`SELECT
      has_sequence_privilege('${lectura.emulado}', 'simulacion_guardada_numero_seq', 'USAGE') AS uso, has_sequence_privilege('${lectura.emulado}', 'simulacion_guardada_numero_seq', 'SELECT') AS sel,
      has_schema_privilege('${lectura.emulado}', 'public', 'USAGE') AS usa, has_schema_privilege('${lectura.emulado}', 'public', 'CREATE') AS crea`);
    expect(r[0]).toEqual({ uso: false, sel: false, usa: true, crea: false });
  });

  // ALTO-1 (D-038 R1b): el USAGE del esquema de inv_lectura sale del texto de privilegios.sql; si ese GRANT no está, el SELECT real da 42501.
  it("el texto de privilegios.sql le da USAGE del esquema a inv_lectura (de ahí sale el de la emulación)", () => {
    expect(daUsageDelEsquema("inv_lectura")).toBe(true);
  });

  it("control de mutación: si se quita ese GRANT del texto, el SELECT real como inv_lectura da 42501 (permission denied for schema public)", async () => {
    const sinGrant = readFileSync(fileURLToPath(new URL("../../../docker/migrador/privilegios.sql", import.meta.url)), "utf8").replace(
      /GRANT USAGE ON SCHEMA public TO inv_lectura;/,
      "",
    );
    expect(daUsageDelEsquema("inv_lectura", sinGrant.replace(/--.*$/gm, ""))).toBe(false);
    const mutada = await conRol(db, "inv_lectura", sinGrant.replace(/--.*$/gm, ""));
    try {
      // La precondición se fija DENTRO del ROLLBACK (con la línea literal de crear-roles-prod.sql), con PUBLIC con USAGE (base nueva de CI) o sin él (tras el reset).
      for (const estado of ["base-nueva", "base-reiniciada"] as const) {
        const r = await intentar(mutada.cliente, async (tx) => {
          await tx.$executeRawUnsafe("RESET ROLE");
          await precondicionPublic(tx, estado);
          await tx.$executeRawUnsafe(`SET LOCAL ROLE ${mutada.emulado}`);
          await tx.$queryRawUnsafe(`SELECT numero FROM public.${T} LIMIT 1`);
        });
        expect(r, estado).toBe("42501"); // calificado: sin USAGE, un nombre sin calificar da 42P01
      }
    } finally {
      await mutada.soltar();
    }
  });

  it("los GRANT que se emularon son exactamente dos: USAGE del esquema (aparte) y SELECT de la tabla", () => {
    expect(grantsDe("inv_lectura").map((g) => `${g.privilegio} ${g.tabla}`)).toEqual([`SELECT ${T}`]);
  });
});
