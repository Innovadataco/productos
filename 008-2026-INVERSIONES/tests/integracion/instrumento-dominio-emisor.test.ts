// La columna "dominioEmisor" de instrumento (INV-SPEC-17 / D-042; migración de F3) contra la base de PRUEBAS:
// - su CHECK instrumento_dominio_emisor_chk: nulo, o de una ACCION con el formato de un dominio (minúsculas, etiquetas LDH, al menos dos, la última solo letras,
//   hasta 253 caracteres, sin punycode «xn--»); solo FORMATO: la base NO frena sufijos genéricos (com.co, gov.co), «www.» ni plataformas (github.io); la app los revalida al LEER
//   (referenciaAceptada trata como texto un dominio guardado que no pase validarDominioEmisor) y el Líder los compara a mano antes del UPDATE;
// - los permisos: inv_app REAL (privilegios.sql aplicado tal cual y SET LOCAL ROLE inv_app, todo en ROLLBACK) LEE la columna y NO puede actualizarla ni insertarla
//   (42501); la escribe el dueño de la base (inv_dueno en producción). inv_ia, inv_alertas e inv_precios no la leen: lo prueba el texto de privilegios.sql en
//   tests/unit/produccion/privilegios-decretos.test.ts (sus SELECT sobre instrumento son por columna y ninguna es esta).
// - sin disparador que compare con el dominio: la base acepta cualquier referencia de formato válido (riesgo residual declarado; lo frena el camino de escritura).
// Datos inventados: solo dominios `.test`.
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DOMINIOS_BUENOS } from "../unit/datos-oficiales/decretos/dominio-emisor.casos";
import { enRollbackComoApp, exigirBaseYSuperusuario, type TxApp } from "./apoyo/inv-app-real";

const db = new PrismaClient();
const corrida = Date.now().toString(36).slice(-6);
let n = 0;
const unico = () => `${corrida}${(n += 1)}`;
class Deshacer extends Error {}

/** Corre `cuerpo` en una transacción que siempre se deshace; devuelve el error que lanzó o null. */
async function deshecha(cuerpo: (tx: TxApp) => Promise<void>): Promise<string | null> {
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

/** Inserta una especie y le pone el dominio (null = sin dominio) como lo haría el dueño; devuelve el error de la base o null. */
const conDominio = (tipo: "ACCION" | "FIC", dominio: string | null): Promise<string | null> =>
  deshecha(async (tx) => {
    const id = `ins-dom-${unico()}`;
    if (tipo === "FIC") await tx.$executeRawUnsafe(`INSERT INTO instrumento (id, tipo, "codigoFic", nombre) VALUES ('${id}', 'FIC', '9${unico()}', 'Fondo ficticio')`);
    else await tx.$executeRawUnsafe(`INSERT INTO instrumento (id, tipo, nemotecnico, nombre) VALUES ('${id}', 'ACCION', 'FICTD${unico()}', 'Ficticia')`);
    await tx.$executeRaw`UPDATE instrumento SET "dominioEmisor" = ${dominio} WHERE id = ${id}`;
  });

beforeAll(async () => {
  await exigirBaseYSuperusuario(db);
});
afterAll(async () => {
  await db.$disconnect();
});

describe("instrumento_dominio_emisor_chk · el formato del dominio", () => {
  it("la columna existe, es de texto y admite nulo (la gran mayoría de las especies no tiene dominio)", async () => {
    const c = await db.$queryRaw<{ tipo: string; nulo: string }[]>`SELECT data_type AS tipo, is_nullable AS nulo FROM information_schema.columns WHERE table_name = 'instrumento' AND column_name = 'dominioEmisor'`;
    expect(c).toEqual([{ tipo: "text", nulo: "YES" }]);
    expect(await conDominio("ACCION", null)).toBeNull();
  });

  it.each(DOMINIOS_BUENOS.map((d) => [d] as const))("una acción con el dominio %s se guarda", async (dominio) => {
    expect(await conDominio("ACCION", dominio)).toBeNull();
  });

  it("el dominio de 253 caracteres justos se guarda y el de 254 no", async () => {
    const con = (ultima: number) => `${"a".repeat(63)}.${"b".repeat(63)}.${"c".repeat(63)}.${"d".repeat(ultima)}.test`;
    expect(con(56)).toHaveLength(253);
    expect(con(57)).toHaveLength(254);
    expect(await conDominio("ACCION", con(56))).toBeNull();
    expect(await conDominio("ACCION", con(57))).toMatch(/instrumento_dominio_emisor_chk/);
  });

  it.each([
    ["com", "una sola etiqueta"],
    ["emisor", "una sola etiqueta"],
    ["", "vacío"],
    [" ", "solo un espacio"],
    ["EMISOR-FICTICIO.TEST", "mayúsculas"],
    ["Emisor-ficticio.test", "una mayúscula"],
    ["emisor-ficticio.test.", "punto final"],
    [".emisor-ficticio.test", "punto inicial"],
    ["emisor..ficticio.test", "etiqueta vacía"],
    ["https://emisor-ficticio.test", "con esquema"],
    ["emisor-ficticio.test/x", "con ruta"],
    ["emisor-ficticio.test:8443", "con puerto"],
    ["usuario@emisor-ficticio.test", "con usuario"],
    ["192.0.2.10", "una IPv4"],
    ["[2001:db8::1]", "una IPv6"],
    ["emisor-ficticio.t", "la última etiqueta de una letra"],
    ["emisor-ficticio.te5t", "la última etiqueta con un dígito"],
    ["-emisor.test", "etiqueta que empieza con guion"],
    ["emisor-.test", "etiqueta que termina con guion"],
    ["emisor_ficticio.test", "guion bajo"],
    ["émisor-ficticio.test", "Unicode"],
    ["emisor ficticio.test", "espacio"],
    ["emisor-ficticio.test\n", "salto de línea final"],
    ["xn--misor-ficticio-wmb.test", "punycode en la primera etiqueta"],
    ["emisor-ficticio.xn--test", "punycode en la última"],
    ["ir.xn--ficticio-8ya.test", "punycode en el medio"],
    [`${"a".repeat(64)}.test`, "una etiqueta de 64 caracteres"],
  ])("el dominio %j (%s) lo rechaza la base", async (dominio) => {
    expect(await conDominio("ACCION", dominio), JSON.stringify(dominio)).toMatch(/instrumento_dominio_emisor_chk/);
  });

  it("solo una ACCION puede tener dominio: un fondo (FIC) con dominio lo rechaza la base, sin dominio pasa", async () => {
    expect(await conDominio("FIC", "emisor-ficticio.test")).toMatch(/instrumento_dominio_emisor_chk/);
    expect(await conDominio("FIC", null)).toBeNull();
  });

  it("una especie ya guardada con dominio no puede pasar a ser un fondo (el CHECK mira las dos columnas)", async () => {
    const e = await deshecha(async (tx) => {
      const id = `ins-dom-${unico()}`;
      await tx.$executeRawUnsafe(`INSERT INTO instrumento (id, tipo, nemotecnico, "codigoFic", nombre) VALUES ('${id}', 'ACCION', 'FICTD${unico()}', '9${unico()}', 'Ficticia')`);
      await tx.$executeRaw`UPDATE instrumento SET "dominioEmisor" = 'emisor-ficticio.test' WHERE id = ${id}`;
      await tx.$executeRaw`UPDATE instrumento SET tipo = 'FIC' WHERE id = ${id}`;
    });
    expect(e).toMatch(/instrumento_dominio_emisor_chk/);
  });

  it("SIN disparador que compare con el dominio: la base acepta una referencia de formato válido de OTRO dominio (el camino de escritura la rechaza; riesgo residual declarado)", async () => {
    const e = await deshecha(async (tx) => {
      const id = `ins-dom-${unico()}`;
      await tx.$executeRawUnsafe(`INSERT INTO instrumento (id, tipo, nemotecnico, nombre) VALUES ('${id}', 'ACCION', 'FICTD${unico()}', 'Ficticia')`);
      await tx.$executeRaw`UPDATE instrumento SET "dominioEmisor" = 'emisor-ficticio.test' WHERE id = ${id}`;
      const carga = `car-dom-${unico()}`;
      const dueno = `usu-dom-${unico()}`;
      await tx.$executeRawUnsafe(`INSERT INTO usuario (id, email, rol) VALUES ('${dueno}', 'dominio-${unico()}@ejemplo.invalid', 'DUENO')`);
      await tx.$executeRawUnsafe(
        `INSERT INTO carga_archivo (id, "tipoFuente", "nombreArchivo", sha256, estado, "cargadoPorId") VALUES ('${carga}', 'REGISTRO_DECRETOS', 'x.ficticio.csv', '${"e".repeat(64)}', 'CARGADO', '${dueno}')`,
      );
      const ff = `ff-dom-${unico()}`;
      await tx.$executeRawUnsafe(`INSERT INTO fila_fuente (id, "tipoFuente", "claveNatural", ocurrencia, "primeraCargaId", "primeraFilaNo", crudo) VALUES ('${ff}', 'REGISTRO_DECRETOS', '${unico().padEnd(64, "0")}', 1, '${carga}', 2, '{}')`);
      await tx.$executeRawUnsafe(
        `INSERT INTO dividendo_decretado (id, "filaFuenteId", "instrumentoId", tipo, "valorPorAccion", "fechaAnuncio", cuota, "fechaEx", "fechaPago", moneda, "referenciaOficial", version) ` +
          `VALUES ('dd-dom-${unico()}', '${ff}', '${id}', 'ORDINARIO', 4.6, DATE '2021-03-17', 1, DATE '2021-04-14', DATE '2021-04-21', 'COP', 'https://otro-emisor-ficticio.test/x', 1)`,
      );
    });
    expect(e).toBeNull();
  });
});

describe("\"dominioEmisor\" · permisos de inv_app REAL (privilegios.sql tal cual, en ROLLBACK)", () => {
  const sembrar = async (tx: TxApp): Promise<void> => {
    await tx.$executeRawUnsafe(`INSERT INTO instrumento (id, tipo, nemotecnico, nombre, "dominioEmisor") VALUES ('ins-perm-${corrida}', 'ACCION', 'FICTP${corrida}', 'Ficticia permisos', 'emisor-ficticio.test')`);
  };

  it("inv_app LEE el dominio (SELECT de la tabla entera)", async () => {
    await enRollbackComoApp(db, sembrar, async (tx) => {
      const r = await tx.$queryRawUnsafe<{ d: string }[]>(`SELECT "dominioEmisor" AS d FROM instrumento WHERE id = 'ins-perm-${corrida}'`);
      expect(r).toEqual([{ d: "emisor-ficticio.test" }]);
      expect(await tx.instrumento.count({ where: { id: `ins-perm-${corrida}` } })).toBe(1);
    });
  });

  it("inv_app NO puede actualizar \"dominioEmisor\" (42501): ni la columna sola, ni con otras, ni a nulo, ni toda la tabla", async () => {
    for (const sql of [
      `UPDATE instrumento SET "dominioEmisor" = 'otro-emisor-ficticio.test' WHERE id = 'ins-perm-${corrida}'`,
      `UPDATE instrumento SET "dominioEmisor" = NULL WHERE id = 'ins-perm-${corrida}'`,
      `UPDATE instrumento SET "dominioEmisor" = 'otro-emisor-ficticio.test', nombre = 'x' WHERE id = 'ins-perm-${corrida}'`,
      `UPDATE instrumento SET nombre = 'x' WHERE id = 'ins-perm-${corrida}'`,
    ]) {
      // Cada intento aborta la transacción: va en su propia corrida.
      await enRollbackComoApp(db, sembrar, async (tx) => {
        await expect(tx.$executeRawUnsafe(sql), sql).rejects.toThrow(/42501|permission denied/);
      });
    }
  });

  it("inv_app NO puede insertar una especie con dominio, ni borrar la especie (42501)", async () => {
    for (const sql of [
      `INSERT INTO instrumento (id, tipo, nemotecnico, nombre, "dominioEmisor") VALUES ('ins-perm-2-${corrida}', 'ACCION', 'FICTQ${corrida}', 'Ficticia 2', 'emisor-ficticio.test')`,
      `DELETE FROM instrumento WHERE id = 'ins-perm-${corrida}'`,
    ]) {
      await enRollbackComoApp(db, sembrar, async (tx) => {
        await expect(tx.$executeRawUnsafe(sql), sql).rejects.toThrow(/42501|permission denied/);
      });
    }
  });

  it("has_column_privilege: inv_app tiene SELECT y no tiene UPDATE ni INSERT sobre la columna", async () => {
    await enRollbackComoApp(db, sembrar, async (tx) => {
      const r = await tx.$queryRawUnsafe<{ s: boolean; u: boolean; i: boolean }[]>(
        `SELECT has_column_privilege('inv_app', 'public.instrumento', 'dominioEmisor', 'SELECT') AS s, has_column_privilege('inv_app', 'public.instrumento', 'dominioEmisor', 'UPDATE') AS u, has_column_privilege('inv_app', 'public.instrumento', 'dominioEmisor', 'INSERT') AS i`,
      );
      expect(r).toEqual([{ s: true, u: false, i: false }]);
    });
  });
});
