// Los permisos de inv_app para los decretos (D1) contra PostgreSQL, con los GRANT de docker/migrador/privilegios.sql dados a un
// rol sin privilegios (tests/integracion/apoyo/rol-decretos.ts): el camino único real (registrarDecreto → guardarDecretos)
// corre con SOLO esas columnas (INSERT por columna y UPDATE de "reemplazadoEn"); la base pone los instantes; y lo que inv_app
// no debe poder (nombrar un instante, editar, borrar, tocar la reversión de una carga) da 42501. Datos inventados.
import { randomBytes } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Llavero } from "@/cifrado/llavero";
import type { PedidoDecreto } from "@/datos-oficiales/decretos/formulario";
import { claveNaturalDecreto } from "@/datos-oficiales/decretos/guardar";
import { registrarDecreto } from "@/datos-oficiales/decretos/registrar";
import { conRolDecretos, type RolDecretos } from "./apoyo/rol-decretos";

const db = new PrismaClient();
const corrida = String(Date.now()).slice(-6);
const LLAVERO: Llavero = { activa: "v1", claves: new Map([["v1", randomBytes(32)]]) };
const AHORA = new Date("2027-06-01T12:00:00Z");
let rol: RolDecretos;
let autorId = "";
const especie = `FICTP${corrida}`;

const pedido = (valorPorAccion: string, versionBase: number, extra: Partial<PedidoDecreto["cuotas"][number]> = {}): PedidoDecreto => ({
  especie, tipo: "ORDINARIO", fechaAnuncio: "2027-01-12", moneda: "COP", referencia: "sfc:ficticio-permisos", nota: null,
  cuotas: [{ cuota: 1, valorPorAccion, fechaEx: "2027-03-15", fechaPago: "2027-03-29", versionBase, anulada: false, nota: null, ...extra }],
});
const negado = async (sql: string) => {
  await expect(rol.cliente.$executeRawUnsafe(sql)).rejects.toThrow(/42501|permission denied/);
};

beforeAll(async () => {
  autorId = (await db.usuario.create({ data: { email: `dueno-permisos-${corrida}@ejemplo.invalid`, rol: "DUENO" } })).id;
  await db.instrumento.create({ data: { tipo: "ACCION", nemotecnico: especie, nombre: "Ficticia permisos" } });
  rol = await conRolDecretos(db);
});
afterAll(async () => {
  await rol?.soltar();
  await db.$disconnect();
});

describe("inv_app y los decretos · los GRANT del archivo, por columna", () => {
  it("el cliente corre con el rol limitado, no como el dueño de la base", async () => {
    expect(await rol.usuario()).toBe("pg_use_reserved_connections");
  });

  it("registra, corrige y anula con el dominio real; el autor queda y los instantes los pone la base", async () => {
    expect(await registrarDecreto(rol.cliente, pedido("44", 0), { autorId, llavero: LLAVERO, ahora: AHORA })).toMatchObject({ estado: "APLICADO", conteos: { nuevos: 1 } });
    expect(await registrarDecreto(rol.cliente, pedido("45", 1), { autorId, llavero: LLAVERO, ahora: AHORA })).toMatchObject({ estado: "APLICADO", conteos: { versiones: 1 } });
    expect(await registrarDecreto(rol.cliente, pedido("45", 2, { anulada: true, nota: "duplicado" }), { autorId, llavero: LLAVERO, ahora: AHORA })).toMatchObject({ estado: "APLICADO", conteos: { anulaciones: 1 } });
    const instrumento = await db.instrumento.findUniqueOrThrow({ where: { nemotecnico: especie } });
    const filas = await db.dividendoDecretado.findMany({ where: { instrumentoId: instrumento.id }, orderBy: { version: "asc" } });
    expect(filas.map((f) => [f.version, f.reemplazadoEn === null, f.anulada, f.registradoPorId])).toEqual([[1, false, false, autorId], [2, false, false, autorId], [3, true, true, autorId]]);
    for (const f of filas) expect(Math.abs(Date.now() - f.registradoEn.getTime())).toBeLessThan(300_000);
    const carga = await db.cargaArchivo.findFirstOrThrow({ where: { cargadoPorId: autorId, nombreArchivo: "formulario-decretos" } });
    expect(Math.abs(Date.now() - carga.cargadoEn.getTime())).toBeLessThan(300_000);
  });

  it("nombrar un instante o lo de la reversión de una carga da 42501 (antes de cualquier disparador)", async () => {
    await negado(`INSERT INTO dividendo_decretado (id, "registradoEn") VALUES ('x-perm', TIMESTAMPTZ '2019-02-11 10:37:00+00')`);
    await negado(`INSERT INTO dividendo_decretado (id, "reemplazadoEn") VALUES ('x-perm', now())`);
    await negado(`INSERT INTO carga_archivo (id, "cargadoEn") VALUES ('x-perm', TIMESTAMPTZ '2019-02-11 10:37:00+00')`);
    await negado(`INSERT INTO carga_archivo (id, "revertidaEn") VALUES ('x-perm', now())`);
  });

  it("no edita ni borra: ni decretos, ni cargas, ni filas crudas; del decreto solo se actualiza \"reemplazadoEn\"", async () => {
    await negado(`UPDATE dividendo_decretado SET "valorPorAccion" = 1`);
    await negado(`UPDATE dividendo_decretado SET nota = 'x'`);
    await negado(`UPDATE dividendo_decretado SET anulada = true`);
    await negado("DELETE FROM dividendo_decretado");
    await negado(`UPDATE carga_archivo SET estado = 'REVERTIDO'`);
    await negado("DELETE FROM carga_archivo");
    await negado(`UPDATE fila_fuente SET "primeraFilaNo" = 9`);
    await negado("DELETE FROM fila_fuente");
    await negado("DELETE FROM fila_de_carga");
    await negado("TRUNCATE dividendo_decretado");
  });
});

describe("inv_app y los decretos · el dominio del emisor de la especie (D-042)", () => {
  const conPagina = (referencia: string, fechaAnuncio: string): PedidoDecreto => ({ ...pedido("46", 0), referencia, fechaAnuncio });

  it("el camino único lee el dominio de la especie con SOLO el SELECT de inv_app y compara con él: la página del emisor se guarda; la de otro dominio, no", async () => {
    await db.$executeRaw`UPDATE instrumento SET "dominioEmisor" = 'emisor-ficticio.test' WHERE nemotecnico = ${especie}`;
    expect(await registrarDecreto(rol.cliente, conPagina("https://ir.emisor-ficticio.test/aviso", "2027-02-01"), { autorId, llavero: LLAVERO, ahora: AHORA })).toMatchObject({ estado: "APLICADO", conteos: { nuevos: 1 } });
    expect(await registrarDecreto(rol.cliente, conPagina("https://otro-emisor-ficticio.test/aviso", "2027-02-02"), { autorId, llavero: LLAVERO, ahora: AHORA })).toEqual({ estado: "INVALIDO", campos: [{ campo: "referencia", codigo: "REFERENCIA_FUERA_DEL_EMISOR" }] });
    await db.$executeRaw`UPDATE instrumento SET "dominioEmisor" = NULL WHERE nemotecnico = ${especie}`;
    expect(await registrarDecreto(rol.cliente, conPagina("https://emisor-ficticio.test/aviso", "2027-02-03"), { autorId, llavero: LLAVERO, ahora: AHORA })).toEqual({ estado: "INVALIDO", campos: [{ campo: "referencia", codigo: "EMISOR_SIN_DOMINIO" }] });
  });

  it("lee la columna y no la escribe: SELECT sí; UPDATE, INSERT y DELETE sobre instrumento dan 42501", async () => {
    await expect(rol.cliente.$queryRawUnsafe(`SELECT "dominioEmisor" FROM instrumento LIMIT 1`)).resolves.toBeDefined();
    await negado(`UPDATE instrumento SET "dominioEmisor" = 'otro-emisor-ficticio.test'`);
    await negado(`UPDATE instrumento SET "dominioEmisor" = NULL`);
    await negado(`INSERT INTO instrumento (id, tipo, nemotecnico, nombre, "dominioEmisor") VALUES ('x-perm-dom', 'ACCION', 'FICTX${corrida}', 'x', 'emisor-ficticio.test')`);
    await negado("DELETE FROM instrumento");
  });
});

describe("inv_app y los decretos · lo que inserta solo puede ser de REGISTRO_DECRETOS (A1), de esta transacción y con dueño (M-1), y no retira sin sucesora (M1)", () => {
  const AJENAS = ["TRII_CAJA", "TRII_ORDENES", "TRII_DIVIDENDOS", "AV_CERTIFICACION", "AV_LOTES", "REGISTRO_RENDIMIENTOS_FIC"];
  const rechazado = async (sql: string) => {
    await expect(rol.cliente.$executeRawUnsafe(sql)).rejects.toThrow(/23514|check_violation/);
  };
  const carga = (id: string, fuente: string, estado = "CARGADO") =>
    `INSERT INTO carga_archivo (id, "tipoFuente", "nombreArchivo", sha256, estado, "cargadoPorId") VALUES ('${id}', '${fuente}', 'x', '${"d".repeat(64)}', '${estado}', '${autorId}')`;
  const fila = (id: string, fuente: string, cargaId: string, clave: string) =>
    `INSERT INTO fila_fuente (id, "tipoFuente", "claveNatural", ocurrencia, "primeraCargaId", "primeraFilaNo", crudo) VALUES ('${id}', '${fuente}', '${clave.padEnd(64, "0")}', 1, '${cargaId}', 2, '{}')`;
  const vista = (cargaId: string, filaId: string, n: number) => `INSERT INTO fila_de_carga ("cargaId", "filaNo", "filaFuenteId") VALUES ('${cargaId}', ${n}, '${filaId}')`;
  /** Una carga de REGISTRO_DECRETOS ya confirmada (otra transacción), sembrada por el dueño: cada prueba la suya. */
  const cargaConfirmada = async (): Promise<string> =>
    (await db.cargaArchivo.create({ data: { tipoFuente: "REGISTRO_DECRETOS", nombreArchivo: "confirmada.ficticio.csv", sha256: "c".repeat(64), estado: "CARGADO", cargadoPorId: autorId } })).id;
  const filaDelDueno = async (fuente: "TRII_ORDENES" | "REGISTRO_DECRETOS", cargaId: string, clave: string): Promise<string> =>
    (await db.filaFuente.create({ data: { tipoFuente: fuente, claveNatural: clave.padEnd(64, "0"), ocurrencia: 1, primeraCargaId: cargaId, primeraFilaNo: 2, crudo: {} } })).id;
  const unico = () => `${corrida}${Math.random().toString(36).slice(2, 8)}`;

  it("una carga de cualquier otra fuente, o REGISTRO_DECRETOS que no sea CARGADO, se rechaza; la buena pasa", async () => {
    const u = unico();
    for (const f of AJENAS) await rechazado(carga(`c-${f}-${u}`, f));
    for (const e of ["REVERTIDO", "VALIDANDO", "RECHAZADO"]) await rechazado(carga(`c-${e}-${u}`, "REGISTRO_DECRETOS", e));
    await expect(rol.cliente.$executeRawUnsafe(carga(`c-ok-${u}`, "REGISTRO_DECRETOS"))).resolves.toBe(1);
  });

  it("una fila cruda de otra fuente (la llave de una fila futura de Trii o del FIC) o de una carga ajena se rechaza", async () => {
    const u = unico();
    const propia = await cargaConfirmada();
    for (const f of AJENAS) await rechazado(fila(`f-${f}-${u}`, f, propia, `sembrada-${f}-${u}`));
    const ajena = await db.cargaArchivo.create({ data: { tipoFuente: "TRII_ORDENES", nombreArchivo: "ajena.ficticio.csv", sha256: "e".repeat(64), estado: "CARGADO", cargadoPorId: autorId } });
    await rechazado(fila(`f-ajena-${u}`, "REGISTRO_DECRETOS", ajena.id, `sembrada-carga-ajena-${u}`));
  });

  it("M-1: sembrar por adelantado la fila de una versión futura (la llave sale de datos públicos) se rechaza: la carga ya está confirmada, no es de esta transacción", async () => {
    const u = unico();
    const confirmada = await cargaConfirmada();
    await rechazado(fila(`f-futura-${u}`, "REGISTRO_DECRETOS", confirmada, `futura-${u}`));
    // Tampoco con una carga propia sembrada en una sentencia aparte (otra transacción).
    await rol.cliente.$executeRawUnsafe(carga(`c-aparte-${u}`, "REGISTRO_DECRETOS"));
    await rechazado(fila(`f-futura2-${u}`, "REGISTRO_DECRETOS", `c-aparte-${u}`, `futura2-${u}`));
  });

  it("M-1: una carga y una fila nuevas en la MISMA transacción, pero sin decreto que use la fila con su llave, no sobreviven al cierre (con la revisión adelantada, 23514)", async () => {
    const u = unico();
    const sembrar = (inmediato: boolean) =>
      rol.cliente.$transaction(async (tx) => {
        await tx.$executeRawUnsafe(carga(`c-mismo-${u}`, "REGISTRO_DECRETOS"));
        await tx.$executeRawUnsafe(fila(`f-mismo-${u}`, "REGISTRO_DECRETOS", `c-mismo-${u}`, `mismo-${u}`));
        if (inmediato) await tx.$executeRawUnsafe("SET CONSTRAINTS ALL IMMEDIATE");
      });
    await expect(sembrar(true)).rejects.toThrow(/23514|check_violation/);
    const r = await sembrar(false).then(() => null, (e: unknown) => e);
    if (r !== null) expect(String(r)).toMatch(/23514|check_violation/);
    expect(await db.filaFuente.count({ where: { id: `f-mismo-${u}` } })).toBe(0);
    expect(await db.cargaArchivo.count({ where: { id: `c-mismo-${u}` } })).toBe(0);
  });

  it("M-1: una fila con la llave de OTRA versión que la del decreto que la usa tampoco sobrevive (no se puede bloquear una versión futura con un decreto cualquiera)", async () => {
    const u = unico();
    const instrumento = await db.instrumento.findUniqueOrThrow({ where: { nemotecnico: especie } });
    const llaveFutura = claveNaturalDecreto(instrumento.id, { tipo: "ORDINARIO", fechaAnuncio: new Date("2027-01-30T00:00:00Z"), cuota: 1 }, 2);
    const sembrar = () =>
      rol.cliente.$transaction(async (tx) => {
        await tx.$executeRawUnsafe(carga(`c-llave-${u}`, "REGISTRO_DECRETOS"));
        await tx.$executeRawUnsafe(`INSERT INTO fila_fuente (id, "tipoFuente", "claveNatural", ocurrencia, "primeraCargaId", "primeraFilaNo", crudo) VALUES ('f-llave-${u}', 'REGISTRO_DECRETOS', '${llaveFutura}', 1, 'c-llave-${u}', 2, '{}')`);
        // Un decreto cualquiera (otra clave, versión 1) que usa esa fila: su llave natural sería la de la v1, no la de la v2 futura.
        await tx.$executeRawUnsafe(
          `INSERT INTO dividendo_decretado (id, "filaFuenteId", "instrumentoId", tipo, "valorPorAccion", "fechaAnuncio", cuota, "fechaEx", "fechaPago", moneda, "referenciaOficial", nota, version, anulada, "registradoPorId") VALUES ('d-llave-${u}', 'f-llave-${u}', '${instrumento.id}', 'ORDINARIO', 1, '2027-01-30', 1, '2027-03-15', '2027-03-29', 'COP', 'sfc:ficticio-llave', NULL, 1, false, '${autorId}')`,
        );
      });
    await sembrar().catch(() => undefined);
    expect(await db.filaFuente.count({ where: { id: `f-llave-${u}` } })).toBe(0);
    expect(await db.dividendoDecretado.count({ where: { id: `d-llave-${u}` } })).toBe(0);
  });

  it("una «vista» que junta una carga o una fila de otra fuente, o una carga ya confirmada, se rechaza", async () => {
    const u = unico();
    const ajena = await db.cargaArchivo.create({ data: { tipoFuente: "TRII_ORDENES", nombreArchivo: "ajena2.ficticio.csv", sha256: "f".repeat(64), estado: "CARGADO", cargadoPorId: autorId } });
    const filaAjena = await filaDelDueno("TRII_ORDENES", ajena.id, `ajena-${u}`);
    const confirmada = await cargaConfirmada();
    const filaPropia = await filaDelDueno("REGISTRO_DECRETOS", confirmada, `propia-${u}`);
    await rechazado(vista(ajena.id, filaAjena, 2));
    await rechazado(vista(confirmada, filaAjena, 3));
    await rechazado(vista(ajena.id, filaPropia, 4));
    await rechazado(vista(confirmada, filaPropia, 5));
  });

  it("el dueño (el migrador y las cargas reales) sigue insertando cualquier fuente, estado y fila suelta", async () => {
    const u = unico();
    const c = await db.cargaArchivo.create({ data: { tipoFuente: "TRII_ORDENES", nombreArchivo: "dueno.ficticio.csv", sha256: "9".repeat(64), estado: "VALIDANDO", cargadoPorId: autorId } });
    const f = await filaDelDueno("TRII_ORDENES", c.id, `dueno-${u}`);
    await db.filaDeCarga.create({ data: { cargaId: c.id, filaNo: 2, filaFuenteId: f } });
    await db.cargaArchivo.create({ data: { tipoFuente: "REGISTRO_RENDIMIENTOS_FIC", nombreArchivo: "dueno2.ficticio.csv", sha256: "8".repeat(64), estado: "REVERTIDO", cargadoPorId: autorId } });
    await filaDelDueno("REGISTRO_DECRETOS", await cargaConfirmada(), `suelta-${u}`);
  });

  it("el flujo legítimo en una sola transacción pasa: la carga, la fila con SU llave, su vista y el decreto", async () => {
    expect(await registrarDecreto(rol.cliente, { ...pedido("60", 0), fechaAnuncio: "2027-02-10" }, { autorId, llavero: LLAVERO, ahora: AHORA })).toMatchObject({ estado: "APLICADO", conteos: { nuevos: 1 } });
    expect(await registrarDecreto(rol.cliente, { ...pedido("61", 1), fechaAnuncio: "2027-02-10" }, { autorId, llavero: LLAVERO, ahora: AHORA })).toMatchObject({ estado: "APLICADO", conteos: { versiones: 1 } });
    expect(await registrarDecreto(rol.cliente, { ...pedido("61", 2, { anulada: true, nota: "se anula" }), fechaAnuncio: "2027-02-10" }, { autorId, llavero: LLAVERO, ahora: AHORA })).toMatchObject({ estado: "APLICADO", conteos: { anulaciones: 1 } });
  });

  it("M-1b: una versión 2 en una clave SIN versiones (la cadena quedaría rota para siempre) se rechaza a inv_app, aun con carga, fila y llave en regla; al dueño no", async () => {
    const u = unico();
    const instrumento = await db.instrumento.findUniqueOrThrow({ where: { nemotecnico: especie } });
    const anuncio = new Date("2027-02-25T00:00:00Z");
    const llave = claveNaturalDecreto(instrumento.id, { tipo: "ORDINARIO", fechaAnuncio: anuncio, cuota: 3 }, 2);
    const decreto = (id: string, filaId: string, version: number) =>
      `INSERT INTO dividendo_decretado (id, "filaFuenteId", "instrumentoId", tipo, "valorPorAccion", "fechaAnuncio", cuota, "fechaEx", "fechaPago", moneda, "referenciaOficial", nota, version, anulada, "registradoPorId") VALUES ('${id}', '${filaId}', '${instrumento.id}', 'ORDINARIO', 1, '2027-02-25', 3, '2027-03-15', '2027-03-29', 'COP', 'sfc:ficticio-cadena', NULL, ${version}, false, '${autorId}')`;
    await expect(
      rol.cliente.$transaction(async (tx) => {
        await tx.$executeRawUnsafe(carga(`c-v2-${u}`, "REGISTRO_DECRETOS"));
        await tx.$executeRawUnsafe(`INSERT INTO fila_fuente (id, "tipoFuente", "claveNatural", ocurrencia, "primeraCargaId", "primeraFilaNo", crudo) VALUES ('f-v2-${u}', 'REGISTRO_DECRETOS', '${llave}', 1, 'c-v2-${u}', 2, '{}')`);
        await tx.$executeRawUnsafe(decreto(`d-v2-${u}`, `f-v2-${u}`, 2));
      }),
    ).rejects.toThrow(/23514|check_violation/);
    expect(await db.dividendoDecretado.count({ where: { id: `d-v2-${u}` } })).toBe(0);
    // El dueño queda exento: puede sembrar una v2 sin v1 (una reparación o una restauración).
    const c = await cargaConfirmada();
    const f = await filaDelDueno("REGISTRO_DECRETOS", c, `dueno-v2-${u}`);
    await db.$executeRawUnsafe(decreto(`d-v2d-${u}`, f, 2));
    expect(await db.dividendoDecretado.count({ where: { id: `d-v2d-${u}` } })).toBe(1);
  });

  it("M1: retirar una vigente sin crear su sucesora no queda (con la revisión adelantada, 23514; al cerrar, Prisma puede no propagar el error del COMMIT, pero nada se retira); retirar y crear la sucesora pasa", async () => {
    const p = { ...pedido("50", 0), fechaAnuncio: "2027-01-20" };
    expect(await registrarDecreto(rol.cliente, p, { autorId, llavero: LLAVERO, ahora: AHORA })).toMatchObject({ estado: "APLICADO" });
    const instrumento = await db.instrumento.findUniqueOrThrow({ where: { nemotecnico: especie } });
    const v1 = await db.dividendoDecretado.findFirstOrThrow({ where: { instrumentoId: instrumento.id, fechaAnuncio: new Date("2027-01-20T00:00:00Z"), version: 1 } });
    const retirar = (inmediato: boolean) =>
      rol.cliente.$transaction(async (tx) => {
        await tx.$executeRawUnsafe(`UPDATE dividendo_decretado SET "reemplazadoEn" = now() WHERE id = '${v1.id}'`);
        if (inmediato) await tx.$executeRawUnsafe("SET CONSTRAINTS ALL IMMEDIATE");
      });
    await expect(retirar(true)).rejects.toThrow(/23514|check_violation/);
    // Si Prisma propaga el error del COMMIT, es el 23514; si no, el estado final lo prueba.
    const r = await retirar(false).then(() => null, (e: unknown) => e);
    if (r !== null) expect(String(r)).toMatch(/23514|check_violation/);
    expect((await db.dividendoDecretado.findUniqueOrThrow({ where: { id: v1.id } })).reemplazadoEn).toBeNull();
    expect(await registrarDecreto(rol.cliente, { ...pedido("51", 1), fechaAnuncio: "2027-01-20" }, { autorId, llavero: LLAVERO, ahora: AHORA })).toMatchObject({ estado: "APLICADO", conteos: { versiones: 1 } });
  });
});
