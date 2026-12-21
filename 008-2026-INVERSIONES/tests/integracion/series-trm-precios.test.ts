// La TRM por el servicio de precios (migración *_series_trm_precios, docker/migrador/privilegios.sql) contra la base de PRUEBAS, con inv_precios REAL: el rol, sus GRANT y
// el disparador valor_serie_oficial_rol (más inv_solo_retiro, que ya estaba). Cada caso arma el preludio de producción (los roles de crear-roles-prod, el dueño inv_dueno y
// privilegios.sql) DENTRO de una transacción que siempre se deshace (tests/integracion/apoyo/matriz-privilegios.ts), se pone `SET LOCAL ROLE inv_precios` y ataca. Lo
// rechazado se prueba con SQL crudo dentro de un SAVEPOINT (un error aborta la transacción); lo legítimo, por guardarSeries (el camino único), con un cliente que presta
// la misma transacción (`$transaction(fn)` → fn(tx)). Solo mira la TRM de hoy en adelante: nada queda en la base. Cifras inventadas.
//
// Medido aquí (no supuesto): el INSERT que genera Prisma 5.22 para createMany de valorSerieOficial MANDA "traidoEn" (su `@default(now())` lo genera el cliente), por eso el
// GRANT de INSERT lo incluye; y no manda "reemplazadoEn" (la inserción nace vigente). El disparador de inv_solo_retiro la pone con la hora de la base de todos modos.
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { estadoSerie } from "@/datos-oficiales/series/leer";
import { guardarSeries } from "@/datos-oficiales/series/guardar";
import { enRollback, type Tx } from "./apoyo/matriz-privilegios";

const consultas: string[] = [];
const db = new PrismaClient({ log: [{ emit: "event", level: "query" }] });
db.$on("query", (e) => {
  consultas.push(e.query);
});

const FUENTE_TRM = "sfc:32sa-8pi3";
/** Cota inferior de fecha del disparador (migración *_series_trm_precios; la tarea trm vuelve a pedir 35 días, el candado unitario exige que sea mayor). */
const COTA_DIAS = 40;
/** Los mensajes propios de valor_serie_oficial_rol, tal cual están en la migración: distinguen el disparador de un «permission denied for table» (falta de GRANT) o de un CHECK de la tabla. */
const MSG = {
  soloTrm: "valor_serie_oficial: el servicio solo guarda la TRM",
  soloSfc: "valor_serie_oficial: el servicio solo guarda la TRM de la SFC",
  retiraTrm: "valor_serie_oficial: el servicio solo retira vigencias de la TRM",
  banda: "valor_serie_oficial: la TRM está fuera de la banda",
  largo: "valor_serie_oficial: la vigencia de la TRM es demasiado larga",
  adelanto: "valor_serie_oficial: la TRM empieza más allá del adelanto permitido",
  antigua: "valor_serie_oficial: la TRM es más antigua de lo que el servicio puede guardar",
  retiroAntiguo: `valor_serie_oficial: inv_precios solo retira vigencias de la TRM de los últimos ${COTA_DIAS} días`,
} as const;
const DIA_MS = 86_400_000;
const sumar = (d: Date, n: number): Date => new Date(d.getTime() + n * DIA_MS);
const iso = (d: Date): string => d.toISOString().slice(0, 10);

interface Fallo {
  readonly codigo: string | null;
  readonly mensaje: string;
}

const errorDe = (e: unknown): Fallo => {
  const meta = (e as { meta?: { code?: string; message?: string } }).meta;
  return { codigo: meta?.code ?? null, mensaje: meta?.message ?? (e instanceof Error ? e.message : String(e)) };
};

/** Corre `sql` como el rol puesto, dentro de un SAVEPOINT que siempre se deshace: devuelve el fallo, o null si entró. */
async function intentar(tx: Tx, sql: string): Promise<Fallo | null> {
  await tx.$executeRawUnsafe("SAVEPOINT intento");
  let fallo: Fallo | null = null;
  try {
    await tx.$executeRawUnsafe(sql);
  } catch (e) {
    fallo = errorDe(e);
  } finally {
    await tx.$executeRawUnsafe("ROLLBACK TO SAVEPOINT intento");
    await tx.$executeRawUnsafe("RELEASE SAVEPOINT intento");
  }
  return fallo;
}

/** El hoy de Bogotá como lo calculan los disparadores (UTC − 5 h), como fecha de medianoche UTC. */
async function hoyDeLaBase(tx: Tx): Promise<Date> {
  const f = await tx.$queryRawUnsafe<{ hoy: string }[]>(`SELECT to_char(((now() AT TIME ZONE 'UTC') - interval '5 hours')::date, 'YYYY-MM-DD') AS hoy`);
  return new Date(`${f[0]!.hoy}T00:00:00Z`);
}

let secuencia = 0;
const insertar = (serie: string, fuente: string, desde: string, hasta: string, valor: string): string =>
  `INSERT INTO valor_serie_oficial (id, serie, desde, hasta, valor, fuente) VALUES ('trm-${(secuencia += 1)}-${Math.random().toString(36).slice(2, 8)}', '${serie}', DATE '${desde}', DATE '${hasta}', ${valor}, '${fuente}')`;

/** Un cliente de Prisma que presta la transacción abierta: guardarSeries abre su `$transaction(fn)` y aquí fn corre en la misma. */
const prestar = (tx: Tx): PrismaClient => {
  const t = tx as unknown as PrismaClient;
  return { $transaction: async (fn: (x: unknown) => Promise<unknown>) => fn(t), valorSerieOficial: t.valorSerieOficial } as unknown as PrismaClient;
};

/** Espera a que Prisma entregue los eventos de consulta de lo que acaba de correr (llegan después): cierra con una consulta marcada. */
async function consultasDe(tx: Tx, accion: () => Promise<unknown>): Promise<string[]> {
  consultas.length = 0;
  await accion();
  const marca = `fin-${Math.random().toString(36).slice(2, 10)}`;
  await tx.$queryRawUnsafe(`SELECT '${marca}'::text AS marca`);
  const limite = Date.now() + 10_000;
  while (!consultas.some((q) => q.includes(marca))) {
    if (Date.now() > limite) throw new Error("no llegó el evento de la consulta marcada");
    await new Promise((r) => setTimeout(r, 5));
  }
  return consultas.filter((q) => !q.includes(marca));
}

beforeAll(async () => {
  const base = (await db.$queryRawUnsafe<{ db: string }[]>("SELECT current_database() AS db"))[0]?.db ?? "";
  if (!base.endsWith("_test")) throw new Error(`Se negó a correr sobre «${base}»: solo bases *_test`);
  const yo = await db.$queryRawUnsafe<{ rolsuper: boolean }[]>("SELECT rolsuper FROM pg_roles WHERE rolname = current_user");
  if (yo[0]?.rolsuper !== true) throw new Error("la conexión de pruebas debe ser de superusuario (crea roles dentro de la transacción)");
});

afterAll(async () => {
  await db.$disconnect();
});

describe("inv_precios y la TRM: lo legítimo entra por el camino único (guardarSeries)", () => {
  it("inserta, revisa (retira e inserta en la misma transacción), lee su estado y toma el candado de asesoría; el INSERT de Prisma manda traidoEn y no reemplazadoEn", async () => {
    await enRollback(db, async (tx) => {
      const hoy = await hoyDeLaBase(tx);
      await tx.$executeRawUnsafe("SET LOCAL ROLE inv_precios");
      const como = await tx.$queryRawUnsafe<{ rol: string }[]>("SELECT current_user::text AS rol");
      expect(como[0]!.rol).toBe("inv_precios");
      const cliente = prestar(tx);
      const valores = [
        { desde: sumar(hoy, -2), hasta: hoy, valor: "3921.55" },
        { desde: sumar(hoy, 1), hasta: sumar(hoy, 1), valor: "3925.10" },
      ];

      let balances: Awaited<ReturnType<typeof guardarSeries>> = [];
      const sentencias = await consultasDe(tx, async () => {
        balances = await guardarSeries(cliente, [{ codigo: "TRM", fuente: FUENTE_TRM, valores }]);
      });
      expect(balances[0]).toMatchObject({ codigo: "TRM", filas: 2, nuevas: 2, revisadas: 0, retiradas: 0, fallo: null });
      expect(balances[0]!.ultimoHasta?.toISOString()).toBe(sumar(hoy, 1).toISOString());
      // Lo medido: el INSERT de createMany nombra "traidoEn" y no "reemplazadoEn".
      const insercion = sentencias.find((q) => /INSERT INTO "public"\."valor_serie_oficial"/.test(q));
      expect(insercion, sentencias.join("\n")).toBeDefined();
      expect(insercion).toContain('"traidoEn"');
      expect(insercion).not.toContain('"reemplazadoEn"');

      // Una revisión de la primera vigencia: retiro (UPDATE de reemplazadoEn) e inserción en la misma transacción, como inv_precios.
      const revision = await guardarSeries(cliente, [{ codigo: "TRM", fuente: FUENTE_TRM, valores: [{ desde: sumar(hoy, -2), hasta: hoy, valor: "3922.00" }] }]);
      expect(revision[0]).toMatchObject({ nuevas: 0, revisadas: 1, retiradas: 1, fallo: null });
      // Lo mismo otra vez no escribe nada.
      const igual = await guardarSeries(cliente, [{ codigo: "TRM", fuente: FUENTE_TRM, valores: [{ desde: sumar(hoy, -2), hasta: hoy, valor: "3922.00" }] }]);
      expect(igual[0]).toMatchObject({ nuevas: 0, revisadas: 0, retiradas: 0, sinCambios: 1, fallo: null });

      // estadoSerie (la huella de frescura) lee como inv_precios sin 42501.
      const estado = await estadoSerie(cliente, "TRM", hoy);
      expect(estado.ultimo?.valor).toBeDefined();
      expect(iso(estado.ultimo!.hasta)).toBe(iso(hoy));

      // El candado de asesoría que toma guardarSeries (por sí solo, como inv_precios).
      const candado = await tx.$queryRawUnsafe<{ ok: number }[]>("SELECT 1 AS ok FROM pg_advisory_xact_lock(hashtext('008:serie-oficial:TRM'))");
      expect(candado).toEqual([{ ok: 1 }]);

      await tx.$executeRawUnsafe("RESET ROLE");
      const filas = await tx.$queryRawUnsafe<{ vigente: boolean; hoy: boolean; retirada_hoy: boolean }[]>(
        `SELECT "reemplazadoEn" IS NULL AS vigente, "traidoEn" = now() AS hoy, COALESCE("reemplazadoEn" = now(), false) AS retirada_hoy
         FROM valor_serie_oficial WHERE serie = 'TRM' AND desde >= DATE '${iso(sumar(hoy, -2))}' ORDER BY desde, "traidoEn", valor`,
      );
      // 3 filas: la primera retirada (con la hora de la base), su revisión vigente y la de mañana; todas con la hora de la base.
      expect(filas).toHaveLength(3);
      expect(filas.filter((f) => f.vigente)).toHaveLength(2);
      expect(filas.filter((f) => !f.vigente)).toEqual([{ vigente: false, hoy: true, retirada_hoy: true }]);
      expect(filas.every((f) => f.hoy)).toBe(true);
    });
  });
});

describe("inv_precios y la TRM: lo que el disparador valor_serie_oficial_rol rechaza", () => {
  const casos = async (tx: Tx): Promise<{ hoy: Date; hoyIso: string }> => {
    const hoy = await hoyDeLaBase(tx);
    return { hoy, hoyIso: iso(hoy) };
  };

  it("rechaza otra serie, otra fuente, un valor fuera de la banda, una vigencia de 7 días y un desde de más de un día de adelanto; y deja pasar los bordes", async () => {
    await enRollback(db, async (tx) => {
      const { hoy, hoyIso } = await casos(tx);
      await tx.$executeRawUnsafe("SET LOCAL ROLE inv_precios");

      // Ajenas: insufficient_privilege (42501), sin valores en el mensaje.
      // El texto propio del disparador distingue su rechazo de «permission denied for table valor_serie_oficial» (que también es 42501 y nombra la tabla).
      const tpm = await intentar(tx, insertar("TPM", "banrep:DF_CBR_DAILY_HIST.IRCBRM01.PA", hoyIso, hoyIso, "9.25"));
      expect(tpm?.codigo).toBe("42501");
      expect(tpm?.mensaje).toContain(MSG.soloTrm);
      expect(tpm?.mensaje).not.toContain(MSG.soloSfc);
      expect(tpm?.mensaje).not.toMatch(/permission denied/i);
      expect(tpm?.mensaje).not.toContain("9.25");
      const banrep = await intentar(tx, insertar("TRM", "banrep:DF_TRM_DAILY_HIST", hoyIso, hoyIso, "3921.55"));
      expect(banrep?.codigo).toBe("42501");
      expect(banrep?.mensaje).toContain(MSG.soloSfc);
      expect(banrep?.mensaje).not.toMatch(/permission denied/i);
      const otraSfc = await intentar(tx, insertar("TRM", "sfc:otro-dataset", hoyIso, hoyIso, "3921.55"));
      expect(otraSfc?.codigo).toBe("42501");
      expect(otraSfc?.mensaje).toContain(MSG.soloSfc);
      expect(otraSfc?.mensaje).not.toMatch(/permission denied/i);

      // Fuera de la banda 100…50000 (incluidos): check_violation (23514).
      for (const valor of ["99", "99.99", "50001", "50000.01"]) {
        const f = await intentar(tx, insertar("TRM", FUENTE_TRM, hoyIso, hoyIso, valor));
        expect(f?.codigo, valor).toBe("23514");
        expect(f?.mensaje, valor).toContain(MSG.banda);
        expect(f?.mensaje, valor).not.toContain(valor);
      }
      for (const valor of ["100", "50000", "3921.55"]) expect(await intentar(tx, insertar("TRM", FUENTE_TRM, hoyIso, hoyIso, valor)), valor).toBeNull();

      // Vigencia: hasta − desde ≤ 6 (7 días contados, cerrada en los dos extremos).
      const largo = await intentar(tx, insertar("TRM", FUENTE_TRM, iso(sumar(hoy, -7)), hoyIso, "3921.55"));
      expect(largo?.codigo).toBe("23514");
      expect(largo?.mensaje).toContain(MSG.largo);
      expect(await intentar(tx, insertar("TRM", FUENTE_TRM, iso(sumar(hoy, -6)), hoyIso, "3921.55"))).toBeNull();

      // Adelanto: desde ≤ hoy + 1.
      const lejos = await intentar(tx, insertar("TRM", FUENTE_TRM, iso(sumar(hoy, 2)), iso(sumar(hoy, 2)), "3921.55"));
      expect(lejos?.codigo).toBe("23514");
      expect(lejos?.mensaje).toContain(MSG.adelanto);
      expect(await intentar(tx, insertar("TRM", FUENTE_TRM, iso(sumar(hoy, 1)), iso(sumar(hoy, 1)), "3921.55"))).toBeNull();
      // Una vigencia que empieza hoy y llega hasta el sábado de adelanto sí entra (el límite es el desde).
      expect(await intentar(tx, insertar("TRM", FUENTE_TRM, hoyIso, iso(sumar(hoy, 3)), "3921.55"))).toBeNull();
    });
  });

  it("rechaza retirar una fila que no es de la TRM, borrar, y cambiar otra columna; el retiro de una TRM vigente sí pasa", async () => {
    await enRollback(db, async (tx) => {
      const { hoy, hoyIso } = await casos(tx);
      // Siembra como el dueño (inv_dueno: la vía B): una TPM y una TRM vigentes de hoy.
      await tx.$executeRawUnsafe("SET LOCAL ROLE inv_dueno");
      await tx.$executeRawUnsafe(insertar("TPM", "banrep:DF_CBR_DAILY_HIST.IRCBRM01.PA", hoyIso, hoyIso, "9.25"));
      await tx.$executeRawUnsafe(insertar("TRM", FUENTE_TRM, hoyIso, hoyIso, "3921.55"));
      await tx.$executeRawUnsafe("RESET ROLE");
      await tx.$executeRawUnsafe("SET LOCAL ROLE inv_precios");

      const retiroTpm = await intentar(tx, `UPDATE valor_serie_oficial SET "reemplazadoEn" = now() WHERE serie = 'TPM' AND desde = DATE '${hoyIso}'`);
      expect(retiroTpm?.codigo).toBe("42501");
      expect(retiroTpm?.mensaje).toContain(MSG.retiraTrm);
      expect(retiroTpm?.mensaje).not.toMatch(/permission denied/i);
      const borrar = await intentar(tx, `DELETE FROM valor_serie_oficial WHERE serie = 'TRM' AND desde = DATE '${hoyIso}'`);
      expect(borrar?.codigo).toBe("42501");
      const cambiar = await intentar(tx, `UPDATE valor_serie_oficial SET valor = 4000 WHERE serie = 'TRM' AND desde = DATE '${hoyIso}'`);
      expect(cambiar?.codigo).toBe("42501");
      const truncar = await intentar(tx, "TRUNCATE valor_serie_oficial");
      expect(truncar?.codigo).toBe("42501");
      expect(await intentar(tx, `UPDATE valor_serie_oficial SET "reemplazadoEn" = now() WHERE serie = 'TRM' AND desde = DATE '${hoyIso}'`)).toBeNull();

      // Quien retira queda con la hora de la base (inv_solo_retiro) y la TPM sigue vigente.
      await tx.$executeRawUnsafe("RESET ROLE");
      const estado = await tx.$queryRawUnsafe<{ serie: string; vigente: boolean }[]>(
        `SELECT serie, "reemplazadoEn" IS NULL AS vigente FROM valor_serie_oficial WHERE desde = DATE '${iso(hoy)}' AND serie IN ('TPM', 'TRM') ORDER BY serie`,
      );
      expect(estado).toEqual([{ serie: "TPM", vigente: true }, { serie: "TRM", vigente: true }]);
    });
  });

  it(`cota inferior de fecha: insertar con hasta = hoy − ${COTA_DIAS} pasa y con hoy − ${COTA_DIAS + 1} es check_violation con el texto del disparador, sin valores ni fechas`, async () => {
    await enRollback(db, async (tx) => {
      const { hoy } = await casos(tx);
      await tx.$executeRawUnsafe("SET LOCAL ROLE inv_precios");
      const borde = iso(sumar(hoy, -COTA_DIAS));
      const fuera = iso(sumar(hoy, -(COTA_DIAS + 1)));
      expect(await intentar(tx, insertar("TRM", FUENTE_TRM, borde, borde, "3921.55"))).toBeNull();
      const f = await intentar(tx, insertar("TRM", FUENTE_TRM, fuera, fuera, "3921.55"));
      expect(f?.codigo).toBe("23514");
      expect(f?.mensaje).toContain(MSG.antigua);
      expect(f?.mensaje).not.toContain("3921.55");
      expect(f?.mensaje).not.toContain(fuera);
      // Una vigencia que empieza antes pero termina en el borde sí entra: la cota mira el hasta.
      expect(await intentar(tx, insertar("TRM", FUENTE_TRM, iso(sumar(hoy, -(COTA_DIAS + 3))), borde, "3921.55"))).toBeNull();
      // Y la que termina un día antes del borde, aunque empiece más atrás, no.
      const antes = await intentar(tx, insertar("TRM", FUENTE_TRM, iso(sumar(hoy, -(COTA_DIAS + 3))), fuera, "3921.55"));
      expect(antes?.codigo).toBe("23514");
      expect(antes?.mensaje).toContain(MSG.antigua);
    });
  });

  it(`cota inferior de fecha en el retiro: una TRM sembrada por el dueño con hasta = hoy − ${COTA_DIAS} se retira; con hoy − ${COTA_DIAS + 1} es 42501 con el texto del disparador`, async () => {
    await enRollback(db, async (tx) => {
      const { hoy } = await casos(tx);
      const borde = iso(sumar(hoy, -COTA_DIAS));
      const fuera = iso(sumar(hoy, -(COTA_DIAS + 1)));
      await tx.$executeRawUnsafe("SET LOCAL ROLE inv_dueno");
      await tx.$executeRawUnsafe(insertar("TRM", FUENTE_TRM, borde, borde, "3921.55"));
      await tx.$executeRawUnsafe(insertar("TRM", FUENTE_TRM, fuera, fuera, "3921.56"));
      await tx.$executeRawUnsafe("RESET ROLE");
      await tx.$executeRawUnsafe("SET LOCAL ROLE inv_precios");
      const retirar = (dia: string): string => `UPDATE valor_serie_oficial SET "reemplazadoEn" = now() WHERE serie = 'TRM' AND desde = DATE '${dia}'`;
      const f = await intentar(tx, retirar(fuera));
      expect(f?.codigo).toBe("42501");
      expect(f?.mensaje).toContain(MSG.retiroAntiguo);
      expect(f?.mensaje).not.toMatch(/permission denied/i);
      expect(f?.mensaje).not.toContain("3921");
      expect(await intentar(tx, retirar(borde))).toBeNull();
    });
  });

  it("el retiro legítimo del planificador pasa: una revisión de una TRM de hoy − 35 (el margen de la tarea trm) retira la vigente y inserta la nueva, también si la vigente es de otra fuente", async () => {
    await enRollback(db, async (tx) => {
      const { hoy } = await casos(tx);
      const dia = sumar(hoy, -35);
      const otroDia = sumar(hoy, -34);
      // Siembra como el dueño: una vigente de la SFC y otra de BanRep (la vía B), ambas en el margen de la tarea.
      await tx.$executeRawUnsafe("SET LOCAL ROLE inv_dueno");
      await tx.$executeRawUnsafe(insertar("TRM", FUENTE_TRM, iso(dia), iso(dia), "3921.55"));
      await tx.$executeRawUnsafe(insertar("TRM", "banrep:DF_TRM_DAILY_HIST", iso(otroDia), iso(otroDia), "3922.55"));
      await tx.$executeRawUnsafe("RESET ROLE");
      await tx.$executeRawUnsafe("SET LOCAL ROLE inv_precios");
      const revision = await guardarSeries(prestar(tx), [
        { codigo: "TRM", fuente: FUENTE_TRM, valores: [{ desde: dia, hasta: dia, valor: "3930.00" }, { desde: otroDia, hasta: otroDia, valor: "3931.00" }] },
      ]);
      expect(revision[0]).toMatchObject({ nuevas: 0, revisadas: 2, retiradas: 2, fallo: null });
    });
  });

  it("un valor NaN de inv_precios se rechaza", async () => {
    await enRollback(db, async (tx) => {
      const { hoyIso } = await casos(tx);
      await tx.$executeRawUnsafe("SET LOCAL ROLE inv_precios");
      const f = await intentar(tx, insertar("TRM", FUENTE_TRM, hoyIso, hoyIso, "'NaN'"));
      expect(f?.codigo).toBe("23514");
      // Dos defensas lo frenan: la banda del disparador (en el SQL: `NEW."valor" < 100 OR NEW."valor" > 50000`; PostgreSQL ordena NaN por encima de todo, así que NaN > 50000
      // es verdadero) y el CHECK valor_serie_oficial_valor_chk de la tabla (`valor > 0 AND valor <> 'NaN'`, migración datos_oficiales). Los dos dan 23514. Por el orden de
      // ejecución de PostgreSQL (los disparadores BEFORE de fila corren antes que los CHECK de la tabla) debe frenarlo primero el disparador; la aserción del texto lo
      // distingue del mensaje del CHECK («violates check constraint»). Escrito sin poder correr la integración: si habla el CHECK, esta aserción falla y lo dice.
      expect(f?.mensaje).toContain(MSG.banda);
    });
  });

  it("no puede tocar lo que ya estaba cerrado: reabrir y volver a fechar siguen prohibidos por inv_solo_retiro (el disparador anterior se queda)", async () => {
    await enRollback(db, async (tx) => {
      const { hoyIso } = await casos(tx);
      await tx.$executeRawUnsafe("SET LOCAL ROLE inv_dueno");
      await tx.$executeRawUnsafe(insertar("TRM", FUENTE_TRM, hoyIso, hoyIso, "3921.55"));
      await tx.$executeRawUnsafe(`UPDATE valor_serie_oficial SET "reemplazadoEn" = now() WHERE serie = 'TRM' AND desde = DATE '${hoyIso}'`);
      await tx.$executeRawUnsafe("RESET ROLE");
      await tx.$executeRawUnsafe("SET LOCAL ROLE inv_precios");
      const reabrir = await intentar(tx, `UPDATE valor_serie_oficial SET "reemplazadoEn" = NULL WHERE serie = 'TRM' AND desde = DATE '${hoyIso}'`);
      expect(reabrir?.codigo).toBe("23001"); // restrict_violation
      expect(reabrir?.mensaje).toMatch(/lo retirado no se reabre|solo se puede marcar el retiro/);
    });
  });
});

describe("el dueño y el superusuario siguen sin restricción (vía B: importar-series)", () => {
  it("inv_dueno inserta otra serie, otra fuente, valores fuera de la banda, vigencias largas y desde lejano", async () => {
    await enRollback(db, async (tx) => {
      const hoy = await hoyDeLaBase(tx);
      const hoyIso = iso(hoy);
      await tx.$executeRawUnsafe("SET LOCAL ROLE inv_dueno");
      const filas = [
        insertar("TPM", "banrep:DF_CBR_DAILY_HIST.IRCBRM01.PA", hoyIso, hoyIso, "9.25"),
        insertar("TRM", "banrep:DF_TRM_DAILY_HIST", iso(sumar(hoy, -30)), iso(sumar(hoy, -30)), "3921.55"),
        insertar("TRM", FUENTE_TRM, iso(sumar(hoy, -29)), iso(sumar(hoy, -29)), "99"),
        insertar("TRM", FUENTE_TRM, iso(sumar(hoy, -28)), iso(sumar(hoy, -28)), "50001"),
        insertar("TRM", FUENTE_TRM, iso(sumar(hoy, -27)), iso(sumar(hoy, -17)), "3921.55"),
        insertar("TRM", FUENTE_TRM, iso(sumar(hoy, 10)), iso(sumar(hoy, 10)), "3921.55"),
        insertar("TRM", FUENTE_TRM, iso(sumar(hoy, -(COTA_DIAS + 20))), iso(sumar(hoy, -(COTA_DIAS + 20))), "3921.55"),
      ];
      for (const f of filas) expect(await intentar(tx, f), f).toBeNull();
      // Y retira lo anterior a la cota, que inv_precios no puede retirar (se siembra de verdad: el SAVEPOINT de `intentar` deshace lo anterior).
      const viejo = iso(sumar(hoy, -(COTA_DIAS + 20)));
      await tx.$executeRawUnsafe(insertar("TRM", FUENTE_TRM, viejo, viejo, "3921.55"));
      expect(await intentar(tx, `UPDATE valor_serie_oficial SET "reemplazadoEn" = now() WHERE serie = 'TRM' AND desde = DATE '${viejo}'`)).toBeNull();
      await tx.$executeRawUnsafe("RESET ROLE");
      // El superusuario de la conexión, igual.
      expect(await intentar(tx, insertar("TRM", "banrep:DF_TRM_DAILY_HIST", iso(sumar(hoy, -90)), iso(sumar(hoy, -90)), "99"))).toBeNull();
    });
  });

  it("control: inv_precios no es miembro del dueño de la tabla (sin esto, todo lo anterior probaría al dueño)", async () => {
    await enRollback(db, async (tx) => {
      const f = await tx.$queryRawUnsafe<{ miembro: boolean }[]>(
        `SELECT pg_has_role('inv_precios', (SELECT relowner FROM pg_class WHERE oid = 'public.valor_serie_oficial'::regclass), 'USAGE') AS miembro`,
      );
      expect(f).toEqual([{ miembro: false }]);
    });
  });
});
