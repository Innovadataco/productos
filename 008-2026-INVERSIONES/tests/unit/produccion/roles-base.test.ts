// Roles de producción contra una PostgreSQL 16 real: crear-roles-prod.sql + migraciones como inv_dueno +
// guardián del esquema + privilegios.sql, y luego inv_app intenta lo que nunca debe poder hacer. Después, inv_precios
// (servicio de precios): privilegios.sql pasa sin el rol (mientras Jelk no corra crear-roles-prod.sh), el rol se crea
// con el SQL de crear-roles-prod.sh (NOLOGIN y sin clave hasta su secreto), privilegios.sql se reaplica,
// precios:actualizar y actualizar-fondo corren con él (buscadores simulados) y lo prohibido falla. Todo en este
// archivo: los roles son globales del clúster.
//
// Corre SOLO en GitHub Actions (GITHUB_ACTIONS=true), contra la base efímera del job `app-008`
// (DATABASE_URL_TEST, superusuario, nombre terminado en _test). Nunca en el Mac: los roles son globales
// del clúster y el clúster local tiene la base de trabajo. Si los roles ya existen, se niega (no son suyos).
// Excepción: INV_ROLES_PG_REAL=1 fuera de CI, solo contra un clúster efímero que apruebe guardaPgReal
// (puerto distinto de 5438 y 5009, base *_test, sin otras bases); si la guarda falla, lanza y no crea nada.
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { writeFileSync } from "node:fs";
import path from "node:path";
import { Prisma, PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Llavero } from "@/cifrado/llavero";
import { registrarDecreto } from "@/datos-oficiales/decretos/registrar";
import { actualizarFondo } from "@/fondo/actualizar";
import type { BuscarSfc } from "@/fondo/sfc";
import { corregirDecision, registrarDecision, registrarDecisionConOrden } from "@/plan/decisiones";
import { enlazarOrden } from "@/plan/enlaces";
import { crearVersionPlan } from "@/plan/versiones";
import { actualizarPrecios } from "@/precios/actualizar";
import { guardarDividendos } from "@/dividendos/captura/guardar";
import { correrCicloIntradia } from "@/precios/intradia/ciclo";
import { depurarIntradia } from "@/precios/intradia/depurar";
import { leerCsvCierres } from "@/precios/csv-cierres";
import { guardarCierresDeEspecies } from "@/precios/guardar";
import { importarPrecios, type LecturaValida } from "@/precios/importar";
import type { Buscar, Cierre } from "@/precios/yahoo";
import { ACEPTADOS, RECHAZOS, VERIFICACION_FALSA, idsDe, insertarCierre, sembrar as sembrarIntegridad, type Ids } from "../../ayudas/integridad-precios";
import { carpetaTemporal, funcion, ruta008 } from "./falsos";
import { guardaPgReal } from "./guarda-roles-pg-real";
import { filasPermisos, PERMISOS_PRECIOS } from "./permisos-precios";
import { ultimaConciliacion } from "@/conciliacion/leer";
import { leerProximos } from "@/datos-oficiales/decretos/leer";
import { exportarHechos } from "@/ia/evaluacion/exportar/exportar";
import { sha256Hex } from "@/ia/hash";
import { construirPaquete } from "@/ia/paquete";
import { registrarResumen, ultimoPublicado, yaPublicado } from "@/ia/registro/registro";
import { leerReglas, leerVersiones, ultimosCierres } from "@/plan/lectura";
import { leerEntradas } from "@/proyecciones/leer";
import { obtenerResumen } from "@/tablero/datos";
import { obtenerEvolucion } from "@/tablero/datos-evolucion";
import { ENTRADAS_FICTICIAS } from "../ia/apoyo/hechos.ficticio";
import { filasPermisos as filasIa, PERMISOS_IA } from "../ia/registro/permisos-ia";
import { filasPermisos as filasAlertas, PERMISOS_ALERTAS } from "./permisos-alertas";
import { precondicionPublic } from "../../integracion/apoyo/precondicion-public";
import { SUENO_MS, UMBRAL_SUENO_MS } from "../../integracion/apoyo/reloj-base";

const URL_BASE = process.env.DATABASE_URL_TEST ?? "";
const EN_CI = process.env.GITHUB_ACTIONS === "true";
// Vía local: solo con INV_ROLES_PG_REAL=1, fuera de CI y detrás de guardaPgReal (clúster efímero; falla cerrado).
const PG_REAL_LOCAL = !EN_CI && process.env.INV_ROLES_PG_REAL === "1";
const BASE_PRUEBA = "inv_roles_test";
const CLAVE_DUENO = "d".repeat(48);
const CLAVE_APP = "e".repeat(48);
const CLAVE_PRECIOS = "f".repeat(48);
const CLAVE_IA = "7c".repeat(24);
const CLAVE_ALERTAS = "3b".repeat(24);
const CLAVE_RESPALDO = "9a".repeat(24);
const ROLES = "('inv_dueno','inv_app','inv_precios','inv_ia','inv_alertas','inv_lectura','inv_respaldo')";

const conBase = (usuario: string, clave: string | null, base: string) => {
  const u = new URL(URL_BASE);
  if (clave !== null) {
    u.username = usuario;
    u.password = clave;
  }
  u.pathname = `/${base}`;
  u.search = "?schema=public";
  return u.toString();
};
const superusuario = (base: string) => conBase("", null, base);

function prisma(args: string[], url: string) {
  const r = spawnSync(ruta008("node_modules/.bin/prisma"), args, { cwd: ruta008("."), env: { ...process.env, DATABASE_URL: url }, encoding: "utf8" });
  return r;
}
const ejecutarSql = (archivo: string, url: string) => prisma(["db", "execute", "--url", url, "--file", archivo], url);

describe.skipIf(!EN_CI && !PG_REAL_LOCAL)("roles de producción en PostgreSQL real (CI o INV_ROLES_PG_REAL=1)", () => {
  let admin: PrismaClient;
  /** Solo se pone después de comprobar que los roles no existían: el afterAll no borra lo que no creó esta corrida. */
  let creado = false;
  let app: PrismaClient;
  /** privilegios.sql corrido como en el despliegue de hoy: sin el rol inv_precios. */
  let privilegiosSinPrecios: ReturnType<typeof ejecutarSql> | undefined;

  beforeAll(async () => {
    if (PG_REAL_LOCAL) {
      await guardaPgReal(URL_BASE, async () => {
        const sonda = new PrismaClient({ datasources: { db: { url: URL_BASE } } });
        try {
          const filas = await sonda.$queryRawUnsafe<Array<{ datname: string }>>("SELECT datname FROM pg_database");
          return filas.map((f) => f.datname);
        } finally {
          await sonda.$disconnect();
        }
      });
    }
    const nombre = decodeURIComponent(new URL(URL_BASE).pathname.slice(1));
    if (!nombre.endsWith("_test")) throw new Error("DATABASE_URL_TEST debe apuntar a una base *_test");
    admin = new PrismaClient({ datasources: { db: { url: URL_BASE } } });
    const existentes = await admin.$queryRawUnsafe<Array<{ n: bigint }>>(`SELECT count(*) AS n FROM pg_roles WHERE rolname IN ${ROLES}`);
    if (Number(existentes[0]!.n) !== 0) throw new Error("los roles inv_dueno/inv_app/inv_precios ya existen en este clúster: no se tocan");
    creado = true;
    await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS ${BASE_PRUEBA}`);
    await admin.$executeRawUnsafe(`CREATE DATABASE ${BASE_PRUEBA}`);

    const roles = ejecutarSql(ruta008("scripts/crear-roles-prod.sql"), superusuario(BASE_PRUEBA));
    if (roles.status !== 0) throw new Error(`crear-roles-prod.sql: ${roles.stderr}`);
    const enPrueba = new PrismaClient({ datasources: { db: { url: superusuario(BASE_PRUEBA) } } });
    await enPrueba.$executeRawUnsafe(`ALTER ROLE inv_dueno PASSWORD '${CLAVE_DUENO}'`);
    await enPrueba.$executeRawUnsafe(`ALTER ROLE inv_app PASSWORD '${CLAVE_APP}'`);
    await enPrueba.$disconnect();

    const dueno = conBase("inv_dueno", CLAVE_DUENO, BASE_PRUEBA);
    for (const [nombrePaso, r] of [
      ["migrate deploy", prisma(["migrate", "deploy"], dueno)],
      ["verificar-esquema.sql", ejecutarSql(ruta008("scripts/verificar-esquema.sql"), dueno)],
    ] as const) {
      if (r.status !== 0) throw new Error(`${nombrePaso}: ${r.stderr}`);
    }
    privilegiosSinPrecios = ejecutarSql(ruta008("docker/migrador/privilegios.sql"), dueno);
    if (privilegiosSinPrecios.status !== 0) throw new Error(`privilegios.sql sin inv_precios: ${privilegiosSinPrecios.stderr}`);
    app = new PrismaClient({ datasources: { db: { url: conBase("inv_app", CLAVE_APP, BASE_PRUEBA) } } });
  }, 120_000);

  afterAll(async () => {
    await app?.$disconnect();
    if (creado) {
      await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS ${BASE_PRUEBA} WITH (FORCE)`);
      await admin.$executeRawUnsafe("DROP ROLE IF EXISTS inv_respaldo");
      await admin.$executeRawUnsafe("DROP ROLE IF EXISTS inv_lectura");
      await admin.$executeRawUnsafe("DROP ROLE IF EXISTS inv_alertas");
      await admin.$executeRawUnsafe("DROP ROLE IF EXISTS inv_ia");
      await admin.$executeRawUnsafe("DROP ROLE IF EXISTS inv_precios");
      await admin.$executeRawUnsafe("DROP ROLE IF EXISTS inv_app");
      await admin.$executeRawUnsafe("DROP ROLE IF EXISTS inv_dueno");
      await admin.$disconnect();
    } else {
      await admin?.$disconnect();
    }
  }, 60_000);

  const negado = async (sql: string) => {
    await expect(app.$executeRawUnsafe(sql)).rejects.toThrow(/42501|permission denied|must be owner/);
  };

  it("inv_app lee las tablas y compara citext (email) aunque PUBLIC no ejecute las funciones de inv_dueno", async () => {
    await expect(app.$queryRawUnsafe("SELECT count(*) FROM orden")).resolves.toBeDefined();
    await expect(app.$queryRawUnsafe("SELECT count(*) FROM usuario WHERE email = 'ficticio@ejemplo.invalid'")).resolves.toBeDefined();
  });

  it("inv_app hace exactamente las escrituras del login (y los disparadores corren con sus funciones)", async () => {
    const dueno = new PrismaClient({ datasources: { db: { url: conBase("inv_dueno", CLAVE_DUENO, BASE_PRUEBA) } } });
    await dueno.$executeRawUnsafe(`INSERT INTO usuario (id, email, rol) VALUES ('u-roles', 'roles@ejemplo.invalid', 'DUENO')`);
    await dueno.$executeRawUnsafe(
      `INSERT INTO token_acceso (id, "usuarioId", "tokenHash", proposito, "venceEn") VALUES ('t-roles', 'u-roles', '${"a".repeat(64)}', 'INICIAL', now() + interval '10 minutes')`,
    );
    await dueno.$disconnect();
    await expect(app.$executeRawUnsafe(`UPDATE usuario SET "sesionVersion" = "sesionVersion" + 1, "bloqueadoHasta" = NULL WHERE id = 'u-roles'`)).resolves.toBe(1);
    await expect(app.$executeRawUnsafe(`INSERT INTO intento_ingreso (id, "usuarioId", resultado) VALUES ('i-roles', 'u-roles', 'EXITO')`)).resolves.toBe(1);
    await expect(app.$queryRawUnsafe(`SELECT id FROM token_acceso WHERE id = 't-roles' FOR UPDATE`)).resolves.toBeDefined();
    await expect(app.$executeRawUnsafe(`UPDATE token_acceso SET "usadoEn" = now() WHERE id = 't-roles'`)).resolves.toBe(1);
    // Segundo uso: lo frena el disparador (no un permiso).
    await expect(app.$executeRawUnsafe(`UPDATE token_acceso SET "usadoEn" = now() WHERE id = 't-roles'`)).rejects.toThrow(/un solo uso/);
  });

  it("inv_app tiene UPDATE de sesionVersion pero no la puede bajar: no revive JWT revocados (D2, disparador)", async () => {
    // Usuario propio (no depende del caso anterior), con la versión ya subida una vez.
    const dueno = new PrismaClient({ datasources: { db: { url: conBase("inv_dueno", CLAVE_DUENO, BASE_PRUEBA) } } });
    await dueno.$executeRawUnsafe(`INSERT INTO usuario (id, email, rol, "sesionVersion") VALUES ('u-roles-d2', 'roles-d2@ejemplo.invalid', 'DUENO', 2)`);
    await dueno.$disconnect();
    await expect(app.$executeRawUnsafe(`UPDATE usuario SET "sesionVersion" = "sesionVersion" - 1 WHERE id = 'u-roles-d2'`)).rejects.toThrow(/la versión de sesión no baja/);
    await expect(app.$executeRawUnsafe(`UPDATE usuario SET "sesionVersion" = 2147483647 WHERE id = 'u-roles-d2'`)).rejects.toThrow(/sube de a uno/);
    await expect(app.$executeRawUnsafe(`UPDATE usuario SET "claveHash" = '$2b$12$${"c".repeat(53)}' WHERE id = 'u-roles-d2'`)).resolves.toBe(1);
    await expect(app.$executeRawUnsafe(`UPDATE usuario SET "claveHash" = NULL WHERE id = 'u-roles-d2'`)).rejects.toThrow(/cambiar o quitar la clave/);
  });

  for (const sql of [
    'INSERT INTO orden ("id") VALUES (\'x\')',
    "DELETE FROM usuario WHERE false",
    "TRUNCATE orden",
    "ALTER TABLE orden DISABLE TRIGGER orden_solo_insercion",
    "ALTER TABLE orden ADD COLUMN x int",
    "DROP TABLE orden",
    "CREATE TABLE intruso (id int)",
    "SELECT * FROM _prisma_migrations",
    "UPDATE precio_cierre SET precio = precio WHERE false",
    "UPDATE usuario SET activo = activo WHERE false",
    "UPDATE usuario SET rol = rol WHERE false",
    "UPDATE usuario SET email = email WHERE false",
    "UPDATE token_acceso SET \"venceEn\" = \"venceEn\" WHERE false",
    "UPDATE intento_ingreso SET resultado = resultado WHERE false",
    "DELETE FROM token_acceso WHERE false",
    // El plan y el diario (área de edición): solo INSERT; nada se edita ni se borra, ni se bloquea con FOR UPDATE.
    "UPDATE plan_version SET motivo = motivo WHERE false",
    "UPDATE regla_plan SET detalle = detalle WHERE false",
    "UPDATE decision SET motivo = motivo WHERE false",
    "UPDATE enlace_decision_orden SET motivo = motivo WHERE false",
    "DELETE FROM plan_version WHERE false",
    "DELETE FROM decision WHERE false",
    "DELETE FROM enlace_decision_orden WHERE false",
    "TRUNCATE decision",
    "SELECT id FROM decision WHERE false FOR UPDATE",
    // Los instantes los pone la base (migración *_instantes_base): inv_app no los puede nombrar, ni sin filas (el
    // permiso de columna se revisa al empezar).
    `INSERT INTO plan_version (id, "creadaEn") SELECT 'x', TIMESTAMPTZ '2019-02-11 10:37:00+00' WHERE false`,
    `INSERT INTO decision (id, "registradaEn") SELECT 'x', TIMESTAMPTZ '2019-02-11 10:37:00+00' WHERE false`,
    `INSERT INTO enlace_decision_orden (id, "creadoEn") SELECT 'x', TIMESTAMPTZ '2019-02-11 10:37:00+00' WHERE false`,
    // E8: la configuración de la IA, solo INSERT y sin su instante.
    "UPDATE config_ia SET motivo = motivo WHERE false",
    "DELETE FROM config_ia WHERE false",
    "TRUNCATE config_ia",
    `INSERT INTO config_ia (id, "creadaEn") SELECT 'x', TIMESTAMPTZ '2019-02-11 10:37:00+00' WHERE false`,
    // O5: la tarifa de comisión, solo INSERT y sin su instante.
    "UPDATE tarifa_comision SET motivo = motivo WHERE false",
    "DELETE FROM tarifa_comision WHERE false",
    "TRUNCATE tarifa_comision",
    `INSERT INTO tarifa_comision (id, "creadaEn") SELECT 'x', TIMESTAMPTZ '2019-02-11 10:37:00+00' WHERE false`,
    // Precios cada minuto: inv_app solo lee precio_intradia (nada de INSERT, UPDATE ni DELETE).
    `INSERT INTO precio_intradia (id) SELECT 'x' WHERE false`,
    "UPDATE precio_intradia SET precio = precio WHERE false",
    "DELETE FROM precio_intradia WHERE false",
    "TRUNCATE precio_intradia",
    // El último negocio de la meta de Yahoo: inv_app solo lo lee.
    `INSERT INTO precio_negocio (id) SELECT 'x' WHERE false`,
    "UPDATE precio_negocio SET precio = precio WHERE false",
    "DELETE FROM precio_negocio WHERE false",
    "TRUNCATE precio_negocio",
    // El historial de dividendos de Yahoo: inv_app solo lo lee.
    `INSERT INTO dividendo_yahoo (id) SELECT 'x' WHERE false`,
    "UPDATE dividendo_yahoo SET valor = valor WHERE false",
    "DELETE FROM dividendo_yahoo WHERE false",
    "TRUNCATE dividendo_yahoo",
    // Las correcciones registradas del pedido final: inv_app solo las lee.
    `INSERT INTO correccion_precio_intradia (id) SELECT 'x' WHERE false`,
    "UPDATE correccion_precio_intradia SET precio = precio WHERE false",
    "DELETE FROM correccion_precio_intradia WHERE false",
    "TRUNCATE correccion_precio_intradia",
    // Sin objetos temporales: las funciones de los instantes no fijan search_path (todo va calificado con pg_catalog).
    "CREATE TEMP TABLE intruso (id int)",
  ]) {
    it(`inv_app NO puede: ${sql}`, async () => {
      await negado(sql);
    });
  }

  it("inv_app NO puede saltarse la solo inserción con SET LOCAL inv.reversion", async () => {
    await expect(
      app.$transaction([app.$executeRawUnsafe("SET LOCAL inv.reversion = 'on'"), app.$executeRawUnsafe("DELETE FROM orden WHERE false")]),
    ).rejects.toThrow(/42501|permission denied/);
  });

  // Área de edición del plan (fase B, PR-B): la web corre como inv_app y escribe el plan y el diario con las funciones
  // REALES del dominio, que solo necesitan INSERT (el candado de la decisión es consultivo, no FOR UPDATE).
  it("inv_app crea versiones, registra, enlaza y corrige decisiones con el dominio real (solo INSERT)", async () => {
    const dueno = new PrismaClient({ datasources: { db: { url: conBase("inv_dueno", CLAVE_DUENO, BASE_PRUEBA) } } });
    const hoy = new Date("2026-06-30T00:00:00.000Z");
    const dia = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
    try {
      const u = await dueno.usuario.create({ data: { email: "roles-plan@ejemplo.invalid", rol: "DUENO" } });
      const inst = await dueno.instrumento.create({ data: { tipo: "ACCION", nemotecnico: "FICTROL", nombre: "Acción ficticia de roles" } });
      const carga = await dueno.cargaArchivo.create({ data: { tipoFuente: "TRII_ORDENES", nombreArchivo: "ordenes-roles.ficticio.csv", sha256: "7".repeat(64), estado: "CARGADO", cargadoPorId: u.id } });
      const venta = async (k: number) => {
        const fila = await dueno.filaFuente.create({ data: { tipoFuente: "TRII_ORDENES", claveNatural: `roles-plan-${k}`.padStart(64, "0"), ocurrencia: 1, primeraCargaId: carga.id, primeraFilaNo: k, crudo: { ficticio: true } } });
        return dueno.orden.create({
          data: {
            filaFuenteId: fila.id, puestaEn: new Date("2025-03-05T20:00:00.000Z"), fechaOperacion: dia("2025-03-05"), fechaLiquidacion: dia("2025-03-07"), instrumentoId: inst.id,
            lado: "VENTA", estado: "APROBADO", cantidadCompletada: 37n, precioUnitario: new Prisma.Decimal("12.37"), totalInvertido: new Prisma.Decimal("457.69"),
            comision: new Prisma.Decimal("4.61"), totalEstimado: new Prisma.Decimal("453.08"),
          },
        });
      };
      const [o1, o2] = [await venta(1), await venta(2)];
      const v = await crearVersionPlan(app, { vigenteDesde: dia("2025-03-03"), motivo: "Plan ficticio de roles", autorId: u.id, reglas: [{ instrumentoId: inst.id, condicion: "NINGUNA", nivel: null, accion: "VENDER", cantidad: null, plazoHasta: null, detalle: "Vender (ficticia)" }] }, { hoy, ultimaEsperada: 0 });
      const datos = { fechaDecision: dia("2025-03-04"), instrumentoId: inst.id, accion: "VENDER" as const, reglaId: v.reglaIds[0]!, motivo: "Vender (ficticio)", autorId: u.id };
      const d = await registrarDecision(app, datos, { hoy });
      await enlazarOrden(app, { ordenId: o1.id, decisionId: d.id, autorId: u.id });
      const c = await corregirDecision(app, d.id, { ...datos, motivo: "Vender (ficticio, corregida)" }, { hoy });
      expect(c.enlacesMovidos).toBe(1);
      const conOrden = await registrarDecisionConOrden(app, { ...datos, motivo: "Con su orden (ficticio)" }, o2.id, { hoy });
      expect(await dueno.enlaceDecisionOrden.count({ where: { decisionId: { in: [c.id, conOrden.id] }, reemplazadoPor: { is: null } } })).toBe(2);
    } finally {
      await dueno.$disconnect();
    }
  });

  // Decretos del formulario (D1, /edicion/decretos): la web escribe con el camino único real (guardar.ts), que solo necesita
  // INSERT por columna en cuatro tablas y UPDATE de "reemplazadoEn"; los instantes los pone la base.
  it("inv_app registra y corrige un decreto con el dominio real (INSERT por columna, retiro con UPDATE de reemplazadoEn) y no puede fechar, editar ni borrar", async () => {
    const dueno = new PrismaClient({ datasources: { db: { url: conBase("inv_dueno", CLAVE_DUENO, BASE_PRUEBA) } } });
    const llavero: Llavero = { activa: "v1", claves: new Map([["v1", randomBytes(32)]]) };
    const ahora = new Date("2027-06-01T12:00:00.000Z");
    try {
      const u = await dueno.usuario.create({ data: { email: "roles-decretos@ejemplo.invalid", rol: "DUENO" } });
      const inst = await dueno.instrumento.create({ data: { tipo: "ACCION", nemotecnico: "FICTDEC", nombre: "Acción ficticia de decretos" } });
      const cuota = (valorPorAccion: string, versionBase: number) => ({ cuota: 1, valorPorAccion, fechaEx: "2027-03-15", fechaPago: "2027-03-29", versionBase, anulada: false, nota: null });
      const pedido = (valorPorAccion: string, versionBase: number) => ({
        especie: "FICTDEC", tipo: "ORDINARIO" as const, fechaAnuncio: "2027-01-12", moneda: "COP", referencia: "sfc:ficticio-roles", nota: null, cuotas: [cuota(valorPorAccion, versionBase)],
      });
      expect(await registrarDecreto(app, pedido("44", 0), { autorId: u.id, llavero, ahora })).toMatchObject({ estado: "APLICADO", conteos: { nuevos: 1 } });
      expect(await registrarDecreto(app, pedido("45", 1), { autorId: u.id, llavero, ahora })).toMatchObject({ estado: "APLICADO", conteos: { versiones: 1 } });
      const filas = await dueno.dividendoDecretado.findMany({ where: { instrumentoId: inst.id }, orderBy: { version: "asc" } });
      expect(filas.map((f) => [f.version, f.reemplazadoEn === null, f.registradoPorId])).toEqual([[1, false, u.id], [2, true, u.id]]);
      // Los instantes los puso la base (la hora del servidor), no el cliente.
      for (const f of filas) expect(Math.abs(Date.now() - f.registradoEn.getTime())).toBeLessThan(300_000);
      const carga = await dueno.cargaArchivo.findFirstOrThrow({ where: { cargadoPorId: u.id, nombreArchivo: "formulario-decretos" } });
      expect(Math.abs(Date.now() - carga.cargadoEn.getTime())).toBeLessThan(300_000);
      await negado(`INSERT INTO dividendo_decretado (id, "registradoEn") VALUES ('x-roles', TIMESTAMPTZ '2019-02-11 10:37:00+00')`);
      await negado(`INSERT INTO carga_archivo (id, "cargadoEn") VALUES ('x-roles', TIMESTAMPTZ '2019-02-11 10:37:00+00')`);
      await negado(`UPDATE dividendo_decretado SET "valorPorAccion" = 1`);
      await negado(`UPDATE dividendo_decretado SET nota = 'x'`);
      await negado(`UPDATE carga_archivo SET estado = 'REVERTIDO'`);
      await negado(`UPDATE fila_fuente SET "primeraFilaNo" = 9`);
      await negado("DELETE FROM dividendo_decretado");
      await negado("DELETE FROM fila_fuente");
    } finally {
      await dueno.$disconnect();
    }
  });

  // Los instantes del plan y del diario los pone la base (migración *_instantes_base), con inv_app real.
  describe("inv_app no fija los instantes del plan ni del diario", () => {
    const ANTEDATADO = "TIMESTAMPTZ '2019-02-11 10:37:00+00'";
    let dueno: PrismaClient;
    let usuario = "";
    let instrumento = "";
    /** Una orden de venta por caso (una sola raíz por orden). */
    let ordenes: string[] = [];
    const reaplicarPrivilegios = () => {
      const r = ejecutarSql(ruta008("docker/migrador/privilegios.sql"), conBase("inv_dueno", CLAVE_DUENO, BASE_PRUEBA));
      expect(r.status, r.stderr).toBe(0);
    };
    const reloj = async (db: PrismaClient) => (await db.$queryRaw<{ t: Date }[]>`SELECT clock_timestamp() AS t`)[0]!.t;
    /** Los INSERT de las tres tablas con un instante (`k` distingue las filas de cada caso). */
    const inserts = (k: string, version: number, orden: string, instante: string | null): string[] => {
      const col = (c: string) => (instante === null ? "" : `, "${c}"`);
      const val = instante === null ? "" : `, ${instante}`;
      return [
        `INSERT INTO plan_version (id, version, "vigenteDesde", motivo, "aprobadaPorId"${col("creadaEn")}) VALUES ('rb-v-${k}', ${version}, DATE '2019-02-04', 'Versión ficticia', '${usuario}'${val})`,
        `INSERT INTO decision (id, "planVersionId", "instrumentoId", accion, motivo, "decididaPorId", "fechaDecision"${col("registradaEn")}) VALUES ('rb-d-${k}', 'rb-v-${k}', '${instrumento}', 'VENDER', 'Decisión ficticia', '${usuario}', DATE '2019-02-12'${val})`,
        `INSERT INTO enlace_decision_orden (id, "ordenId", "decisionId", "creadoPorId"${col("creadoEn")}) VALUES ('rb-e-${k}', '${orden}', 'rb-d-${k}', '${usuario}'${val})`,
      ];
    };
    const instantes = async (k: string): Promise<Date[]> => {
      const f = await dueno.$queryRawUnsafe<Array<{ v: Date; d: Date; e: Date }>>(
        `SELECT v."creadaEn" AS v, d."registradaEn" AS d, e."creadoEn" AS e FROM plan_version v, decision d, enlace_decision_orden e
          WHERE v.id = 'rb-v-${k}' AND d.id = 'rb-d-${k}' AND e.id = 'rb-e-${k}'`,
      );
      expect(f).toHaveLength(1);
      return [f[0]!.v, f[0]!.d, f[0]!.e];
    };

    beforeAll(async () => {
      dueno = new PrismaClient({ datasources: { db: { url: conBase("inv_dueno", CLAVE_DUENO, BASE_PRUEBA) } } });
      usuario = (await dueno.usuario.create({ data: { email: "roles-instantes@ejemplo.invalid", rol: "DUENO" } })).id;
      instrumento = (await dueno.instrumento.create({ data: { tipo: "ACCION", nemotecnico: "FICTINS", nombre: "Acción ficticia de los instantes" } })).id;
      const carga = await dueno.cargaArchivo.create({ data: { tipoFuente: "TRII_ORDENES", nombreArchivo: "ordenes-instantes.ficticio.csv", sha256: "3".repeat(64), estado: "CARGADO", cargadoPorId: usuario } });
      const ventas: string[] = [];
      for (const k of [1, 2, 3]) {
        const fila = await dueno.filaFuente.create({ data: { tipoFuente: "TRII_ORDENES", claveNatural: `roles-instantes-${k}`.padStart(64, "0"), ocurrencia: 1, primeraCargaId: carga.id, primeraFilaNo: k, crudo: { ficticio: true } } });
        const o = await dueno.orden.create({
          data: {
            filaFuenteId: fila.id, puestaEn: new Date("2019-02-13T19:41:00.000Z"), fechaOperacion: new Date("2019-02-13T00:00:00.000Z"), fechaLiquidacion: new Date("2019-02-15T00:00:00.000Z"),
            instrumentoId: instrumento, lado: "VENTA", estado: "APROBADO", cantidadCompletada: 37n, precioUnitario: new Prisma.Decimal("12.37"), totalInvertido: new Prisma.Decimal("457.69"),
            comision: new Prisma.Decimal("4.61"), totalEstimado: new Prisma.Decimal("453.08"),
          },
        });
        ventas.push(o.id);
      }
      ordenes = ventas;
    });

    afterAll(async () => {
      await dueno?.$disconnect();
    });

    it("en una transacción sostenida, la web (Prisma, sin el instante) recibe la hora de la fila, no la del inicio", async () => {
      const r = await app.$transaction(async (tx) => {
        const inicio = (await tx.$queryRaw<{ t: Date }[]>`SELECT now() AS t`)[0]!.t;
        await tx.$executeRawUnsafe(`SELECT pg_sleep(${SUENO_MS / 1000})`);
        const v = await tx.planVersion.create({ data: { version: 4613, vigenteDesde: new Date("2019-02-04T00:00:00.000Z"), motivo: "Versión ficticia sostenida", aprobadaPorId: usuario } });
        return { inicio, creadaEn: v.creadaEn };
      });
      expect(r.creadaEn.getTime() - r.inicio.getTime()).toBeGreaterThanOrEqual(UMBRAL_SUENO_MS);
    });

    it("con el permiso de columna dado por error, el disparador ignora el instante antedatado; privilegios.sql lo quita", async () => {
      await dueno.$executeRawUnsafe('GRANT INSERT ("creadaEn") ON TABLE plan_version TO inv_app');
      await dueno.$executeRawUnsafe('GRANT INSERT ("registradaEn") ON TABLE decision TO inv_app');
      await dueno.$executeRawUnsafe('GRANT INSERT ("creadoEn") ON TABLE enlace_decision_orden TO inv_app');
      const antes = await reloj(dueno);
      try {
        for (const s of inserts("error", 4617, ordenes[1]!, ANTEDATADO)) await expect(app.$executeRawUnsafe(s), s).resolves.toBe(1);
      } finally {
        reaplicarPrivilegios();
      }
      const despues = await reloj(dueno);
      for (const t of await instantes("error")) {
        expect(t.getTime()).toBeGreaterThanOrEqual(antes.getTime());
        expect(t.getTime()).toBeLessThanOrEqual(despues.getTime());
      }
      await negado(`INSERT INTO plan_version (id, "creadaEn") SELECT 'x', ${ANTEDATADO} WHERE false`);
    });

    it("el dueño conserva el instante que manda (restauración de solo datos): la exención es solo suya", async () => {
      for (const s of inserts("dueno", 4619, ordenes[2]!, ANTEDATADO)) await expect(dueno.$executeRawUnsafe(s), s).resolves.toBe(1);
      for (const t of await instantes("dueno")) expect(t.toISOString()).toBe("2019-02-11T10:37:00.000Z");
    });
  });

  describe("inv_precios: el rol del servicio de precios", () => {
    const utc = (iso: string) => new Date(`${iso}T00:00:00Z`);
    /** Barra de Yahoo a las 09:30 de Colombia del día dado. */
    const ts = (iso: string) => Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10)), 14, 30) / 1000;
    // Lunes 17, martes 18 y miércoles 19 de junio de 2024 (calendario sembrado por las migraciones). Todo inventado.
    const DIAS = ["2024-06-17", "2024-06-18", "2024-06-19"] as const;
    const desde = utc(DIAS[0]);
    const hasta = utc(DIAS[2]);
    const ahora = new Date("2024-06-20T23:00:00Z");
    const SIMBOLO = "FICTPRA.CL";
    const CODIGO_FIC = "9000001";
    const urlsYahoo: string[] = [];
    const yahoo = (closes: readonly number[], volumenes: readonly number[]): Buscar => async (url) => {
      urlsYahoo.push(url);
      return new Response(JSON.stringify({ chart: { result: [{ meta: { currency: "COP" }, timestamp: DIAS.map(ts), indicators: { quote: [{ close: closes, volume: volumenes }] } }] } }));
    };
    const sfc = (valores: readonly string[]): BuscarSfc => async () =>
      new Response(JSON.stringify(DIAS.map((d, i) => ({
        fecha_corte: `${d}T00:00:00.000`, codigo_negocio: CODIGO_FIC, tipo_participacion: "901", valor_unidad_operaciones: valores[i], valor_fondo_cierre_dia_t: "500000000",
      }))));

    let precios: PrismaClient;
    let dueno: PrismaClient;
    let conLote = "";
    let sinLote = "";
    let fondo = "";
    const creaciones: Array<ReturnType<typeof ejecutarSql>> = [];
    let antesDelMigrador: unknown = null;
    let sinSecreto: Array<Record<string, unknown>> = [];
    let entrarSinSecreto = "";
    const urlPrecios = () => `${conBase("inv_precios", CLAVE_PRECIOS, BASE_PRUEBA)}&connection_limit=2`;
    /** Abre una conexión nueva como inv_precios: «entró» o el error (sin la clave). */
    const entrarComoPrecios = async (): Promise<string> => {
      const intento = new PrismaClient({ datasources: { db: { url: urlPrecios() } } });
      try {
        await intento.$queryRawUnsafe("SELECT 1");
        return "entró";
      } catch (e) {
        return String(e).replaceAll(CLAVE_PRECIOS, "<clave>");
      } finally {
        await intento.$disconnect();
      }
    };
    const negado = async (sql: string) => {
      await expect(precios.$executeRawUnsafe(sql)).rejects.toThrow(/42501|permission denied|must be owner/);
    };

    /** Lo que siembra el dueño (como en producción): una acción con lote, certificación y símbolo; otra sin lote; un FIC. */
    async function sembrar(): Promise<void> {
      const cero = new Prisma.Decimal(0);
      const usuario = await dueno.usuario.create({ data: { email: "precios-roles@ejemplo.invalid", rol: "DUENO" } });
      const carga = await dueno.cargaArchivo.create({ data: { tipoFuente: "TRII_ORDENES", nombreArchivo: "ordenes.ficticio.csv", sha256: randomBytes(32).toString("hex"), estado: "CARGADO", cargadoPorId: usuario.id } });
      conLote = (await dueno.instrumento.create({ data: { tipo: "ACCION", nemotecnico: "FICTPRA", nombre: "Ficticia A" } })).id;
      sinLote = (await dueno.instrumento.create({ data: { tipo: "ACCION", nemotecnico: "FICTPRB", nombre: "Ficticia B" } })).id;
      const fila = await dueno.filaFuente.create({ data: { tipoFuente: "TRII_ORDENES", claveNatural: "roles-precios-1", ocurrencia: 1, primeraCargaId: carga.id, primeraFilaNo: 1, crudo: { ficticio: true } } });
      const orden = await dueno.orden.create({
        data: {
          filaFuenteId: fila.id, puestaEn: utc("2024-01-15"), fechaOperacion: utc("2024-01-15"), fechaLiquidacion: utc("2024-01-17"), instrumentoId: conLote, lado: "COMPRA", estado: "APROBADO",
          cantidadCompletada: 10n, precioUnitario: new Prisma.Decimal(100), totalInvertido: new Prisma.Decimal(1000), comision: cero, totalEstimado: new Prisma.Decimal(1000),
        },
      });
      await dueno.lote.create({
        data: { instrumentoId: conLote, origen: "COMPRA", ordenId: orden.id, fuenteCosto: "TRII_ORDEN", fechaCompra: utc("2024-01-15"), fechaLiquidacion: utc("2024-01-17"), cantidad: 10n, costoUnitario: new Prisma.Decimal(100), costoTotal: new Prisma.Decimal(1000) },
      });
      await dueno.simboloPrecio.create({ data: { instrumentoId: conLote, proveedor: "yahoo", simbolo: SIMBOLO, vigenteDesde: utc("2020-01-01") } });
      const cargaCert = await dueno.cargaArchivo.create({ data: { tipoFuente: "AV_CERTIFICACION", nombreArchivo: "cert.ficticio.pdf", sha256: randomBytes(32).toString("hex"), estado: "CARGADO", cargadoPorId: usuario.id } });
      const cert = await dueno.certificacion.create({ data: { cargaId: cargaCert.id, fechaCorte: utc(DIAS[1]), saldoEfectivo: cero } });
      await dueno.certificacionPosicion.create({ data: { certificacionId: cert.id, instrumentoId: conLote, cantidad: 10n, precioValoracion: new Prisma.Decimal(2010), valorMercado: new Prisma.Decimal(20100) } });
      fondo = (await dueno.instrumento.create({ data: { tipo: "FIC", codigoFic: CODIGO_FIC, nombre: "Fondo ficticio" } })).id;
      await dueno.simboloPrecio.create({ data: { instrumentoId: fondo, proveedor: "sfc:qhpu-8ixx", simbolo: "901", vigenteDesde: utc("2016-01-01") } });
    }

    beforeAll(async () => {
      // El rol, con el SQL exacto que le pasa crear-roles-prod.sh a psql (sin clave); dos veces: es idempotente.
      const sqlRol = funcion(ruta008("scripts/crear-roles-prod.sh"), "sql_rol_precios", { PATH: process.env.PATH });
      if (sqlRol.status !== 0) throw new Error(`sql_rol_precios: ${sqlRol.stderr}`);
      const archivo = path.join(carpetaTemporal("rol-precios"), "rol-precios.sql");
      writeFileSync(archivo, sqlRol.stdout);
      for (let i = 0; i < 2; i += 1) creaciones.push(ejecutarSql(archivo, superusuario(BASE_PRUEBA)));
      // Sin su secreto (como lo deja el script cuando el archivo no trae la línea): NOLOGIN y sin clave, no entra.
      sinSecreto = await admin.$queryRawUnsafe<Array<Record<string, unknown>>>(
        "SELECT rolcanlogin, rolpassword IS NULL AS sin_clave FROM pg_authid WHERE rolname = 'inv_precios'",
      );
      entrarSinSecreto = await entrarComoPrecios();
      // Con su secreto: la sentencia que emite el script (LOGIN y clave juntos), con la clave inventada en el texto.
      const enPrueba = new PrismaClient({ datasources: { db: { url: superusuario(BASE_PRUEBA) } } });
      await enPrueba.$executeRawUnsafe(`ALTER ROLE inv_precios WITH LOGIN PASSWORD '${CLAVE_PRECIOS}'`);
      await enPrueba.$disconnect();
      precios = new PrismaClient({ datasources: { db: { url: urlPrecios() } } });
      // Recién creado, antes del migrador: se conecta pero no lee nada (falla cerrada).
      antesDelMigrador = await precios.$queryRawUnsafe("SELECT id FROM instrumento LIMIT 1").then(() => "leyó", (e: unknown) => String(e));
      dueno = new PrismaClient({ datasources: { db: { url: conBase("inv_dueno", CLAVE_DUENO, BASE_PRUEBA) } } });
      const r = ejecutarSql(ruta008("docker/migrador/privilegios.sql"), conBase("inv_dueno", CLAVE_DUENO, BASE_PRUEBA));
      if (r.status !== 0) throw new Error(`privilegios.sql con inv_precios: ${r.stderr}`);
      await sembrar();
    }, 120_000);

    afterAll(async () => {
      await precios?.$disconnect();
      await dueno?.$disconnect();
    });

    it("privilegios.sql pasa sin el rol (el despliegue de hoy no depende de inv_precios)", () => {
      expect(privilegiosSinPrecios?.status, privilegiosSinPrecios?.stderr).toBe(0);
    });

    it("el SQL de crear-roles-prod.sh crea el rol y es idempotente; recién creado no lee nada hasta el migrador", () => {
      expect(creaciones.map((c) => c.status), creaciones.map((c) => c.stderr).join("\n")).toEqual([0, 0]);
      expect(String(antesDelMigrador)).toMatch(/42501|permission denied/);
    });

    it("sin su secreto el rol existe NOLOGIN y sin clave, y no entra (así los GRANT de un respaldo siempre lo encuentran)", () => {
      expect(sinSecreto).toEqual([{ rolcanlogin: false, sin_clave: true }]);
      expect(entrarSinSecreto).not.toBe("entró");
      expect(entrarSinSecreto).toMatch(/Authentication failed|not permitted to log in|credentials for `inv_precios` are not valid/i);
    });

    it("atributos del rol: LOGIN, NOINHERIT, sin superusuario, sin crear bases ni roles, sin replicación ni BYPASSRLS, 4 conexiones", async () => {
      const filas = await admin.$queryRawUnsafe<Array<Record<string, unknown>>>(
        "SELECT rolcanlogin, rolinherit, rolsuper, rolcreatedb, rolcreaterole, rolreplication, rolbypassrls, rolconnlimit FROM pg_roles WHERE rolname = 'inv_precios'",
      );
      expect(filas).toEqual([{ rolcanlogin: true, rolinherit: false, rolsuper: false, rolcreatedb: false, rolcreaterole: false, rolreplication: false, rolbypassrls: false, rolconnlimit: 4 }]);
    });

    it("topes por sesión del rol (revisión de base M3): statement_timeout 60s e idle_in_transaction_session_timeout 30s", async () => {
      const filas = await admin.$queryRawUnsafe<Array<{ ajuste: string }>>(
        "SELECT unnest(rolconfig) AS ajuste FROM pg_roles WHERE rolname = 'inv_precios' ORDER BY 1",
      );
      expect(filas.map((f) => f.ajuste)).toEqual(["idle_in_transaction_session_timeout=30s", "statement_timeout=60s"]);
    });

    it("el catálogo tiene exactamente los permisos de la lista, por columna; nada de tabla, secuencia ni por defecto", async () => {
      const columnas = await dueno.$queryRawUnsafe<Array<{ fila: string }>>(
        `SELECT c.relname || '.' || a.attname || ' ' || x.privilege_type AS fila
           FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid JOIN pg_namespace n ON n.oid = c.relnamespace,
                aclexplode(a.attacl) x
          WHERE n.nspname = 'public' AND x.grantee = 'inv_precios'::regrole ORDER BY 1`,
      );
      // DELETE no existe por columna: va aparte, como el único privilegio de tabla (precio_intradia, la retención).
      expect(columnas.map((f) => f.fila).sort()).toEqual(filasPermisos(PERMISOS_PRECIOS.filter((p) => p.privilegio !== "DELETE")));
      const deTabla = await dueno.$queryRawUnsafe<Array<{ fila: string }>>(
        "SELECT c.relname || '.* ' || x.privilege_type AS fila FROM pg_class c, aclexplode(c.relacl) x WHERE x.grantee = 'inv_precios'::regrole ORDER BY 1",
      );
      expect(deTabla.map((f) => f.fila)).toEqual(filasPermisos(PERMISOS_PRECIOS.filter((p) => p.privilegio === "DELETE")));
      const porDefecto = await dueno.$queryRawUnsafe<Array<{ n: bigint }>>(
        "SELECT count(*) AS n FROM pg_default_acl d, aclexplode(d.defaclacl) x WHERE x.grantee = 'inv_precios'::regrole",
      );
      expect(Number(porDefecto[0]!.n)).toBe(0);
      const base = await dueno.$queryRawUnsafe<Array<Record<string, boolean>>>(
        `SELECT has_database_privilege('inv_precios', current_database(), 'CONNECT') AS conecta,
                has_database_privilege('inv_precios', current_database(), 'CREATE') AS crea,
                has_database_privilege('inv_precios', current_database(), 'TEMP') AS temporal,
                has_schema_privilege('inv_precios', 'public', 'USAGE') AS usa,
                has_schema_privilege('inv_precios', 'public', 'CREATE') AS crea_en_esquema`,
      );
      expect(base).toEqual([{ conecta: true, crea: false, temporal: false, usa: true, crea_en_esquema: false }]);
    });

    it("precios:actualizar con inv_precios: las especies con lote, cierres nuevos y verificados, sin fallas", async () => {
      const r = await actualizarPrecios(precios, { desde, hasta, buscar: yahoo([2001, 2002, 2003], [30, 10, 12]), ahora });
      expect(r).toMatchObject({ especies: 1, cierresNuevos: 3, cierresRevisados: 0, cierresRetirados: 0, verificados: 1, fallidas: [] });
      expect(urlsYahoo.length).toBe(1);
      expect(urlsYahoo[0]).toContain(encodeURIComponent(SIMBOLO));
    });

    it("precios:actualizar con inv_precios: revisa un cierre y retira el de un día sin negociación (UPDATE de \"reemplazadoEn\")", async () => {
      const r = await actualizarPrecios(precios, { desde, hasta, buscar: yahoo([2001, 2004, 2003], [30, 10, 0]), ahora });
      expect(r).toMatchObject({ especies: 1, cierresNuevos: 0, cierresRevisados: 1, cierresRetirados: 1, omitidasSinNegociacion: 1, verificados: 1, fallidas: [] });
      const vigentes = await dueno.precioCierre.findMany({ where: { instrumentoId: conLote, reemplazadoEn: null }, orderBy: { fecha: "asc" } });
      expect(vigentes.map((p) => [p.fecha.toISOString().slice(0, 10), p.precio.toString(), p.estado])).toEqual([[DIAS[0], "2001", "NO_VERIFICADO"], [DIAS[1], "2004", "VERIFICADO"]]);
      expect(await dueno.precioCierre.count({ where: { instrumentoId: conLote, reemplazadoEn: { not: null } } })).toBe(2);
      expect(await dueno.precioCierre.count({ where: { instrumentoId: sinLote } })).toBe(0);
    });

    it("actualizar-fondo con inv_precios: valores nuevos, una revisión y el último dato, sin fallas", async () => {
      const r1 = await actualizarFondo(precios, { desde, hasta, buscar: sfc(["10000", "10001", "10002"]) });
      expect(r1).toMatchObject({ fondos: 1, valoresNuevos: 3, valoresRevisados: 0, fallidos: [] });
      expect(r1.ultimos).toEqual([{ instrumentoId: fondo, ultimaFecha: hasta, atrasado: false }]);
      const r2 = await actualizarFondo(precios, { desde, hasta, buscar: sfc(["10000", "10001.5", "10002"]) });
      expect(r2).toMatchObject({ fondos: 1, valoresNuevos: 0, valoresRevisados: 1, fallidos: [] });
      expect(await dueno.valorUnidadFondo.count({ where: { fondoId: fondo, reemplazadoEn: { not: null } } })).toBe(1);
    });

    // Precios cada minuto (precio_intradia): el ciclo, los disparadores y la retención con el rol REAL. Las barras son de un
    // martes hábil de 2024 (calendario sembrado), con un Yahoo falso (sin red).
    describe("precios intradía con inv_precios real", () => {
      // La base solo acepta barras de hoy o de ayer en un minuto exacto (disparador de inserción): el ciclo corre con el reloj
      // de hoy y barras de hace 5 y 6 minutos. En un fin de semana o un festivo el ciclo sale con 4 (lo cubre el caso del
      // festivo), y de 00:00 a 01:00 de Colombia las barras caerían en el día anterior: en esos casos no se afirma nada más.
      const minutoActual = Math.floor(Date.now() / 60_000) * 60;
      const barraTs = (haceMin: number) => minutoActual - haceMin * 60;
      const yahooIntradia: Buscar = async () =>
        new Response(JSON.stringify({ chart: { result: [{ meta: { currency: "COP", exchangeDataDelayedBy: 20 }, timestamp: [barraTs(6), barraTs(5)], indicators: { quote: [{ close: [100, 101], volume: [10, 10] }] } }] } }));
      const horaCot = new Date(Date.now() - 5 * 3_600_000).getUTCHours();
      const intradia = (sql: string) => precios.$executeRawUnsafe(sql);
      const insertar = (id: string, instante: string, extra: { precio?: string; fuente?: string } = {}) =>
        `INSERT INTO precio_intradia (id, "instrumentoId", instante, precio, fuente, "conRetraso") VALUES ('${id}', '${conLote}', ${instante}, ${extra.precio ?? "1"}, '${extra.fuente ?? "yahoo"}', true)`;

      it("el ciclo con inv_precios: lee las especies (lote y reglas del plan), guarda las barras y repetirlo no duplica", async () => {
        const opciones = { buscar: yahooIntradia, ahora: new Date(), urlYahoo: "https://query1.finance.yahoo.com", pausaMs: 0, dormir: async () => undefined };
        const r1 = await correrCicloIntradia(precios, opciones);
        if (r1.codigo === 4 || horaCot < 1) return;
        expect(r1).toMatchObject({ codigo: 0, fallidas: [] });
        expect(r1.especies).toBeGreaterThanOrEqual(1);
        expect(await dueno.precioIntradia.count({ where: { instrumentoId: conLote } })).toBe(2);
        const r2 = await correrCicloIntradia(precios, opciones);
        expect(r2).toMatchObject({ codigo: 0, barrasNuevas: 0 });
        expect(await dueno.precioIntradia.count({ where: { instrumentoId: conLote } })).toBe(2);
        const guardada = await dueno.precioIntradia.findFirstOrThrow({ where: { instrumentoId: conLote }, orderBy: { instante: "asc" } });
        expect(guardada).toMatchObject({ fuente: "yahoo", conRetraso: true });
        expect(Math.abs(guardada.traidoEn.getTime() - Date.now())).toBeLessThan(120_000); // la hora de traída la pone la base
      });

      it("el festivo del calendario BVC (Jueves Santo de 2024): código 4 y sin pedidos", async () => {
        let pedidos = 0;
        const buscar: Buscar = async () => {
          pedidos += 1;
          return new Response("{}");
        };
        const r = await correrCicloIntradia(precios, { buscar, ahora: new Date("2024-03-28T17:00:00Z"), urlYahoo: "https://query1.finance.yahoo.com", pausaMs: 0 });
        expect(r.codigo).toBe(4);
        expect(pedidos).toBe(0);
      });

      it("los disparadores: solo yahoo, nada del futuro, sin precio sobre el tope ni no positivo; la hora de traída la pone la base", async () => {
        const hora = "date_trunc('minute', now() - interval '1 hour')";
        await expect(intradia(insertar("i-fuente", hora, { fuente: "otra" }))).rejects.toThrow(/solo guarda precios de yahoo/);
        await expect(intradia(insertar("i-futuro", "now() + interval '1 hour'"))).rejects.toThrow(/no hay precios del futuro/);
        await expect(intradia(insertar("i-segundos", "now() - interval '1 hour 7 seconds 3 milliseconds'"))).rejects.toThrow(/minuto exacto/);
        await expect(intradia(insertar("i-antigua", "date_trunc('minute', now() - interval '3 days')"))).rejects.toThrow(/minuto exacto/);
        await expect(intradia(insertar("i-tope", hora, { precio: "10000001" }))).rejects.toThrow(/precio_intradia_precio_chk/);
        await expect(intradia(insertar("i-cero", hora, { precio: "0" }))).rejects.toThrow(/precio_intradia_precio_chk/);
        await negado(`INSERT INTO precio_intradia (id, "instrumentoId", instante, precio, fuente, "conRetraso", "traidoEn") SELECT 'x', 'x', now(), 1, 'yahoo', true, TIMESTAMPTZ '2019-02-11 10:37:00+00' WHERE false`);
      });

      it("la solo inserción: UPDATE nunca; DELETE solo de lo de más de 60 días, y depurarIntradia lo hace con el rol real", async () => {
        await dueno.$executeRawUnsafe(insertar("i-reciente", "now() - interval '2 days'"));
        await dueno.$executeRawUnsafe(insertar("i-viejo", "now() - interval '61 days'"));
        await negado("UPDATE precio_intradia SET precio = precio WHERE false");
        await expect(intradia(`DELETE FROM precio_intradia WHERE id = 'i-reciente'`)).rejects.toThrow(/solo inserci/);
        await expect(intradia(`DELETE FROM precio_intradia WHERE id = 'i-viejo' OR id = 'i-reciente'`)).rejects.toThrow(/solo inserci/);
        expect(await depurarIntradia(precios, new Date(), 60)).toBeGreaterThanOrEqual(1);
        expect(await dueno.precioIntradia.count({ where: { id: "i-viejo" } })).toBe(0);
        expect(await dueno.precioIntradia.count({ where: { id: "i-reciente" } })).toBe(1);
      });

      // El último negocio de la meta de Yahoo (precio_negocio), con el rol REAL: el ciclo lo guarda sin duplicar y la base acota lo
      // que el servicio puede escribir (fuente, hora de traída, día de Colombia, futuro, tope) y lo que nunca puede (editar, borrar lo reciente).
      describe("último negocio (precio_negocio) con inv_precios real", () => {
        const segundoActual = Math.floor(Date.now() / 1000);
        const yahooNegocio: Buscar = async () =>
          new Response(JSON.stringify({ chart: { result: [{ meta: { currency: "COP", regularMarketTime: segundoActual - 180, regularMarketPrice: 990 }, timestamp: [], indicators: { quote: [{ close: [], volume: [] }] } }] } }));
        const negocio = (sql: string) => precios.$executeRawUnsafe(sql);
        const insertarNegocio = (id: string, instante: string, extra: { precio?: string; fuente?: string } = {}) =>
          `INSERT INTO precio_negocio (id, "instrumentoId", instante, precio, fuente) VALUES ('${id}', '${conLote}', ${instante}, ${extra.precio ?? "1"}, '${extra.fuente ?? "yahoo:negocio"}')`;

        it("el ciclo con inv_precios guarda el negocio de hoy una sola vez, con la hora de traída de la base", async () => {
          const opciones = { buscar: yahooNegocio, ahora: new Date(), urlYahoo: "https://query1.finance.yahoo.com", pausaMs: 0, dormir: async () => undefined };
          const r1 = await correrCicloIntradia(precios, opciones);
          if (r1.codigo === 4 || horaCot < 1) return;
          expect(r1).toMatchObject({ codigo: 0, fallidas: [] });
          expect(r1.negociosNuevos).toBeGreaterThanOrEqual(1);
          const r2 = await correrCicloIntradia(precios, opciones);
          expect(r2).toMatchObject({ codigo: 0, negociosNuevos: 0 });
          const filas = await dueno.precioNegocio.findMany({ where: { instrumentoId: conLote } });
          expect(filas).toHaveLength(1);
          expect(filas[0]).toMatchObject({ fuente: "yahoo:negocio" });
          expect(filas[0]!.precio.toString()).toBe("990");
          expect(Math.abs(filas[0]!.traidoEn.getTime() - Date.now())).toBeLessThan(120_000);
        });

        it("los disparadores: solo yahoo:negocio, nada del futuro ni de otro día, sin precio sobre el tope ni no positivo; la hora de traída la pone la base", async () => {
          const hace1min = "now() - interval '1 minute'";
          await expect(negocio(insertarNegocio("n-fuente", hace1min, { fuente: "yahoo" }))).rejects.toThrow(/solo guarda precios de yahoo:negocio/);
          await expect(negocio(insertarNegocio("n-futuro", "now() + interval '1 hour'"))).rejects.toThrow(/no hay negocios del futuro/);
          await expect(negocio(insertarNegocio("n-ayer", "now() - interval '2 days'"))).rejects.toThrow(/de hoy/);
          await expect(negocio(insertarNegocio("n-tope", hace1min, { precio: "10000001" }))).rejects.toThrow(/precio_negocio_precio_chk/);
          await expect(negocio(insertarNegocio("n-cero", hace1min, { precio: "0" }))).rejects.toThrow(/precio_negocio_precio_chk/);
          await negado(`INSERT INTO precio_negocio (id, "instrumentoId", instante, precio, fuente, "traidoEn") SELECT 'x', 'x', now(), 1, 'yahoo:negocio', TIMESTAMPTZ '2019-02-11 10:37:00+00' WHERE false`);
        });

        it("la solo inserción: UPDATE nunca; DELETE solo de lo de más de 60 días, y depurarIntradia lo hace con el rol real", async () => {
          await dueno.$executeRawUnsafe(insertarNegocio("n-reciente", "now() - interval '2 days'"));
          await dueno.$executeRawUnsafe(insertarNegocio("n-viejo", "now() - interval '61 days'"));
          await negado("UPDATE precio_negocio SET precio = precio WHERE false");
          await expect(negocio(`DELETE FROM precio_negocio WHERE id = 'n-reciente'`)).rejects.toThrow(/solo inserci/);
          await expect(negocio(`DELETE FROM precio_negocio WHERE id = 'n-viejo' OR id = 'n-reciente'`)).rejects.toThrow(/solo inserci/);
          expect(await depurarIntradia(precios, new Date(), 60)).toBeGreaterThanOrEqual(1);
          expect(await dueno.precioNegocio.count({ where: { id: "n-viejo" } })).toBe(0);
          expect(await dueno.precioNegocio.count({ where: { id: "n-reciente" } })).toBe(1);
        });

        it("inv_precios no puede editar ni la fuente ni el precio de un negocio ya guardado (UPDATE negado)", async () => {
          await negado("UPDATE precio_negocio SET fuente = 'otra' WHERE false");
          await negado("UPDATE precio_negocio SET precio = 1 WHERE false");
        });
      });

      // El historial de dividendos de Yahoo (dividendo_yahoo), con el rol REAL: el camino único guarda sin duplicar y registra una corrección como fila
      // nueva; la base acota lo que el servicio escribe (fuente, futuro, antigüedad, tope; la hora de traída la pone ella) y lo que nunca puede: editar,
      // borrar (sin DELETE ni UPDATE: el historial es permanente) ni con la marca de reversión, que solo sirve al dueño.
      describe("historial de dividendos (dividendo_yahoo) con inv_precios real", () => {
        const escribir = (sql: string) => precios.$executeRawUnsafe(sql);
        const dia = "date_trunc('day', now())";
        const insertar = (id: string, instante: string, extra: { valor?: string; fuente?: string } = {}) =>
          `INSERT INTO dividendo_yahoo (id, "instrumentoId", instante, valor, fuente) VALUES ('${id}', '${conLote}', ${instante}, ${extra.valor ?? "1"}, '${extra.fuente ?? "yahoo:div"}')`;
        const haceDias = (n: number): Date => new Date(Date.now() - n * 86_400_000);

        it("el camino único guarda con inv_precios real sin duplicar; un valor corregido es una fila nueva y la hora de traída es de la base", async () => {
          const evento = { instante: haceDias(30), valor: "100" };
          expect((await guardarDividendos(precios, conLote, [evento], new Date())).nuevos).toBe(1);
          expect((await guardarDividendos(precios, conLote, [evento], new Date())).nuevos).toBe(0);
          const corregida = await guardarDividendos(precios, conLote, [{ ...evento, valor: "120" }], new Date());
          expect(corregida).toMatchObject({ nuevos: 1, corregidos: 1 });
          const filas = await dueno.dividendoYahoo.findMany({ where: { instrumentoId: conLote, fuente: "yahoo:div" }, orderBy: { valor: "asc" } });
          expect(filas.map((f) => f.valor.toString())).toEqual(["100", "120"]);
          expect(filas.every((f) => Math.abs(f.traidoEn.getTime() - Date.now()) < 120_000)).toBe(true);
        });

        it("los disparadores: solo yahoo:div, nada del futuro ni de más de 6 años, sin valor sobre el tope ni no positivo; la hora de traída no se puede mandar", async () => {
          await expect(escribir(insertar("dy-fuente", `${dia} - interval '10 days'`, { fuente: "yahoo:negocio" }))).rejects.toThrow(/solo guarda dividendos de yahoo:div/);
          await expect(escribir(insertar("dy-futuro", "now() + interval '1 hour'"))).rejects.toThrow(/del futuro/);
          await expect(escribir(insertar("dy-viejo", "now() - interval '6 years 2 days'"))).rejects.toThrow(/más de 6 años/);
          await expect(escribir(insertar("dy-tope", `${dia} - interval '11 days'`, { valor: "10000001" }))).rejects.toThrow(/dividendo_yahoo_valor_chk/);
          await expect(escribir(insertar("dy-cero", `${dia} - interval '12 days'`, { valor: "0" }))).rejects.toThrow(/dividendo_yahoo_valor_chk/);
          await negado(`INSERT INTO dividendo_yahoo (id, "instrumentoId", instante, valor, fuente, "traidoEn") SELECT 'x', 'x', now(), 1, 'yahoo:div', TIMESTAMPTZ '2019-02-11 10:37:00+00' WHERE false`);
        });

        it("el historial es permanente: inv_precios no puede editar, borrar ni vaciar la tabla, ni con la marca de reversión", async () => {
          await negado("UPDATE dividendo_yahoo SET valor = 1 WHERE false");
          await negado("UPDATE dividendo_yahoo SET fuente = 'otra' WHERE false");
          await negado("DELETE FROM dividendo_yahoo WHERE false");
          await negado("TRUNCATE dividendo_yahoo");
          await dueno.$executeRawUnsafe(insertar("dy-permanente", `${dia} - interval '3 years'`));
          await expect(
            precios.$transaction(async (tx) => {
              await tx.$executeRawUnsafe("SET LOCAL inv.reversion = 'on'");
              await tx.$executeRawUnsafe(`DELETE FROM dividendo_yahoo WHERE id = 'dy-permanente'`);
            }),
          ).rejects.toThrow(/42501|permission denied/);
          expect(await dueno.dividendoYahoo.count({ where: { id: "dy-permanente" } })).toBe(1);
        });

        it("el dueño, y solo él, corrige con la marca de reversión (el procedimiento de produccion.md)", async () => {
          await dueno.$executeRawUnsafe(insertar("dy-correccion", `${dia} - interval '4 years'`));
          await dueno.$transaction(async (tx) => {
            await tx.$executeRawUnsafe("SET LOCAL inv.reversion = 'on'");
            await tx.$executeRawUnsafe(`DELETE FROM dividendo_yahoo WHERE id = 'dy-correccion'`);
          });
          expect(await dueno.dividendoYahoo.count({ where: { id: "dy-correccion" } })).toBe(0);
        });
      });

      // Las correcciones registradas del pedido final (correccion_precio_intradia), con el rol REAL: la cadena lineal, lo que la base acota
      // (fuente, barra, día, instante, secuencia, precio anterior), la serialización por barra y la retención. La barra original no se toca.
      describe("correcciones registradas (correccion_precio_intradia) con inv_precios real", () => {
        const sql = (texto: string) => precios.$executeRawUnsafe(texto);
        const esperar = (ms: number) => new Promise<void>((ok) => setTimeout(ok, ms));
        const hora = "date_trunc('minute', now() - interval '1 hour')";
        // Cambio de aislamiento (D-039, E3'): cada barra por defecto lleva su propio minuto (el índice único es instrumento + instante + fuente y todas comparten
        // instrumento y fuente). De 65 a 100 minutos atrás: lejos de hora (60), de la barra del pedido final (10 minutos) y de las del ciclo (5 y 6),
        // y siempre de hoy o de ayer en el día de Colombia, también cerca de su medianoche. Los instantes que las pruebas pasan explícitos no cambian.
        let barrasCreadas = 0;
        const instanteDistinto = () => {
          barrasCreadas += 1;
          return `date_trunc('minute', now() - interval '${60 + 5 * barrasCreadas} minutes')`;
        };
        const barra = (id: string, instante = instanteDistinto(), precio = "1000") =>
          dueno.$executeRawUnsafe(`INSERT INTO precio_intradia (id, "instrumentoId", instante, precio, fuente, "conRetraso") VALUES ('${id}', '${conLote}', ${instante}, ${precio}, 'yahoo', true)`);
        /** Una corrección con el instante COPIADO de la barra (lo que hace el servicio); `extra` cambia lo que se quiera romper. */
        const corregir = (id: string, barraId: string, secuencia: number, anterior: string, nuevo: string, extra: { fuente?: string; instante?: string } = {}) =>
          `INSERT INTO correccion_precio_intradia (id, "precioIntradiaId", instante, secuencia, "precioAnterior", precio, fuente)
           SELECT '${id}', '${barraId}', ${extra.instante ?? "instante"}, ${secuencia}, ${anterior}, ${nuevo}, '${extra.fuente ?? "yahoo"}' FROM precio_intradia WHERE id = '${barraId}'`;
        const filas = (barraId: string) => dueno.correccionPrecioIntradia.findMany({ where: { precioIntradiaId: barraId }, orderBy: { secuencia: "asc" } });

        it("la cadena lineal: 1000 → 990 (secuencia 1) y 990 → 985 (secuencia 2); la hora de observación la pone la base y la barra original sigue en 1000", async () => {
          await barra("cp-cadena");
          await sql(corregir("cp-c1", "cp-cadena", 1, "1000", "990"));
          await sql(corregir("cp-c2", "cp-cadena", 2, "990", "985"));
          const cadena = await filas("cp-cadena");
          expect(cadena.map((f) => [f.secuencia, f.precioAnterior.toString(), f.precio.toString(), f.fuente])).toEqual([[1, "1000", "990", "yahoo"], [2, "990", "985", "yahoo"]]);
          for (const f of cadena) expect(Math.abs(f.observadaEn.getTime() - Date.now())).toBeLessThan(120_000);
          expect((await dueno.precioIntradia.findUniqueOrThrow({ where: { id: "cp-cadena" } })).precio.toString()).toBe("1000");
        });

        it("el servicio no puede fechar la observación (INSERT sin esa columna) ni editar nada (UPDATE negado)", async () => {
          await negado(`INSERT INTO correccion_precio_intradia (id, "precioIntradiaId", instante, secuencia, "precioAnterior", precio, fuente, "observadaEn") SELECT 'x', 'x', now(), 1, 2, 1, 'yahoo', TIMESTAMPTZ '2019-02-11 10:37:00+00' WHERE false`);
          await negado("UPDATE correccion_precio_intradia SET precio = precio WHERE false");
          await negado("UPDATE correccion_precio_intradia SET fuente = 'otra' WHERE false");
          await negado("TRUNCATE correccion_precio_intradia");
        });

        it("secuencia saltada, repetida o que no empieza en 1: la base la rechaza", async () => {
          await barra("cp-secuencia");
          await expect(sql(corregir("cp-s2", "cp-secuencia", 2, "1000", "990"))).rejects.toThrow(/secuencia/);
          await sql(corregir("cp-s1", "cp-secuencia", 1, "1000", "990"));
          await expect(sql(corregir("cp-s3", "cp-secuencia", 3, "990", "985"))).rejects.toThrow(/secuencia/);
          await expect(sql(corregir("cp-s1b", "cp-secuencia", 1, "990", "985"))).rejects.toThrow(/secuencia/);
          expect(await filas("cp-secuencia")).toHaveLength(1);
        });

        it("precioAnterior falso: tiene que ser el vigente (el original sin correcciones; el de la última corrección con ellas)", async () => {
          await barra("cp-anterior");
          await expect(sql(corregir("cp-a0", "cp-anterior", 1, "999", "990"))).rejects.toThrow(/precio anterior/);
          await sql(corregir("cp-a1", "cp-anterior", 1, "1000", "990"));
          await expect(sql(corregir("cp-a2", "cp-anterior", 2, "1000", "985"))).rejects.toThrow(/precio anterior/);
          expect(await filas("cp-anterior")).toHaveLength(1);
        });

        it("la barra tiene que existir, ser de hoy o de ayer (día de Colombia) y su instante es el que se copia; la fuente solo yahoo", async () => {
          await barra("cp-vieja", "date_trunc('minute', now() - interval '3 days')");
          await expect(sql(corregir("cp-v1", "cp-vieja", 1, "1000", "990"))).rejects.toThrow(/de hoy o de ayer/);
          await expect(sql(`INSERT INTO correccion_precio_intradia (id, "precioIntradiaId", instante, secuencia, "precioAnterior", precio, fuente) VALUES ('cp-no', 'no-existe', now(), 1, 1000, 990, 'yahoo')`)).rejects.toThrow(/la barra no existe/);
          await barra("cp-copia");
          await expect(sql(corregir("cp-i1", "cp-copia", 1, "1000", "990", { instante: "instante + interval '1 minute'" }))).rejects.toThrow(/instante/);
          await expect(sql(corregir("cp-f1", "cp-copia", 1, "1000", "990", { fuente: "otra" }))).rejects.toThrow(/solo guarda correcciones de yahoo/);
          expect(await filas("cp-copia")).toHaveLength(0);
        });

        it("la cadena tiene tope: la secuencia 11 se rechaza (CHECK) aunque la cadena sea lineal", async () => {
          await barra("cp-tope");
          let anterior = 1000;
          for (let k = 1; k <= 10; k += 1) {
            await sql(corregir(`cp-t${k}`, "cp-tope", k, String(anterior), String(anterior - 1)));
            anterior -= 1;
          }
          await expect(sql(corregir("cp-t11", "cp-tope", 11, String(anterior), String(anterior - 1)))).rejects.toThrow(/correccion_precio_intradia_secuencia_chk/);
          expect(await filas("cp-tope")).toHaveLength(10);
        });

        it("la barra tiene que ser de Yahoo: una barra de otra fuente no admite correcciones", async () => {
          await dueno.$executeRawUnsafe(`INSERT INTO precio_intradia (id, "instrumentoId", instante, precio, fuente, "conRetraso") VALUES ('cp-otra', '${conLote}', ${hora}, 1000, 'manual', true)`);
          await expect(sql(corregir("cp-o1x", "cp-otra", 1, "1000", "990"))).rejects.toThrow(/la barra no existe|de yahoo/);
          expect(await filas("cp-otra")).toHaveLength(0);
        });

        it("las CHECK: el mismo precio, secuencia 0 y un precio sobre el tope o no positivo", async () => {
          await barra("cp-checks");
          await expect(sql(corregir("cp-k1", "cp-checks", 1, "1000", "1000"))).rejects.toThrow(/correccion_precio_intradia_cambio_chk/);
          await expect(sql(corregir("cp-k2", "cp-checks", 0, "1000", "990"))).rejects.toThrow(/la secuencia debe ser la siguiente/); // Cambio de aserción (D-039, E3'), capa 1: con inv_precios, el disparador corta la secuencia 0 antes del CHECK; el borde 11 lo prueba :842.
          await expect(dueno.$executeRawUnsafe(corregir("cp-k2d", "cp-checks", 0, "1000", "990"))).rejects.toThrow(/correccion_precio_intradia_secuencia_chk/); // Cambio de aserción (D-039, E3'), capa 2: el dueño está exento del disparador (migración 20261127190000, l.98-100), así que el mismo INSERT llega al CHECK, que sigue en pie.
          await expect(sql(corregir("cp-k3", "cp-checks", 1, "1000", "10000001"))).rejects.toThrow(/correccion_precio_intradia_precio_chk/);
          await expect(sql(corregir("cp-k4", "cp-checks", 1, "1000", "0"))).rejects.toThrow(/correccion_precio_intradia_precio_chk/);
        });

        it("la solo inserción: DELETE de una corrección reciente rechazado; una de más de 60 días sí sale, y la barra no sale antes que sus correcciones (llave RESTRICT)", async () => {
          await barra("cp-reciente");
          await sql(corregir("cp-r1", "cp-reciente", 1, "1000", "990"));
          await expect(sql(`DELETE FROM correccion_precio_intradia WHERE id = 'cp-r1'`)).rejects.toThrow(/solo inserci/);
          const vieja = "date_trunc('minute', now() - interval '61 days')";
          await barra("cp-antigua", vieja);
          await dueno.$executeRawUnsafe(corregir("cp-o1", "cp-antigua", 1, "1000", "990"));
          await expect(sql(`DELETE FROM precio_intradia WHERE id = 'cp-antigua'`)).rejects.toThrow(/correccion_precio_intradia_precioIntradiaId_fkey|foreign key/);
          await expect(sql(`DELETE FROM correccion_precio_intradia WHERE id = 'cp-o1' OR id = 'cp-r1'`)).rejects.toThrow(/solo inserci/);
          await sql(`DELETE FROM correccion_precio_intradia WHERE id = 'cp-o1'`);
          await sql(`DELETE FROM precio_intradia WHERE id = 'cp-antigua'`);
          expect(await dueno.precioIntradia.count({ where: { id: "cp-antigua" } })).toBe(0);
          expect(await filas("cp-reciente")).toHaveLength(1);
        });

        it("el pedido final con inv_precios real: corrige 1.000 → 990 una sola vez y la barra original sigue intacta", async () => {
          const minuto = Math.floor(Date.now() / 60_000) * 60 - 600;
          const yahooFinal = (precio: number): Buscar => async () =>
            new Response(JSON.stringify({ chart: { result: [{ meta: { currency: "COP" }, timestamp: [minuto], indicators: { quote: [{ close: [precio], volume: [5] }] } }] } }));
          const opciones = (precio: number) => ({ buscar: yahooFinal(precio), ahora: new Date(), urlYahoo: "https://query1.finance.yahoo.com", pausaMs: 0, dormir: async () => undefined, final: true, especies: async () => [{ id: conLote, nemotecnico: "FICTPRA" }] });
          const instante = new Date(minuto * 1000);
          const horaLocal = new Date(Date.now() - 5 * 3_600_000).getUTCHours();
          if (horaLocal < 1) return; // pasada la medianoche de Colombia la barra de hace 10 minutos sería de ayer
          await dueno.$executeRawUnsafe(`INSERT INTO precio_intradia (id, "instrumentoId", instante, precio, fuente, "conRetraso") VALUES ('cp-final', '${conLote}', to_timestamp(${minuto}), 1000, 'yahoo', true)`);
          const r1 = await correrCicloIntradia(precios, opciones(990));
          if (r1.codigo === 4) return; // fin de semana o festivo: el ciclo no pide nada
          expect(r1).toMatchObject({ codigo: 0, fallidas: [], pedidoFinal: { corregidas: 1 } });
          const r2 = await correrCicloIntradia(precios, opciones(990));
          expect(r2.pedidoFinal).toMatchObject({ nuevas: 0, corregidas: 0 });
          expect(await filas("cp-final")).toHaveLength(1);
          expect((await dueno.precioIntradia.findUniqueOrThrow({ where: { id: "cp-final" } })).precio.toString()).toBe("1000");
          expect(instante.getTime()).toBe((await dueno.precioIntradia.findUniqueOrThrow({ where: { id: "cp-final" } })).instante.getTime());
        });

        it("la retención con el rol real: depurarIntradia borra primero las correcciones y después la barra de más de 60 días", async () => {
          await barra("cp-ret", "date_trunc('minute', now() - interval '65 days')");
          await dueno.$executeRawUnsafe(corregir("cp-ret1", "cp-ret", 1, "1000", "990"));
          await dueno.$executeRawUnsafe(corregir("cp-ret2", "cp-ret", 2, "990", "985"));
          expect(await depurarIntradia(precios, new Date(), 60)).toBeGreaterThanOrEqual(3);
          expect(await filas("cp-ret")).toHaveLength(0);
          expect(await dueno.precioIntradia.count({ where: { id: "cp-ret" } })).toBe(0);
        });

        it("la carrera: dos correcciones de la misma barra a la vez se serializan; la segunda ve la primera y la base la rechaza por secuencia (no por duplicado)", async () => {
          await barra("cp-carrera");
          const primera = precios.$transaction(async (tx) => {
            await tx.$executeRawUnsafe(corregir("cp-x1", "cp-carrera", 1, "1000", "990"));
            await esperar(400);
          });
          await esperar(100);
          const inicio = Date.now();
          const segunda = sql(corregir("cp-x2", "cp-carrera", 1, "1000", "985"));
          await expect(segunda).rejects.toThrow(/secuencia/);
          expect(Date.now() - inicio).toBeGreaterThanOrEqual(200);
          await primera;
          expect((await filas("cp-carrera")).map((f) => f.precio.toString())).toEqual(["990"]);
        });
      });

      // El escape del dueño (`inv.reversion = 'on'`) no sirve a inv_precios: la marca sola no basta, hace falta ser el dueño.
      it.each([
        ["precio_intradia", (id: string) => `INSERT INTO precio_intradia (id, "instrumentoId", instante, precio, fuente, "conRetraso") VALUES ('${id}', '${conLote}', now() - interval '2 days', 1, 'yahoo', true)`],
        ["precio_negocio", (id: string) => `INSERT INTO precio_negocio (id, "instrumentoId", instante, precio, fuente) VALUES ('${id}', '${conLote}', now() - interval '2 days', 1, 'yahoo:negocio')`],
        [
          "correccion_precio_intradia",
          (id: string) =>
            `WITH b AS (INSERT INTO precio_intradia (id, "instrumentoId", instante, precio, fuente, "conRetraso") VALUES ('b-${id}', '${conLote}', date_trunc('minute', now() - interval '2 days'), 1000, 'yahoo', true) RETURNING id, instante)
             INSERT INTO correccion_precio_intradia (id, "precioIntradiaId", instante, secuencia, "precioAnterior", precio, fuente) SELECT '${id}', b.id, b.instante, 1, 1000, 990, 'yahoo' FROM b`,
        ],
      ])("con SET LOCAL inv.reversion = 'on', inv_precios sigue sin poder borrar una fila reciente de %s", async (tabla, insertar) => {
        const id = `rev-${tabla}`;
        await dueno.$executeRawUnsafe(insertar(id));
        await expect(
          precios.$transaction(async (tx) => {
            await tx.$executeRawUnsafe("SET LOCAL inv.reversion = 'on'");
            await tx.$executeRawUnsafe(`DELETE FROM ${tabla} WHERE id = '${id}'`);
          }),
        ).rejects.toThrow(/solo inserci/);
        const quedan = await dueno.$queryRawUnsafe<Array<{ n: bigint }>>(`SELECT count(*) AS n FROM ${tabla} WHERE id = '${id}'`);
        expect(Number(quedan[0]!.n)).toBe(1);
      });

      it("inv_precios no lee nada más del plan que la versión y la especie de las reglas", async () => {
        await negado("SELECT accion FROM regla_plan");
        await negado("SELECT cantidad FROM regla_plan");
        await negado("SELECT nivel FROM regla_plan");
        await negado("SELECT motivo FROM plan_version");
        await negado("SELECT id FROM decision");
      });
    });

    it("privilegios.sql parte de cero: lo que se le haya dado de más a inv_precios se le quita al reaplicarlo", async () => {
      await dueno.$executeRawUnsafe("GRANT SELECT ON TABLE orden TO inv_precios");
      await dueno.$executeRawUnsafe("GRANT DELETE ON TABLE precio_cierre TO inv_precios");
      await dueno.$executeRawUnsafe('GRANT SELECT (cantidad) ON TABLE lote TO inv_precios');
      await expect(precios.$queryRawUnsafe("SELECT count(*) FROM orden")).resolves.toBeDefined();
      const r = ejecutarSql(ruta008("docker/migrador/privilegios.sql"), conBase("inv_dueno", CLAVE_DUENO, BASE_PRUEBA));
      expect(r.status, r.stderr).toBe(0);
      await negado("SELECT count(*) FROM orden");
      await negado("DELETE FROM precio_cierre WHERE false");
      await negado("SELECT cantidad FROM lote");
    });

    for (const sql of [
      'SELECT "cantidadCompletada", "totalInvertido" FROM orden',
      "SELECT id FROM orden",
      "SELECT email FROM usuario",
      "SELECT id FROM usuario",
      "SELECT crudo FROM fila_fuente",
      "SELECT cantidad FROM lote",
      'SELECT "costoTotal", "costoUnitario" FROM lote',
      "SELECT id FROM lote",
      'SELECT cantidad, "valorMercado" FROM certificacion_posicion',
      'SELECT "saldoEfectivo" FROM certificacion',
      "SELECT encargo, saldo, unidades FROM certificacion_fondo",
      "SELECT nombre FROM instrumento",
      "SELECT * FROM _prisma_migrations",
      "DELETE FROM precio_cierre WHERE false",
      "DELETE FROM valor_unidad_fondo WHERE false",
      "TRUNCATE precio_cierre",
      "TRUNCATE valor_unidad_fondo",
      "UPDATE precio_cierre SET precio = precio WHERE false",
      "UPDATE precio_cierre SET estado = estado WHERE false",
      'UPDATE valor_unidad_fondo SET "valorUnidad" = "valorUnidad" WHERE false',
      `INSERT INTO precio_cierre (id, "instrumentoId", fecha, precio, fuente, estado, "reemplazadoEn") VALUES ('x', 'x', '2024-06-20', 1, 'yahoo', 'NO_VERIFICADO', now())`,
      `INSERT INTO instrumento (id, tipo, nemotecnico, nombre) VALUES ('x', 'ACCION', 'FICTX', 'x')`,
      `INSERT INTO simbolo_precio (id, "instrumentoId", simbolo, "vigenteDesde") VALUES ('x', 'x', 'X.CL', '2024-01-01')`,
      "ALTER TABLE precio_cierre ADD COLUMN x int",
      "CREATE TABLE intruso (id int)",
      "CREATE TEMP TABLE intruso (id int)",
      "SET ROLE inv_app",
    ]) {
      it(`inv_precios NO puede: ${sql}`, async () => {
        await negado(sql);
      });
    }

    // Disparadores de integridad (migración *_precios_integridad) con el rol REAL: los mismos casos que corre la
    // integración local como pg_write_all_data (tests/ayudas/integridad-precios.ts), más lo que solo se ve aquí: los
    // privilegios por columna de verdad, inv_app con un permiso dado por error y el camino único (guardar.ts) en los
    // bordes del 1 %, con re-verificación en las dos direcciones. Escenario propio (especie y fondo inactivos).
    describe("integridad de los precios con inv_precios real (disparadores)", () => {
      let ids: Ids;
      const reaplicarPrivilegios = () => {
        const r = ejecutarSql(ruta008("docker/migrador/privilegios.sql"), conBase("inv_dueno", CLAVE_DUENO, BASE_PRUEBA));
        expect(r.status, r.stderr).toBe(0);
      };
      const comoPrecios = (sql: readonly string[]) =>
        sql.length === 1 ? precios.$executeRawUnsafe(sql[0]!) : precios.$transaction(sql.map((x) => precios.$executeRawUnsafe(x)));

      beforeAll(async () => {
        ids = idsDe(randomBytes(4).toString("hex"));
        for (const x of sembrarIntegridad(ids)) await dueno.$executeRawUnsafe(x);
      });

      for (const caso of RECHAZOS.filter((c) => !c.deMas)) {
        it(`inv_precios no puede (disparador): ${caso.nombre}`, async () => {
          await expect(comoPrecios(caso.sql(ids))).rejects.toThrow(caso.error);
        });
      }

      it("con privilegios dados por error (INSERT de reemplazadoEn, UPDATE de precio, estado o valorUnidad, DELETE) igual lo frena el disparador; privilegios.sql los quita", async () => {
        const extras = [
          'GRANT INSERT ("reemplazadoEn"), UPDATE (precio, estado), DELETE ON TABLE precio_cierre TO inv_precios',
          'GRANT INSERT ("reemplazadoEn"), UPDATE ("valorUnidad"), DELETE ON TABLE valor_unidad_fondo TO inv_precios',
        ];
        for (const x of extras) await dueno.$executeRawUnsafe(x);
        try {
          for (const caso of RECHAZOS.filter((c) => c.deMas)) await expect(comoPrecios(caso.sql(ids)), caso.nombre).rejects.toThrow(caso.error);
        } finally {
          reaplicarPrivilegios();
        }
        await negado(`DELETE FROM precio_cierre WHERE id = '${ids.vigente}'`);
        await negado(`UPDATE valor_unidad_fondo SET "valorUnidad" = "valorUnidad" WHERE id = '${ids.vufVigente}'`);
      });

      for (const caso of ACEPTADOS) {
        it(`inv_precios sí puede: ${caso.nombre}`, async () => {
          await comoPrecios(caso.sql(ids));
          expect(await dueno.$queryRawUnsafe(caso.verificar(ids))).toEqual([{ ok: true }]);
        });
      }

      it("la regla vale para cualquier rol que no sea dueño: inv_app con INSERT dado por error tampoco afirma un VERIFICADO falso", async () => {
        await dueno.$executeRawUnsafe("GRANT INSERT ON TABLE precio_cierre TO inv_app");
        try {
          const falso = insertarCierre(ids, { id: "app", fecha: "DATE '2018-05-09'", precio: "3719.41", estado: "VERIFICADO" });
          await expect(app.$executeRawUnsafe(falso)).rejects.toThrow(VERIFICACION_FALSA);
        } finally {
          reaplicarPrivilegios();
        }
      });

      it("el dueño queda fuera: inv_dueno inserta un VERIFICADO sin certificación (fixtures y reparaciones)", async () => {
        const propio = insertarCierre(ids, { id: "dueno", fecha: "DATE '2018-05-11'", precio: "3719.41", estado: "VERIFICADO" });
        await expect(dueno.$executeRawUnsafe(propio)).resolves.toBe(1);
      });

      describe("el camino único (guardarCierresDeEspecies) como inv_precios, en los bordes", () => {
        // Febrero de 2022 (calendario sembrado, sin festivos). Un día por caso; la referencia, por certificación.
        const BORDES: ReadonlyArray<readonly [dia: string, valoracion: string | null, cierre: string, estado: string, referencia: string | null, desviacion: string | null]> = [
          ["2022-02-14", "4613.27", "4659.4027", "VERIFICADO", "4613.27", "1"], // 1 % exacto
          ["2022-02-15", "4613.27", "4659.402701", "NO_VERIFICADO", "4613.27", "1"], // 1 % + 1e-6: no cuadra aunque redondee a 1
          ["2022-02-16", "4613.27", "4567.1373", "VERIFICADO", "4613.27", "1"], // −1 % exacto
          ["2022-02-17", "0", "3719.41", "NO_VERIFICADO", "0", null], // valoración 0
          ["2022-02-18", "237.13", "2608.429998", "NO_VERIFICADO", "237.13", "999.999999"], // lo más que cabe
          ["2022-02-21", "237.13", "2608.43", "NO_VERIFICADO", "237.13", null], // 1000 %: no cabe
          ["2022-02-22", null, "3719.41", "NO_VERIFICADO", null, null], // sin certificación (luego llega y se va)
        ];
        const utc = (d: string) => new Date(`${d}T00:00:00Z`);
        const rango = { desde: utc("2022-02-14"), hasta: utc("2022-02-22"), ahora: new Date("2022-03-31T23:00:00Z") };
        const correr = () => {
          const cierres: Cierre[] = BORDES.map(([dia, , precio]) => ({ fecha: utc(dia), precio, volumen: 137 }));
          return guardarCierresDeEspecies(precios, [{ instrumentoId: ids.inst, traer: async () => ({ ok: true, cierres }) }], rango);
        };
        const vigente = async (dia: string) => {
          const v = await dueno.precioCierre.findFirst({ where: { instrumentoId: ids.inst, fecha: utc(dia), reemplazadoEn: null } });
          return v && [v.estado, v.precioReferencia?.toString() ?? null, v.desviacionPct?.toString() ?? null];
        };
        const certificar = async (dia: string, valoracion: string) => {
          const carga = await dueno.cargaArchivo.create({ data: { tipoFuente: "AV_CERTIFICACION", nombreArchivo: "cert.ficticio.pdf", sha256: randomBytes(32).toString("hex"), estado: "CARGADO", cargadoPorId: ids.usuario } });
          const cert = await dueno.certificacion.create({ data: { cargaId: carga.id, fechaCorte: utc(dia), saldoEfectivo: new Prisma.Decimal(0) } });
          await dueno.certificacionPosicion.create({ data: { certificacionId: cert.id, instrumentoId: ids.inst, cantidad: 37n, precioValoracion: new Prisma.Decimal(valoracion), valorMercado: new Prisma.Decimal(valoracion).mul(37) } });
          return cert.id;
        };

        beforeAll(async () => {
          for (const [dia, valoracion] of BORDES) if (valoracion !== null) await certificar(dia, valoracion);
        });

        it("guarda cada borde con el estado y la referencia que la base también calcula, sin fallas", async () => {
          const r = await correr();
          expect(r).toMatchObject({ especies: 1, cierresNuevos: BORDES.length, fallidas: [] });
          for (const [dia, , , estado, referencia, desviacion] of BORDES) expect(await vigente(dia), dia).toEqual([estado, referencia, desviacion]);
        });

        it("una segunda corrida igual no escribe nada (la base y el código dicen lo mismo: sin versiones en bucle)", async () => {
          expect(await correr()).toMatchObject({ cierresNuevos: 0, cierresRevisados: 0, cierresReverificados: 0, fallidas: [] });
        });

        it("re-verifica en las dos direcciones: llega la certificación (VERIFICADO) y el dueño la revierte (NO_VERIFICADO)", async () => {
          const cert = await certificar("2022-02-22", "3724.89");
          expect(await correr()).toMatchObject({ cierresReverificados: 1, fallidas: [] });
          expect(await vigente("2022-02-22")).toEqual(["VERIFICADO", "3724.89", "0.147118"]);
          await dueno.$transaction([
            dueno.$executeRawUnsafe("SET LOCAL inv.reversion = 'on'"),
            dueno.$executeRawUnsafe(`DELETE FROM certificacion_posicion WHERE "certificacionId" = '${cert}'`),
            dueno.$executeRawUnsafe(`DELETE FROM certificacion WHERE id = '${cert}'`),
          ]);
          expect(await correr()).toMatchObject({ cierresReverificados: 1, fallidas: [] });
          expect(await vigente("2022-02-22")).toEqual(["NO_VERIFICADO", null, null]);
        });

        it("la vía B (precios:importar) corre como inv_dueno por el mismo camino, sin fallas", async () => {
          const csv = leerCsvCierres(new TextEncoder().encode("nemotecnico,fecha,cierre,volumen\nFICTPRA,2022-02-23,3713.29,137\n"));
          expect(csv.ok).toBe(true);
          const r = await importarPrecios(dueno, csv as LecturaValida, { ahora: rango.ahora });
          expect(r.guardado).toMatchObject({ especies: 1, cierresNuevos: 1, fallidas: [] });
        });
      });
    });

    // Último del bloque: deja el rol como estaba (con LOGIN) para lo que sigue.
    it("quitar la línea del secreto y volver a correr el script lo deja NOLOGIN y sin clave: ya no entra; con la línea vuelve", async () => {
      const sinLogin = funcion(ruta008("scripts/crear-roles-prod.sh"), "sql_precios_sin_login", { PATH: process.env.PATH });
      expect(sinLogin.status, sinLogin.stderr).toBe(0);
      expect(sinLogin.stdout.trim()).toBe("ALTER ROLE inv_precios WITH NOLOGIN PASSWORD NULL;");
      const archivo = path.join(carpetaTemporal("rol-precios-sin-login"), "sin-login.sql");
      writeFileSync(archivo, sinLogin.stdout);
      expect(ejecutarSql(archivo, superusuario(BASE_PRUEBA)).status).toBe(0);
      try {
        const estado = await admin.$queryRawUnsafe<Array<Record<string, unknown>>>(
          "SELECT rolcanlogin, rolpassword IS NULL AS sin_clave FROM pg_authid WHERE rolname = 'inv_precios'",
        );
        expect(estado).toEqual([{ rolcanlogin: false, sin_clave: true }]);
        expect(await entrarComoPrecios()).toMatch(/Authentication failed|not permitted to log in|credentials for `inv_precios` are not valid/i);
      } finally {
        await admin.$executeRawUnsafe(`ALTER ROLE inv_precios WITH LOGIN PASSWORD '${CLAVE_PRECIOS}'`);
      }
      expect(await entrarComoPrecios()).toBe("entró");
    });
  });

  // inv_ia (el servicio de los resúmenes con IA, fase E): con el SQL de crear-roles-prod.sh (NOLOGIN y sin clave hasta su
  // secreto), los permisos de privilegios.sql (lista única tests/unit/ia/registro/permisos-ia.ts), los lectores reales y
  // el registro como inv_ia, y lo prohibido falla. Usa lo que sembró el bloque de inv_precios (especies, órdenes y lote).
  describe("inv_ia: el rol del servicio de los resúmenes con IA", () => {
    let ia: PrismaClient;
    let dueno: PrismaClient;
    let sinSecreto: Array<Record<string, unknown>> = [];
    let antesDelMigrador: unknown = null;
    const creaciones: Array<ReturnType<typeof ejecutarSql>> = [];
    const urlIa = () => `${conBase("inv_ia", CLAVE_IA, BASE_PRUEBA)}&connection_limit=1`;
    const negadoIa = async (sql: string) => {
      await expect(ia.$executeRawUnsafe(sql), sql).rejects.toThrow(/42501|permission denied|must be owner/);
    };

    beforeAll(async () => {
      const sqlRol = funcion(ruta008("scripts/crear-roles-prod.sh"), "sql_rol_ia", { PATH: process.env.PATH });
      if (sqlRol.status !== 0) throw new Error(`sql_rol_ia: ${sqlRol.stderr}`);
      const archivo = path.join(carpetaTemporal("rol-ia"), "rol-ia.sql");
      writeFileSync(archivo, sqlRol.stdout);
      for (let i = 0; i < 2; i += 1) creaciones.push(ejecutarSql(archivo, superusuario(BASE_PRUEBA)));
      sinSecreto = await admin.$queryRawUnsafe<Array<Record<string, unknown>>>("SELECT rolcanlogin, rolpassword IS NULL AS sin_clave FROM pg_authid WHERE rolname = 'inv_ia'");
      const enPrueba = new PrismaClient({ datasources: { db: { url: superusuario(BASE_PRUEBA) } } });
      await enPrueba.$executeRawUnsafe(`ALTER ROLE inv_ia WITH LOGIN PASSWORD '${CLAVE_IA}'`);
      await enPrueba.$disconnect();
      ia = new PrismaClient({ datasources: { db: { url: urlIa() } } });
      antesDelMigrador = await ia.$queryRawUnsafe("SELECT id FROM instrumento LIMIT 1").then(() => "leyó", (e: unknown) => String(e));
      dueno = new PrismaClient({ datasources: { db: { url: conBase("inv_dueno", CLAVE_DUENO, BASE_PRUEBA) } } });
      const r = ejecutarSql(ruta008("docker/migrador/privilegios.sql"), conBase("inv_dueno", CLAVE_DUENO, BASE_PRUEBA));
      if (r.status !== 0) throw new Error(`privilegios.sql con inv_ia: ${r.stderr}`);
    }, 120_000);

    afterAll(async () => {
      await ia?.$disconnect();
      await dueno?.$disconnect();
    });

    it("privilegios.sql pasó sin el rol, y el SQL del script lo crea NOLOGIN, sin clave e idempotente; recién creado no lee nada", () => {
      expect(privilegiosSinPrecios?.status, privilegiosSinPrecios?.stderr).toBe(0);
      for (const c of creaciones) expect(c.status, c.stderr).toBe(0);
      expect(sinSecreto).toEqual([{ rolcanlogin: false, sin_clave: true }]);
      expect(String(antesDelMigrador)).toMatch(/42501|permission denied/);
    });

    it("atributos: NOINHERIT, sin superusuario, sin crear bases ni roles, sin replicación ni BYPASSRLS, 2 conexiones y sus topes", async () => {
      const filas = await admin.$queryRawUnsafe<Array<Record<string, unknown>>>(
        "SELECT rolinherit, rolsuper, rolcreatedb, rolcreaterole, rolreplication, rolbypassrls, rolconnlimit FROM pg_roles WHERE rolname = 'inv_ia'",
      );
      expect(filas).toEqual([{ rolinherit: false, rolsuper: false, rolcreatedb: false, rolcreaterole: false, rolreplication: false, rolbypassrls: false, rolconnlimit: 2 }]);
      const ajustes = await admin.$queryRawUnsafe<Array<{ ajuste: string }>>("SELECT unnest(rolconfig) AS ajuste FROM pg_roles WHERE rolname = 'inv_ia' ORDER BY 1");
      expect(ajustes.map((a) => a.ajuste)).toEqual(["idle_in_transaction_session_timeout=30s", "log_error_verbosity=terse", "statement_timeout=60s"]);
    });

    it("el catálogo tiene exactamente los permisos de la lista, por columna; nada de tabla, secuencia, por defecto, TEMP ni CREATE", async () => {
      const columnas = await dueno.$queryRawUnsafe<Array<{ fila: string }>>(
        `SELECT c.relname || '.' || a.attname || ' ' || x.privilege_type AS fila
           FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid JOIN pg_namespace n ON n.oid = c.relnamespace,
                aclexplode(a.attacl) x
          WHERE n.nspname = 'public' AND x.grantee = 'inv_ia'::regrole ORDER BY 1`,
      );
      expect(columnas.map((f) => f.fila).sort()).toEqual(filasIa(PERMISOS_IA));
      const deTabla = await dueno.$queryRawUnsafe<Array<{ n: bigint }>>("SELECT count(*) AS n FROM pg_class c, aclexplode(c.relacl) x WHERE x.grantee = 'inv_ia'::regrole");
      expect(Number(deTabla[0]!.n)).toBe(0);
      const porDefecto = await dueno.$queryRawUnsafe<Array<{ n: bigint }>>("SELECT count(*) AS n FROM pg_default_acl d, aclexplode(d.defaclacl) x WHERE x.grantee = 'inv_ia'::regrole");
      expect(Number(porDefecto[0]!.n)).toBe(0);
      const base = await dueno.$queryRawUnsafe<Array<Record<string, boolean>>>(
        `SELECT has_database_privilege('inv_ia', current_database(), 'CONNECT') AS conecta,
                has_database_privilege('inv_ia', current_database(), 'CREATE') AS crea,
                has_database_privilege('inv_ia', current_database(), 'TEMP') AS temporal,
                has_schema_privilege('inv_ia', 'public', 'USAGE') AS usa,
                has_schema_privilege('inv_ia', 'public', 'CREATE') AS crea_en_esquema`,
      );
      expect(base).toEqual([{ conecta: true, crea: false, temporal: false, usa: true, crea_en_esquema: false }]);
    });

    it("los lectores de los armadores corren como inv_ia (control positivo); los de la página del plan, no", async () => {
      const hoy = new Date("2024-06-20T00:00:00Z");
      const resumen = await obtenerResumen(ia);
      expect(resumen.tablero.filas.length).toBeGreaterThan(0);
      await expect(obtenerEvolucion(ia, resumen)).resolves.toBeDefined();
      await expect(ultimaConciliacion(ia)).resolves.not.toBeUndefined();
      await expect(leerEntradas(ia, hoy)).resolves.toBeDefined();
      await expect(leerProximos(ia, hoy)).resolves.toBeDefined();
      await expect(ultimosCierres(ia, resumen.tablero.filas.map((f) => f.instrumentoId))).resolves.toBeDefined();
      await expect(leerVersiones(ia)).rejects.toThrow(/42501|permission denied/);
      await expect(leerReglas(ia, "version-ficticia")).rejects.toThrow(/42501|permission denied/);
    });

    it("la corrida diaria del servicio: exportarHechos arma las tres tareas como inv_ia (con los lectores acotados del plan)", async () => {
      // Hoy = la vigencia de la última versión sembrada arriba: así rige un plan y corren los lectores de sus reglas.
      const hoy = (await dueno.planVersion.findFirstOrThrow({ orderBy: { version: "desc" }, select: { vigenteDesde: true } })).vigenteDesde;
      const r = await exportarHechos(ia, hoy);
      const comoDueno = await exportarHechos(dueno, hoy);
      expect([...r.paquetes.map((p) => p.tipo), ...r.omitidos.map((o) => o.tipo)].sort()).toEqual(["DIARIO", "ESCENARIOS", "REGLAS"]);
      expect(r.omitidos.find((o) => o.tipo === "REGLAS")?.codigo).not.toBe("SIN_PLAN_VIGENTE");
      expect(r.paquetes.map((p) => p.hash)).toEqual(comoDueno.paquetes.map((p) => p.hash));
      expect(r.omitidos).toEqual(comoDueno.omitidos);
    });

    it("el registro corre como inv_ia: registra con la hora de la base, no repite; el último lo lee inv_app", async () => {
      const paquete = construirPaquete({ ...ENTRADAS_FICTICIAS.REGLAS(), avisos: ["ROLES_BASE_IA"] });
      const prompt = { version: "resumen-reglas-v1", hash: sha256Hex("prompt ficticio de roles-base") };
      const exito = { ok: true, puerta: "local", salidaCruda: "{}", modelo: "ornith:9b", modeloDigest: "digest-ficticio-roles", latenciaMs: 2311, tokensEntrada: 1931, tokensSalida: 287 } as const;
      const entrada = { paquete, prompt, opciones: { temperature: 0, seed: 42 }, validadorVersion: "validador-v1", estado: "PUBLICADO", exito, texto: "Resumen ficticio." } as const;
      const r = await registrarResumen(ia, entrada);
      await expect(registrarResumen(ia, entrada)).resolves.toMatchObject({ estado: "RECHAZADO", yaPublicado: true });
      expect(await yaPublicado(ia, { tipo: "REGLAS", fechaNegocio: paquete.hoy, hechosHash: paquete.hash, promptHash: prompt.hash, modeloDigest: exito.modeloDigest })).toBe(true);
      await expect(ultimoPublicado(ia, "REGLAS", paquete.hoy)).rejects.toThrow(/42501|permission denied/);
      expect((await ultimoPublicado(app, "REGLAS", paquete.hoy))?.id).toBe(r.id);
    });

    for (const sql of [
      'SELECT "crudo" FROM fila_fuente LIMIT 1',
      'SELECT "encargo" FROM certificacion_fondo LIMIT 1',
      'SELECT "email" FROM usuario LIMIT 1',
      'SELECT "detalle" FROM regla_plan LIMIT 1',
      'SELECT "accion", "cantidad" FROM regla_plan LIMIT 1',
      'SELECT "motivo" FROM plan_version LIMIT 1',
      // E8: de config_ia, ni el motivo ni el autor; y no escribe.
      'SELECT "motivo" FROM config_ia LIMIT 1',
      'SELECT "autorId" FROM config_ia LIMIT 1',
      "INSERT INTO config_ia (id) VALUES ('x')",
      // O5: inv_ia no lee ni escribe la tarifa de comisión.
      "SELECT version FROM tarifa_comision LIMIT 1",
      "INSERT INTO tarifa_comision (id) VALUES ('x')",
      'SELECT "precioValoracion" FROM certificacion_posicion LIMIT 1',
      "SELECT * FROM instrumento LIMIT 1",
      "UPDATE resumen_ia SET texto = 'x' WHERE false",
      "DELETE FROM resumen_ia WHERE false",
      "TRUNCATE resumen_ia",
      'INSERT INTO resumen_ia ("generadoEn") VALUES (now())',
      "INSERT INTO orden (id) VALUES ('x')",
      "SET ROLE inv_dueno",
      "CREATE TEMP TABLE ia_intrusa (x int)",
      "CREATE TABLE ia_intrusa (x int)",
    ]) {
      it(`inv_ia NO puede: ${sql}`, async () => {
        await negadoIa(sql);
      });
    }

    it("inv_ia NO puede saltarse la solo inserción con SET LOCAL inv.reversion (no tiene UPDATE ni DELETE)", async () => {
      await expect(ia.$transaction(async (tx) => {
        await tx.$executeRawUnsafe("SET LOCAL inv.reversion = 'on'");
        await tx.$executeRawUnsafe("DELETE FROM resumen_ia");
      })).rejects.toThrow(/42501|permission denied/);
    });

    it("inv_app lee resumen_ia y no escribe en ella", async () => {
      await expect(app.$queryRawUnsafe("SELECT count(*) FROM resumen_ia")).resolves.toBeDefined();
      for (const sql of ["INSERT INTO resumen_ia (id) VALUES ('x')", "UPDATE resumen_ia SET texto = 'x' WHERE false", "DELETE FROM resumen_ia WHERE false"]) {
        await expect(app.$executeRawUnsafe(sql), sql).rejects.toThrow(/42501|permission denied/);
      }
    });

    it("el guardián falla si inv_ia es miembro del dueño (de resumen_ia y de las tablas con disparadores que eximen al dueño)", async () => {
      const guardian = () => ejecutarSql(ruta008("scripts/verificar-esquema.sql"), conBase("inv_dueno", CLAVE_DUENO, BASE_PRUEBA));
      expect(guardian().status).toBe(0);
      await admin.$executeRawUnsafe("GRANT inv_dueno TO inv_ia");
      try {
        const r = guardian();
        expect(r.status).not.toBe(0);
        for (const t of ["resumen_ia", "precio_cierre", "decision"]) expect(r.stderr + r.stdout).toMatch(new RegExp(`rol con privilegios del dueño inv_ia en ${t}\\b`));
      } finally {
        await admin.$executeRawUnsafe("REVOKE inv_dueno FROM inv_ia");
      }
    });
  });

  // inv_alertas (el servicio de las alertas): con el SQL de crear-roles-prod.sh (NOLOGIN y sin clave hasta su secreto), los
  // permisos de privilegios.sql (lista única permisos-alertas.ts) y las escrituras reales: inserta alertas sin fechar ninguna,
  // no repite, no edita ni borra; inv_app inserta umbrales y vistas del dueño y nunca alertas. Se siembra a sí mismo.
  describe("inv_alertas: el rol del servicio de las alertas", () => {
    let alertas: PrismaClient;
    let dueno: PrismaClient;
    let sinSecreto: Array<Record<string, unknown>> = [];
    let antesDelMigrador: unknown = null;
    const creaciones: Array<ReturnType<typeof ejecutarSql>> = [];
    const urlAlertas = () => `${conBase("inv_alertas", CLAVE_ALERTAS, BASE_PRUEBA)}&connection_limit=1`;
    const negadoAl = async (sql: string) => {
      await expect(alertas.$executeRawUnsafe(sql), sql).rejects.toThrow(/42501|permission denied|must be owner/);
    };
    const alertaDe = (id: string, extra = "") =>
      `INSERT INTO alerta (id, dia, tipo, "instrumentoId", "reglaId", sentido, base, "motorVersion"${extra ? `, ${extra.split("=")[0]}` : ""}) VALUES ('${id}', (now() AT TIME ZONE 'UTC' - interval '5 hours')::date, 'NIVEL_CRUZADO', 'al-esp', 'al-regla', 'BAJO', 'CIERRE', 'alertas-v1'${extra ? `, ${extra.split("=")[1]}` : ""}) ON CONFLICT DO NOTHING`;

    beforeAll(async () => {
      const sqlRol = funcion(ruta008("scripts/crear-roles-prod.sh"), "sql_rol_alertas", { PATH: process.env.PATH });
      if (sqlRol.status !== 0) throw new Error(`sql_rol_alertas: ${sqlRol.stderr}`);
      const archivo = path.join(carpetaTemporal("rol-alertas"), "rol-alertas.sql");
      writeFileSync(archivo, sqlRol.stdout);
      for (let i = 0; i < 2; i += 1) creaciones.push(ejecutarSql(archivo, superusuario(BASE_PRUEBA)));
      sinSecreto = await admin.$queryRawUnsafe<Array<Record<string, unknown>>>("SELECT rolcanlogin, rolpassword IS NULL AS sin_clave FROM pg_authid WHERE rolname = 'inv_alertas'");
      const enPrueba = new PrismaClient({ datasources: { db: { url: superusuario(BASE_PRUEBA) } } });
      await enPrueba.$executeRawUnsafe(`ALTER ROLE inv_alertas WITH LOGIN PASSWORD '${CLAVE_ALERTAS}'`);
      await enPrueba.$disconnect();
      alertas = new PrismaClient({ datasources: { db: { url: urlAlertas() } } });
      antesDelMigrador = await alertas.$queryRawUnsafe("SELECT id FROM instrumento LIMIT 1").then(() => "leyó", (e: unknown) => String(e));
      dueno = new PrismaClient({ datasources: { db: { url: conBase("inv_dueno", CLAVE_DUENO, BASE_PRUEBA) } } });
      const r = ejecutarSql(ruta008("docker/migrador/privilegios.sql"), conBase("inv_dueno", CLAVE_DUENO, BASE_PRUEBA));
      if (r.status !== 0) throw new Error(`privilegios.sql con inv_alertas: ${r.stderr}`);
      await dueno.$executeRawUnsafe(`INSERT INTO usuario (id, email, rol) VALUES ('al-dueno', 'al-dueno@ejemplo.invalid', 'DUENO'), ('al-familia', 'al-familia@ejemplo.invalid', 'FAMILIA')`);
      await dueno.$executeRawUnsafe(`INSERT INTO instrumento (id, tipo, nemotecnico, nombre) VALUES ('al-esp', 'ACCION', 'FICTICIA-AL', 'Especie ficticia de alertas')`);
      await dueno.$executeRawUnsafe(`INSERT INTO plan_version (id, version, "vigenteDesde", motivo, "aprobadaPorId") VALUES ('al-plan', 970001, '2027-01-04', 'ficticio', 'al-dueno')`);
      await dueno.$executeRawUnsafe(`INSERT INTO regla_plan (id, "planVersionId", "instrumentoId", condicion, nivel, accion, detalle) VALUES ('al-regla', 'al-plan', 'al-esp', 'CIERRE_BAJO', 1100, 'NO_ACTUAR', 'ficticio')`);
    }, 120_000);

    afterAll(async () => {
      await alertas?.$disconnect();
      await dueno?.$disconnect();
    });

    it("el SQL del script lo crea NOLOGIN, sin clave e idempotente; recién creado no lee nada", () => {
      for (const c of creaciones) expect(c.status, c.stderr).toBe(0);
      expect(sinSecreto).toEqual([{ rolcanlogin: false, sin_clave: true }]);
      expect(String(antesDelMigrador)).toMatch(/42501|permission denied/);
    });

    it("atributos: NOINHERIT, sin superusuario, sin crear bases ni roles, sin replicación ni BYPASSRLS, 2 conexiones y sus topes", async () => {
      const filas = await admin.$queryRawUnsafe<Array<Record<string, unknown>>>(
        "SELECT rolinherit, rolsuper, rolcreatedb, rolcreaterole, rolreplication, rolbypassrls, rolconnlimit FROM pg_roles WHERE rolname = 'inv_alertas'",
      );
      expect(filas).toEqual([{ rolinherit: false, rolsuper: false, rolcreatedb: false, rolcreaterole: false, rolreplication: false, rolbypassrls: false, rolconnlimit: 2 }]);
      const ajustes = await admin.$queryRawUnsafe<Array<{ ajuste: string }>>("SELECT unnest(rolconfig) AS ajuste FROM pg_roles WHERE rolname = 'inv_alertas' ORDER BY 1");
      expect(ajustes.map((a) => a.ajuste)).toEqual(["idle_in_transaction_session_timeout=30s", "log_error_verbosity=terse", "statement_timeout=60s"]);
    });

    it("el catálogo tiene exactamente los permisos de la lista, por columna; nada de tabla, secuencia, por defecto, TEMP ni CREATE", async () => {
      const columnas = await dueno.$queryRawUnsafe<Array<{ fila: string }>>(
        `SELECT c.relname || '.' || a.attname || ' ' || x.privilege_type AS fila
           FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid JOIN pg_namespace n ON n.oid = c.relnamespace,
                aclexplode(a.attacl) x
          WHERE n.nspname = 'public' AND x.grantee = 'inv_alertas'::regrole ORDER BY 1`,
      );
      expect(columnas.map((f) => f.fila).sort()).toEqual(filasAlertas(PERMISOS_ALERTAS));
      const deTabla = await dueno.$queryRawUnsafe<Array<{ n: bigint }>>("SELECT count(*) AS n FROM pg_class c, aclexplode(c.relacl) x WHERE x.grantee = 'inv_alertas'::regrole");
      expect(Number(deTabla[0]!.n)).toBe(0);
      const porDefecto = await dueno.$queryRawUnsafe<Array<{ n: bigint }>>("SELECT count(*) AS n FROM pg_default_acl d, aclexplode(d.defaclacl) x WHERE x.grantee = 'inv_alertas'::regrole");
      expect(Number(porDefecto[0]!.n)).toBe(0);
      const base = await dueno.$queryRawUnsafe<Array<Record<string, boolean>>>(
        `SELECT has_database_privilege('inv_alertas', current_database(), 'CONNECT') AS conecta,
                has_database_privilege('inv_alertas', current_database(), 'CREATE') AS crea,
                has_database_privilege('inv_alertas', current_database(), 'TEMP') AS temporal,
                has_schema_privilege('inv_alertas', 'public', 'USAGE') AS usa,
                has_schema_privilege('inv_alertas', 'public', 'CREATE') AS crea_en_esquema`,
      );
      expect(base).toEqual([{ conecta: true, crea: false, temporal: false, usa: true, crea_en_esquema: false }]);
    });

    it("lee lo que necesita (control positivo) y no lee el motivo, la acción ni el correo", async () => {
      await expect(alertas.$queryRawUnsafe(`SELECT id, version, "alertaCercaPct" FROM umbral_version`)).resolves.toBeDefined();
      // Cambio de aislamiento (D-039, E3'): regla_plan es de solo inserción y otra prueba del archivo ya creó una fila; se mira solo la sembrada aquí.
      const sembrada = await alertas.$queryRawUnsafe<Array<{ id: string; condicion: string; nivel: { toString(): string } }>>(`SELECT id, condicion, nivel FROM regla_plan WHERE id = 'al-regla'`);
      expect(sembrada.map((f) => [f.id, f.condicion, f.nivel.toString()])).toEqual([["al-regla", "CIERRE_BAJO", "1100"]]);
      for (const sql of ["SELECT motivo FROM umbral_version", "SELECT accion FROM regla_plan", "SELECT email FROM usuario", "SELECT \"costoTotal\" FROM lote"]) {
        await expect(alertas.$queryRawUnsafe(sql), sql).rejects.toThrow(/42501|permission denied/);
      }
    });

    it("inserta una alerta con la hora de la base, no la repite y no puede fecharla", async () => {
      await expect(alertas.$executeRawUnsafe(alertaDe("al-1"))).resolves.toBe(1);
      await expect(alertas.$executeRawUnsafe(alertaDe("al-2"))).resolves.toBe(0);
      const filas = await dueno.$queryRawUnsafe<Array<{ cerca: boolean }>>(`SELECT abs(extract(epoch FROM now() - "detectadaEn")) < 60 AS cerca FROM alerta WHERE id = 'al-1'`);
      expect(filas).toEqual([{ cerca: true }]);
      await negadoAl(alertaDe("al-3", `"detectadaEn"='2020-01-01'`));
    });

    for (const sql of [
      "UPDATE alerta SET precio = 1",
      "DELETE FROM alerta",
      "TRUNCATE alerta",
      `INSERT INTO alerta_vista (id, "alertaId", "usuarioId") VALUES ('x', 'al-1', 'al-dueno')`,
      `INSERT INTO umbral_version (id) VALUES ('x')`,
      "UPDATE regla_plan SET nivel = 1",
      "SET ROLE inv_dueno",
      "CREATE TEMP TABLE al_intrusa (x int)",
      "CREATE TABLE al_intrusa (x int)",
    ]) {
      it(`inv_alertas NO puede: ${sql}`, async () => {
        await negadoAl(sql);
      });
    }

    it("inv_alertas NO puede saltarse la solo inserción con SET LOCAL inv.reversion (no tiene UPDATE ni DELETE)", async () => {
      await expect(alertas.$transaction(async (tx) => {
        await tx.$executeRawUnsafe("SET LOCAL inv.reversion = 'on'");
        await tx.$executeRawUnsafe("DELETE FROM alerta");
      })).rejects.toThrow(/42501|permission denied/);
    });

    it("inv_app lee las alertas, inserta umbrales y la vista del dueño (la familia no) y NUNCA una alerta", async () => {
      await expect(app.$queryRawUnsafe("SELECT count(*) FROM alerta")).resolves.toBeDefined();
      const umbral = (extra = "") =>
        `INSERT INTO umbral_version (id, version, "alertaCercaPct", "alertaCercaActiva", "alertaNivelCruzadoActiva", "alertaMovimientoPct", "alertaMovimientoActiva", "alertaCaidaPct", "alertaCaidaActiva", "alertaDatoViejoMin", "alertaDatoViejoActiva", "alertaExDiasHabiles", "alertaExActiva", motivo, "autorId"${extra ? ", \"creadaEn\"" : ""}) VALUES ('al-u1', 1, 3, true, true, 3, true, 2, true, 30, true, 3, true, 'ficticio', 'al-dueno'${extra ? ", now()" : ""})`;
      await expect(app.$executeRawUnsafe(umbral())).resolves.toBe(1);
      await expect(app.$executeRawUnsafe(umbral("con instante"))).rejects.toThrow(/42501|permission denied/);
      await expect(app.$executeRawUnsafe(`INSERT INTO alerta_vista (id, "alertaId", "usuarioId") VALUES ('al-v1', 'al-1', 'al-dueno')`)).resolves.toBe(1);
      await expect(app.$executeRawUnsafe(`INSERT INTO alerta_vista (id, "alertaId", "usuarioId") VALUES ('al-v2', 'al-1', 'al-familia')`)).rejects.toThrow(/dueño/);
      await expect(app.$executeRawUnsafe(`INSERT INTO alerta_vista (id, "alertaId", "usuarioId", "vistaEn") VALUES ('al-v3', 'al-1', 'al-dueno', now())`)).rejects.toThrow(/42501|permission denied/);
      for (const sql of [alertaDe("al-9"), "UPDATE alerta SET precio = 1", "DELETE FROM alerta", "UPDATE alerta_vista SET \"usuarioId\" = 'al-familia'"]) {
        await expect(app.$executeRawUnsafe(sql), sql).rejects.toThrow(/42501|permission denied/);
      }
    });

    it("el guardián falla si inv_alertas es miembro del dueño de las tablas de las alertas", async () => {
      const guardian = () => ejecutarSql(ruta008("scripts/verificar-esquema.sql"), conBase("inv_dueno", CLAVE_DUENO, BASE_PRUEBA));
      expect(guardian().status).toBe(0);
      await admin.$executeRawUnsafe("GRANT inv_dueno TO inv_alertas");
      try {
        const r = guardian();
        expect(r.status).not.toBe(0);
        for (const t of ["umbral_version", "alerta", "alerta_vista"]) expect(r.stderr + r.stdout).toMatch(new RegExp(`rol con privilegios del dueño inv_alertas en ${t}\\b`));
      } finally {
        await admin.$executeRawUnsafe("REVOKE inv_dueno FROM inv_alertas");
      }
    });
  });

  it("el guardián del esquema pasa en la base recién migrada (definiciones exactas de PostgreSQL 16)", () => {
    const r = ejecutarSql(ruta008("scripts/verificar-esquema.sql"), conBase("inv_dueno", CLAVE_DUENO, BASE_PRUEBA));
    expect(r.status, r.stderr).toBe(0);
  });

  it("el guardián falla si un CHECK cambia de definición o un disparador queda deshabilitado", async () => {
    const dueno = new PrismaClient({ datasources: { db: { url: conBase("inv_dueno", CLAVE_DUENO, BASE_PRUEBA) } } });
    await dueno.$executeRawUnsafe('ALTER TABLE "orden" DROP CONSTRAINT "orden_montos_chk"');
    await dueno.$executeRawUnsafe('ALTER TABLE "orden" ADD CONSTRAINT "orden_montos_chk" CHECK (true)');
    await dueno.$executeRawUnsafe('ALTER TABLE "dividendo" DISABLE TRIGGER "dividendo_solo_insercion"');
    const r = ejecutarSql(ruta008("scripts/verificar-esquema.sql"), conBase("inv_dueno", CLAVE_DUENO, BASE_PRUEBA));
    expect(r.status).not.toBe(0);
    expect(r.stderr + r.stdout).toMatch(/orden_montos_chk/);
    expect(r.stderr + r.stdout).toMatch(/dividendo_solo_insercion/);
    await dueno.$disconnect();
  });

  // La exención de los disparadores de integridad de precios es «tener los privilegios del dueño de la tabla»: si
  // inv_precios o inv_app fueran miembros de inv_dueno, quedarían eximidos (o, con SET ROLE, serían el dueño).
  // También en las tablas de los instantes del plan y del diario (migración *_instantes_base): con SET ROLE inv_dueno,
  // inv_app fijaría el instante (security-reviewer, MEDIO).
  it("el guardián falla si inv_precios o inv_app es miembro del dueño de las tablas de precios o de los instantes", async () => {
    const guardian = () => ejecutarSql(ruta008("scripts/verificar-esquema.sql"), conBase("inv_dueno", CLAVE_DUENO, BASE_PRUEBA));
    const tablas = ["precio_cierre", "valor_unidad_fondo", "plan_version", "decision", "enlace_decision_orden"];
    for (const rol of ["inv_precios", "inv_app"]) {
      const avisos = tablas.map((t) => new RegExp(`rol con privilegios del dueño ${rol} en ${t}\\b`));
      const antes = guardian();
      for (const aviso of avisos) expect(antes.stderr + antes.stdout).not.toMatch(aviso);
      await admin.$executeRawUnsafe(`GRANT inv_dueno TO ${rol}`);
      try {
        const r = guardian();
        expect(r.status).not.toBe(0);
        for (const aviso of avisos) expect(r.stderr + r.stdout).toMatch(aviso);
      } finally {
        await admin.$executeRawUnsafe(`REVOKE inv_dueno FROM ${rol}`);
      }
    }
  });

  it("el guardián del esquema falla si falta un disparador escrito a mano", async () => {
    const dueno = new PrismaClient({ datasources: { db: { url: conBase("inv_dueno", CLAVE_DUENO, BASE_PRUEBA) } } });
    await dueno.$executeRawUnsafe('DROP TRIGGER "orden_solo_insercion" ON "orden"');
    const r = ejecutarSql(ruta008("scripts/verificar-esquema.sql"), conBase("inv_dueno", CLAVE_DUENO, BASE_PRUEBA));
    expect(r.status).not.toBe(0);
    expect(r.stderr + r.stdout).toMatch(/orden_solo_insercion/);
    await dueno.$disconnect();
  });

  // inv_lectura (D-038, el rol de lectura del Líder): con el SQL de crear-roles-prod.sh (NOLOGIN, sin clave, miembro de nada) y los permisos de
  // privilegios.sql. Solo CI, como las demás; la ejecución real en local, con ROLLBACK, es tests/integracion/roles-lectura-local.test.ts.
  describe("inv_lectura: el rol de lectura del Líder", () => {
    const creaciones: Array<ReturnType<typeof ejecutarSql>> = [];
    const privilegios: Array<ReturnType<typeof ejecutarSql>> = [];
    let lectura: PrismaClient;
    let dueno: PrismaClient;

    beforeAll(async () => {
      const sqlRol = funcion(ruta008("scripts/crear-roles-prod.sh"), "sql_rol_lectura", { PATH: process.env.PATH });
      if (sqlRol.status !== 0) throw new Error(`sql_rol_lectura: ${sqlRol.stderr}`);
      const archivo = path.join(carpetaTemporal("rol-lectura"), "rol-lectura.sql");
      writeFileSync(archivo, sqlRol.stdout);
      for (let i = 0; i < 2; i += 1) creaciones.push(ejecutarSql(archivo, superusuario(BASE_PRUEBA)));
      for (let i = 0; i < 2; i += 1) privilegios.push(ejecutarSql(ruta008("docker/migrador/privilegios.sql"), conBase("inv_dueno", CLAVE_DUENO, BASE_PRUEBA)));
      dueno = new PrismaClient({ datasources: { db: { url: conBase("inv_dueno", CLAVE_DUENO, BASE_PRUEBA) } } });
      // Superusuario, no inv_dueno: inv_dueno no es miembro de inv_lectura (el script quita las membresías en los dos sentidos), así que su SET ROLE daría 42501
      // («permission denied to set role») fuera del SAVEPOINT. El superusuario sí puede hacer SET ROLE, y su REVOKE/GRANT sobre el esquema se aplica como si lo hiciera el dueño.
      lectura = new PrismaClient({ datasources: { db: { url: `${superusuario(BASE_PRUEBA)}&connection_limit=1` } } });
    }, 120_000);

    afterAll(async () => {
      await lectura?.$disconnect();
      await dueno?.$disconnect();
    });

    it("la función del script se ejecuta dos veces y privilegios.sql dos veces, sin error", () => {
      for (const c of [...creaciones, ...privilegios]) expect(c.status, c.stderr).toBe(0);
    });

    it("los siete atributos en false y sin clave", async () => {
      const filas = await admin.$queryRawUnsafe<Array<Record<string, boolean>>>(
        "SELECT rolcanlogin, rolsuper, rolcreatedb, rolcreaterole, rolreplication, rolbypassrls, rolinherit FROM pg_roles WHERE rolname = 'inv_lectura'",
      );
      expect(filas).toEqual([{ rolcanlogin: false, rolsuper: false, rolcreatedb: false, rolcreaterole: false, rolreplication: false, rolbypassrls: false, rolinherit: false }]);
      const clave = await admin.$queryRawUnsafe<Array<{ sin_clave: boolean }>>("SELECT rolpassword IS NULL AS sin_clave FROM pg_authid WHERE rolname = 'inv_lectura'");
      expect(clave).toEqual([{ sin_clave: true }]);
    });

    it("cero filas en pg_auth_members, en los dos sentidos", async () => {
      const filas = await admin.$queryRawUnsafe<Array<{ n: bigint }>>(
        "SELECT count(*) AS n FROM pg_auth_members WHERE member = 'inv_lectura'::regrole OR roleid = 'inv_lectura'::regrole",
      );
      expect(Number(filas[0]!.n)).toBe(0);
    });

    // La base de CI es una PostgreSQL 16 nueva (PUBLIC con USAGE de partida) y crear-roles-prod.sql ya corrió aquí; aun así, la precondición se fija DENTRO de una
    // transacción que se deshace (superusuario, que actúa como el dueño del esquema), con PUBLIC con USAGE o sin él, ejecutando la línea literal del archivo.
    it.each(["base-nueva", "base-reiniciada"] as const)("con SET ROLE inv_lectura: un SELECT real funciona; INSERT y un SELECT de orden dan 42501 · PUBLIC: %s", async (estado) => {
      class Deshacer extends Error {}
      const resultados: Array<string | null> = [];
      const intentar = async (tx: Pick<PrismaClient, "$executeRawUnsafe" | "$queryRawUnsafe">, sql: string): Promise<string | null> => {
        await tx.$executeRawUnsafe("SAVEPOINT intento");
        try {
          await tx.$queryRawUnsafe(sql);
          await tx.$executeRawUnsafe("RELEASE SAVEPOINT intento");
          return null;
        } catch (e) {
          await tx.$executeRawUnsafe("ROLLBACK TO SAVEPOINT intento");
          return String((e as { meta?: { code?: string } }).meta?.code ?? e);
        }
      };
      await lectura
        .$transaction(async (tx) => {
          await precondicionPublic(tx, estado);
          await tx.$executeRawUnsafe("SET LOCAL ROLE inv_lectura");
          resultados.push(await intentar(tx, 'SELECT numero, "creadaEn" FROM public.simulacion_guardada LIMIT 1'));
          resultados.push(await intentar(tx, "INSERT INTO public.simulacion_guardada (id) VALUES ('x') RETURNING id"));
          resultados.push(await intentar(tx, "SELECT * FROM public.orden"));
          throw new Deshacer();
        })
        .catch((e: unknown) => {
          if (!(e instanceof Deshacer)) throw e;
        });
      expect(resultados).toEqual([null, "42501", "42501"]);
    });
  });

  // inv_respaldo (E3b-12, el respaldo diario; M2 de E3b): con el SQL de crear-roles-prod.sh (NOLOGIN) y, después, el LOGIN con su clave, como hace la entrada de psql. Lee
  // por GRANT EXPLÍCITOS (USAGE de public, SELECT de todas las tablas y secuencias de public, y los privilegios por defecto de inv_dueno para lo que se cree después), sin
  // NINGUNA membresía (ni pg_read_all_data), nunca lee pg_authid y no escribe nada. Aquí corren los roles de verdad (CI o INV_ROLES_PG_REAL=1); el
  // `pg_dump -Fc` como inv_respaldo (rc 0) no se prueba en este archivo: va en el guion de la efímera de E3b-12 (necesita el cliente pg_dump de la versión del servidor).
  describe("inv_respaldo: el rol del respaldo diario", () => {
    const creaciones: Array<ReturnType<typeof ejecutarSql>> = [];
    let respaldo: PrismaClient;
    let dueno: PrismaClient;
    const negadoAl = async (sql: string) => {
      await expect(respaldo.$executeRawUnsafe(sql), sql).rejects.toThrow(/42501|permission denied|must be owner/);
    };
    // Cliente superusuario sobre BASE_PRUEBA, solo para las mutaciones de abajo (cada una dentro de una transacción que siempre se deshace).
    let superBase: PrismaClient;
    class Deshacer extends Error {}

    // Los tres chequeos: el mismo texto corre limpio (desde dueno) y bajo su mutación (desde la transacción). BASE_PRUEBA es la base a la que están conectados los dos clientes.
    const SQL_CONNECT_UNICO = `SELECT CASE WHEN a.grantee = 0::oid THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee) END AS grantee, a.privilege_type AS privilegio, a.is_grantable AS grantable
      FROM pg_database d, aclexplode(d.datacl) a
      WHERE d.datname = current_database() AND (a.grantee = 0::oid OR a.grantee = 'inv_respaldo'::regrole)
      ORDER BY 1, 2`;
    const SQL_CREATE = "SELECT has_database_privilege('inv_respaldo', current_database(), 'CREATE') AS crea_base, has_schema_privilege('inv_respaldo', 'public', 'CREATE') AS crea_en_public";
    const SQL_CATALOGOS = `SELECT
      (SELECT count(*)::int FROM pg_class c, aclexplode(c.relacl) a WHERE a.grantee = 'inv_respaldo'::regrole) AS relaciones,
      (SELECT count(*)::int FROM pg_attribute t, aclexplode(t.attacl) a WHERE a.grantee = 'inv_respaldo'::regrole) AS columnas,
      (SELECT count(*)::int FROM pg_proc p, aclexplode(p.proacl) a WHERE a.grantee = 'inv_respaldo'::regrole) AS funciones,
      (SELECT count(*)::int FROM pg_namespace n, aclexplode(n.nspacl) a WHERE a.grantee = 'inv_respaldo'::regrole) AS esquemas,
      (SELECT count(*)::int FROM pg_default_acl d, aclexplode(d.defaclacl) a WHERE a.grantee = 'inv_respaldo'::regrole) AS por_defecto`;
    const SQL_CONTEXTO = "SELECT current_database() AS base";
    const CONNECT_LIMPIO = [{ grantee: "inv_respaldo", privilegio: "CONNECT", grantable: false }];
    const CREATE_LIMPIO = [{ crea_base: false, crea_en_public: false }];
    // Relaciones: las tablas, particiones y secuencias de public (el esquema no tiene vistas), cada una con SELECT; ningún permiso de columna ni de función; 1 esquema (public,
    // USAGE) y 2 privilegios por defecto (SELECT en tablas y en secuencias, de inv_dueno en public). `relaciones` se mide en cada corrida: lo que crea el migrador cambia.
    const SQL_RELACIONES_DE_PUBLIC = "SELECT count(*)::int AS n FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relkind IN ('r', 'p', 'S')";
    const catalogosLimpios = async () => [{ relaciones: (await dueno.$queryRawUnsafe<Array<{ n: number }>>(SQL_RELACIONES_DE_PUBLIC))[0]!.n, columnas: 0, funciones: 0, esquemas: 1, por_defecto: 2 }];

    beforeAll(async () => {
      const sqlRol = funcion(ruta008("scripts/crear-roles-prod.sh"), "sql_rol_respaldo", { PATH: process.env.PATH });
      if (sqlRol.status !== 0) throw new Error(`sql_rol_respaldo: ${sqlRol.stderr}`);
      const archivo = path.join(carpetaTemporal("rol-respaldo"), "rol-respaldo.sql");
      writeFileSync(archivo, sqlRol.stdout);
      for (let i = 0; i < 2; i += 1) creaciones.push(ejecutarSql(archivo, superusuario(BASE_PRUEBA)));
      const enPrueba = new PrismaClient({ datasources: { db: { url: superusuario(BASE_PRUEBA) } } });
      await enPrueba.$executeRawUnsafe(`ALTER ROLE inv_respaldo WITH LOGIN PASSWORD '${CLAVE_RESPALDO}'`);
      await enPrueba.$disconnect();
      dueno = new PrismaClient({ datasources: { db: { url: conBase("inv_dueno", CLAVE_DUENO, BASE_PRUEBA) } } });
      respaldo = new PrismaClient({ datasources: { db: { url: `${conBase("inv_respaldo", CLAVE_RESPALDO, BASE_PRUEBA)}&connection_limit=1` } } });
      superBase = new PrismaClient({ datasources: { db: { url: `${superusuario(BASE_PRUEBA)}&connection_limit=1` } } });
    }, 120_000);

    afterAll(async () => {
      await superBase?.$disconnect();
      await respaldo?.$disconnect();
      await dueno?.$disconnect();
    });

    it("la función del script se ejecuta dos veces sin error", () => {
      for (const c of creaciones) expect(c.status, c.stderr).toBe(0);
    });

    it("atributos: con LOGIN y clave, INHERIT, sin superusuario, sin crear bases ni roles, sin replicación ni BYPASSRLS, 2 conexiones y sin parámetros propios", async () => {
      const filas = await admin.$queryRawUnsafe<Array<Record<string, unknown>>>(
        "SELECT rolcanlogin, rolinherit, rolsuper, rolcreatedb, rolcreaterole, rolreplication, rolbypassrls, rolconnlimit, rolconfig IS NULL AS sin_ajustes FROM pg_roles WHERE rolname = 'inv_respaldo'",
      );
      expect(filas).toEqual([
        { rolcanlogin: true, rolinherit: true, rolsuper: false, rolcreatedb: false, rolcreaterole: false, rolreplication: false, rolbypassrls: false, rolconnlimit: 2, sin_ajustes: true },
      ]);
      const clave = await admin.$queryRawUnsafe<Array<{ con_clave: boolean }>>("SELECT rolpassword IS NOT NULL AS con_clave FROM pg_authid WHERE rolname = 'inv_respaldo'");
      expect(clave).toEqual([{ con_clave: true }]);
      const ajustes = await admin.$queryRawUnsafe<Array<{ n: bigint }>>("SELECT count(*) AS n FROM pg_db_role_setting WHERE setrole = 'inv_respaldo'::regrole");
      expect(Number(ajustes[0]!.n)).toBe(0);
    });

    // M2: ninguna membresía, en los dos sentidos, y no hereda pg_read_all_data.
    it("pg_auth_members: cero filas de inv_respaldo, ni como miembro ni como rol, y pg_has_role de pg_read_all_data da false", async () => {
      const filas = await admin.$queryRawUnsafe<Array<{ n: bigint }>>(
        "SELECT count(*) AS n FROM pg_auth_members WHERE member = 'inv_respaldo'::regrole OR roleid = 'inv_respaldo'::regrole",
      );
      expect(Number(filas[0]!.n)).toBe(0);
      const hereda = await admin.$queryRawUnsafe<Array<{ hereda: boolean }>>("SELECT pg_has_role('inv_respaldo', 'pg_read_all_data', 'USAGE') AS hereda");
      expect(hereda).toEqual([{ hereda: false }]);
    });

    it("en la base solo tiene CONNECT, sin opción de re-conceder; no crea nada ni en la base ni en public", async () => {
      // Las tres lecturas van desde dueno (conectado a BASE_PRUEBA): admin está en otra base y vería otro datacl y otros catálogos.
      const contexto = await dueno.$queryRawUnsafe<Array<{ base: string }>>(SQL_CONTEXTO);
      expect(contexto).toEqual([{ base: BASE_PRUEBA }]);
      const acl = await dueno.$queryRawUnsafe<Array<{ grantee: string; privilegio: string; grantable: boolean }>>(SQL_CONNECT_UNICO);
      expect(acl).toEqual(CONNECT_LIMPIO);
      const crea = await dueno.$queryRawUnsafe<Array<Record<string, boolean>>>(SQL_CREATE);
      expect(crea).toEqual(CREATE_LIMPIO);
    });

    it("solo los permisos de su diseño: SELECT en las relaciones de public, 0 en columnas y funciones, 1 esquema (USAGE) y 2 privilegios por defecto", async () => {
      // Los catálogos son de cada base: se leen desde dueno (BASE_PRUEBA), no desde admin.
      const contexto = await dueno.$queryRawUnsafe<Array<{ base: string }>>(SQL_CONTEXTO);
      expect(contexto).toEqual([{ base: BASE_PRUEBA }]);
      const filas = await dueno.$queryRawUnsafe<Array<Record<string, number>>>(SQL_CATALOGOS);
      const esperado = await catalogosLimpios();
      expect(esperado[0]!.relaciones, "precondición: public tiene relaciones").toBeGreaterThan(1);
      expect(filas).toEqual(esperado);
      // Cada relación r/p/S de public: exactamente SELECT, sin GRANT OPTION.
      const distintas = await dueno.$queryRawUnsafe<Array<{ n: number }>>(
        `SELECT count(*)::int AS n FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'p', 'S')
         AND (SELECT array_agg(a.privilege_type ORDER BY a.privilege_type) FROM aclexplode(c.relacl) a WHERE a.grantee = 'inv_respaldo'::regrole) IS DISTINCT FROM ARRAY['SELECT']::text[]`,
      );
      expect(distintas).toEqual([{ n: 0 }]);
    });

    it("con su clave: lee las tablas del dueño por sus GRANT, y también una que cree inv_dueno DESPUÉS (privilegios por defecto)", async () => {
      await expect(respaldo.$queryRawUnsafe("SELECT count(*) FROM orden")).resolves.toBeDefined();
      await expect(respaldo.$queryRawUnsafe("SELECT count(*) FROM usuario")).resolves.toBeDefined();
      await dueno.$executeRawUnsafe("CREATE TABLE respaldo_posterior_ficticia (id serial)");
      try {
        await expect(respaldo.$queryRawUnsafe("SELECT count(*) FROM respaldo_posterior_ficticia")).resolves.toBeDefined();
        await expect(respaldo.$queryRawUnsafe("SELECT last_value FROM respaldo_posterior_ficticia_id_seq")).resolves.toBeDefined();
      } finally {
        await dueno.$executeRawUnsafe("DROP TABLE respaldo_posterior_ficticia");
      }
    });

    it("no lee pg_authid (42501), ni entera ni una columna", async () => {
      await negadoAl("SELECT 1 FROM pg_catalog.pg_authid LIMIT 1");
      await negadoAl("SELECT rolpassword FROM pg_catalog.pg_authid LIMIT 1");
      const lee = await admin.$queryRawUnsafe<Array<{ lee: boolean }>>("SELECT has_table_privilege('inv_respaldo', 'pg_catalog.pg_authid', 'SELECT') AS lee");
      expect(lee).toEqual([{ lee: false }]);
    });

    // El migrador (privilegios.sql) corre en cada despliegue como inv_dueno: no debe quitarle nada a inv_respaldo (su REVOKE ALL ON ALL TABLES nombra a los demás roles, no a este).
    it("privilegios.sql, corrido otra vez, no le quita ni le da nada a inv_respaldo: mismos permisos y misma lectura", async () => {
      const foto = async () => ({
        catalogos: await dueno.$queryRawUnsafe<Array<Record<string, number>>>(SQL_CATALOGOS),
        relaciones: await dueno.$queryRawUnsafe(
          `SELECT c.relname, a.privilege_type FROM pg_class c, aclexplode(c.relacl) a WHERE c.relnamespace = 'public'::regnamespace AND a.grantee = 'inv_respaldo'::regrole ORDER BY 1, 2`,
        ),
        esquema: await dueno.$queryRawUnsafe(`SELECT a.privilege_type FROM pg_namespace n, aclexplode(n.nspacl) a WHERE n.nspname = 'public' AND a.grantee = 'inv_respaldo'::regrole`),
      });
      const antes = await foto();
      const r = ejecutarSql(ruta008("docker/migrador/privilegios.sql"), conBase("inv_dueno", CLAVE_DUENO, BASE_PRUEBA));
      expect(r.status, r.stderr).toBe(0);
      expect(await foto()).toEqual(antes);
      expect(antes.catalogos).toEqual(await catalogosLimpios());
      await expect(respaldo.$queryRawUnsafe("SELECT count(*) FROM orden")).resolves.toBeDefined();
      await negadoAl("SELECT 1 FROM pg_catalog.pg_authid LIMIT 1");
    });

    it("no escribe ni crea ni cambia estructura (42501) y no puede pasar a pg_read_all_data con SET ROLE", async () => {
      for (const sql of [
        "INSERT INTO usuario (id) SELECT 'x' WHERE false",
        "UPDATE usuario SET activo = activo WHERE false",
        "DELETE FROM usuario WHERE false",
        "TRUNCATE orden",
        "CREATE TABLE intruso_respaldo (id int)",
        "CREATE SCHEMA intruso_respaldo",
        "ALTER TABLE orden DISABLE TRIGGER ALL",
        "SET ROLE pg_read_all_data",
      ]) {
        await negadoAl(sql);
      }
    });

    // Mutaciones de los tres chequeos (condición del Líder): cada una en su transacción, que siempre se deshace con Deshacer. Cualquier otro error deja el it en rojo.
    it("mutación a: GRANT CONNECT sobre la base a PUBLIC, y el chequeo del CONNECT único lo ve", async () => {
      let contexto: Array<{ base: string }> = [];
      let chequeo: Array<{ grantee: string; privilegio: string; grantable: boolean }> = [];
      await expect(
        superBase.$transaction(async (tx) => {
          contexto = await tx.$queryRawUnsafe<Array<{ base: string }>>(SQL_CONTEXTO);
          await tx.$executeRawUnsafe(`GRANT CONNECT ON DATABASE ${BASE_PRUEBA} TO PUBLIC`);
          chequeo = await tx.$queryRawUnsafe<Array<{ grantee: string; privilegio: string; grantable: boolean }>>(SQL_CONNECT_UNICO);
          throw new Deshacer();
        }),
      ).rejects.toBeInstanceOf(Deshacer);
      expect(contexto).toEqual([{ base: BASE_PRUEBA }]);
      expect(chequeo).not.toEqual(CONNECT_LIMPIO);
      expect(chequeo).toContainEqual({ grantee: "PUBLIC", privilegio: "CONNECT", grantable: false });
    });

    it("mutación b: GRANT CREATE sobre la base y sobre public a inv_respaldo, y el chequeo del CREATE lo ve", async () => {
      let contexto: Array<{ base: string }> = [];
      let chequeo: Array<Record<string, boolean>> = [];
      await expect(
        superBase.$transaction(async (tx) => {
          contexto = await tx.$queryRawUnsafe<Array<{ base: string }>>(SQL_CONTEXTO);
          await tx.$executeRawUnsafe(`GRANT CREATE ON DATABASE ${BASE_PRUEBA} TO inv_respaldo`);
          await tx.$executeRawUnsafe("GRANT CREATE ON SCHEMA public TO inv_respaldo");
          chequeo = await tx.$queryRawUnsafe<Array<Record<string, boolean>>>(SQL_CREATE);
          throw new Deshacer();
        }),
      ).rejects.toBeInstanceOf(Deshacer);
      expect(contexto).toEqual([{ base: BASE_PRUEBA }]);
      expect(chequeo).toEqual([{ crea_base: true, crea_en_public: true }]);
    });

    it("mutación c: un permiso más de inv_respaldo sobre una tabla, una columna, una función, un esquema y los privilegios por defecto, y cada uno de los cinco conteos sube exactamente 1 sobre la línea base", async () => {
      let contexto: Array<{ base: string }> = [];
      let base: Array<Record<string, number>> = [];
      let chequeo: Array<Record<string, number>> = [];
      await expect(
        superBase.$transaction(async (tx) => {
          contexto = await tx.$queryRawUnsafe<Array<{ base: string }>>(SQL_CONTEXTO);
          // La línea base, medida aquí mismo y ANTES de mutar (en la misma transacción): la mutación se compara contra ella, no contra constantes.
          base = await tx.$queryRawUnsafe<Array<Record<string, number>>>(SQL_CATALOGOS);
          await tx.$executeRawUnsafe("CREATE SCHEMA rb_mut_esquema");
          await tx.$executeRawUnsafe("CREATE TABLE rb_mut_esquema.rb_mut_tabla (x int)");
          await tx.$executeRawUnsafe("CREATE FUNCTION rb_mut_esquema.rb_mut_funcion() RETURNS int LANGUAGE sql AS 'SELECT 1'");
          await tx.$executeRawUnsafe("GRANT SELECT ON rb_mut_esquema.rb_mut_tabla TO inv_respaldo");
          await tx.$executeRawUnsafe("GRANT SELECT (x) ON rb_mut_esquema.rb_mut_tabla TO inv_respaldo");
          await tx.$executeRawUnsafe("GRANT EXECUTE ON FUNCTION rb_mut_esquema.rb_mut_funcion() TO inv_respaldo");
          await tx.$executeRawUnsafe("GRANT USAGE ON SCHEMA rb_mut_esquema TO inv_respaldo");
          await tx.$executeRawUnsafe("ALTER DEFAULT PRIVILEGES IN SCHEMA rb_mut_esquema GRANT SELECT ON TABLES TO inv_respaldo");
          chequeo = await tx.$queryRawUnsafe<Array<Record<string, number>>>(SQL_CATALOGOS);
          throw new Deshacer();
        }),
      ).rejects.toBeInstanceOf(Deshacer);
      expect(contexto).toEqual([{ base: BASE_PRUEBA }]);
      // Control: la línea base es la limpia (relaciones = las de public, 0 columnas, 0 funciones, 1 esquema, 2 por defecto); si no lo fuera, el «+1» no probaría nada.
      expect(base).toEqual(await catalogosLimpios());
      expect(chequeo).toHaveLength(1);
      const antes = base[0]!;
      expect(chequeo[0]).toEqual({
        relaciones: antes.relaciones! + 1,
        columnas: antes.columnas! + 1,
        funciones: antes.funciones! + 1,
        esquemas: antes.esquemas! + 1,
        por_defecto: antes.por_defecto! + 1,
      });
    });

    it("después de las mutaciones: los tres chequeos vuelven a dar los valores limpios (las transacciones no dejaron nada)", async () => {
      const contexto = await dueno.$queryRawUnsafe<Array<{ base: string }>>(SQL_CONTEXTO);
      expect(contexto).toEqual([{ base: BASE_PRUEBA }]);
      expect(await dueno.$queryRawUnsafe(SQL_CONNECT_UNICO)).toEqual(CONNECT_LIMPIO);
      expect(await dueno.$queryRawUnsafe(SQL_CREATE)).toEqual(CREATE_LIMPIO);
      expect(await dueno.$queryRawUnsafe(SQL_CATALOGOS)).toEqual(await catalogosLimpios());
    });
  });
});

describe("roles de producción · fuera de CI", () => {
  it.skipIf(EN_CI)("se salta en el Mac a propósito: la verificación local se hace en el proyecto inv-008-prueba", () => {
    expect(EN_CI).toBe(false);
  });
});
