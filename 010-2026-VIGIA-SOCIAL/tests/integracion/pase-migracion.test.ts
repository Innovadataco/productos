/**
 * El despliegue sin parar: primero la web nueva, que ya manda el pase y la base anterior lo ignora; después la 0059, y
 * las mismas sesiones siguen. Las migraciones REALES en una base aparte. Datos inventados.
 */
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { leerAhora } from "@/ahora/leer-ahora";
import { crearAlmacenWebBase } from "@/conexion-x/almacen-web-base";
import { AJUSTES_CONEXION } from "@/conexion-x/tipos";
import { conSesion, conSesionSinRenovar } from "@/db/con-sesion";
import { LIMITES_DE_CONEXION } from "@/db/prisma";
import { cerrarSesion, elegirCliente, sigueEnLaSesion, validarSesion } from "@/db/sesion";
import { huellaDeToken, nuevoToken } from "@/sesion/token";
import { AGUA, PUENTE } from "../unit/ahora/apoyo";
import { intento } from "../unit/conexion-x/apoyo/escenario";
import { AHORA, ENTORNO, hace, ponerFuente, ponerJson, sembrarMencion } from "./apoyo/ahora";
import { altaDePersona } from "./apoyo/analisis";
import { urlDe } from "./apoyo/conexiones";
import { USUARIO } from "./apoyo/gasto";
import { type BaseAparte, crearBaseAparte } from "./apoyo/migraciones";
import { sembrarSesion } from "./apoyo/sesiones";

const PLAZO_MS = 180_000;
const uuidDe = (digito: string): string => [8, 4, 4, 4, 12].map((largo) => digito.repeat(largo)).join("-");
const CLIENTE = uuidDe("c");
/** El autor de los parámetros que siembra el apoyo. */
const PERSONA = USUARIO;
/** Con la 0061, que solo agrega una función: sin ella el almacén de hoy no toma el candado de la conexión con X. */
const ANTERIORES = /^00([0-4]\d|5[0-8]|61)_/;
const LA_DEL_PASE = /^0059_/;

let base: BaseAparte;
let web: PrismaClient;

/**
 * `privilegios.sql` va con la última migración y aquí se llega hasta la 0059: se saltan los permisos que solo nombran
 * funciones posteriores. Uno que mezcle de antes y de después falla, para que se vea.
 */
function privilegiosDeEstaEpoca(): string {
  const migraciones = readdirSync("prisma/migrations").filter((m) => ANTERIORES.test(m) || LA_DEL_PASE.test(m));
  const creadas = migraciones.map((m) => readFileSync(join("prisma/migrations", m, "migration.sql"), "utf8")).join("\n");
  return readFileSync("prisma/privilegios.sql", "utf8").replace(/^GRANT EXECUTE ON FUNCTION [^;]*;/gm, (permiso) =>
    [...permiso.matchAll(/(vs010_\w+)\(/g)].some(([, f]) => creadas.includes(`FUNCTION ${f}(`)) ? permiso : "");
}

function aplicarPrivilegios(): void {
  const carpeta = mkdtempSync(join(tmpdir(), "vs010-privilegios-"));
  try {
    writeFileSync(join(carpeta, "privilegios.sql"), privilegiosDeEstaEpoca());
    const privilegios = base.prisma("db", "execute", "--file", join(carpeta, "privilegios.sql"));
    expect(privilegios.codigo, privilegios.salida).toBe(0);
  } finally {
    rmSync(carpeta, { recursive: true, force: true });
  }
}

/** Qué hay en la base: la función del pase y si la web lee `publicacion` entera. */
const estado = () =>
  base.comoArranque(async (db) => {
    const [fila] = await db.$queryRaw<Array<{ funcion: string | null; entera: boolean }>>`
      SELECT to_regprocedure('public.vs010_sesion_del_pase()')::text AS funcion,
        has_table_privilege('vs010_app', 'public.publicacion', 'SELECT') AS entera`;
    return fila!;
  });

beforeAll(async () => {
  base = await crearBaseAparte("pase");
  base.copiar(ANTERIORES);
  expect(base.prisma("migrate", "deploy").codigo).toBe(0);
  aplicarPrivilegios();
  // Los de antes de la 0059: la web leía `publicacion` entera.
  await base.comoArranque((db) => db.$executeRawUnsafe("GRANT SELECT ON TABLE publicacion TO vs010_app"));
  const url = new URL(urlDe("APP"));
  url.pathname = new URL(base.urlMigrador).pathname;
  for (const [nombre, valor] of Object.entries(LIMITES_DE_CONEXION.vs010_app)) url.searchParams.set(nombre, valor);
  url.searchParams.set("connection_limit", "2");
  web = new PrismaClient({ datasourceUrl: url.toString() });
  await base.comoArranque(async (db) => {
    for (const sentencia of [
      `INSERT INTO cliente (id, nombre) VALUES ('${CLIENTE}', 'Cliente Ficticio')`,
      `INSERT INTO usuario (id, correo) VALUES ('${PERSONA}', 'persona@ejemplo.example')`,
      `INSERT INTO usuario_cliente (cliente_id, usuario_id, rol) VALUES ('${CLIENTE}', '${PERSONA}', 'ejecutivo')`,
    ]) {
      await db.$executeRawUnsafe(sentencia);
    }
    // Lo que «Ahora» necesita para contar una mención.
    await ponerJson(db, CLIENTE, "temas", [AGUA, PUENTE]);
    await db.$executeRawUnsafe(altaDePersona(CLIENTE, PERSONA));
    await ponerFuente(db, CLIENTE, hace(1));
  });
}, PLAZO_MS);

afterAll(async () => {
  await web?.$disconnect();
  await base?.borrar();
}, PLAZO_MS);

/** Entrar y elegir cliente: la sesión se siembra como la dejaría el ingreso, y se elige como la web. */
async function entrar(): Promise<string> {
  const token = nuevoToken();
  await base.comoArranque((db) => sembrarSesion(db, { usuario: PERSONA, huella: huellaDeToken(token)! }));
  return (await elegirCliente(token, CLIENTE, web)).token;
}

const ahora = (token: string) =>
  conSesionSinRenovar(token, (tx) => leerAhora(tx, { ahora: AHORA, entorno: ENTORNO }), { base: web });

const empezarConX = (token: string, n: number) =>
  crearAlmacenWebBase({
    clienteId: CLIENTE, ahora: () => new Date(), ajustes: AJUSTES_CONEXION,
    enTransaccion: (fn) => conSesion(token, fn, { base: web }),
    sesionViva: (tx) => sigueEnLaSesion(tx, token, { usuarioId: PERSONA, clienteId: CLIENTE }),
  }).guardarIntento(intento(n));

const quienSoy = (token: string) =>
  conSesion(token, async (tx) => {
    const [fila] = await tx.$queryRaw<Array<{ usuario: string; cliente: string }>>`
      SELECT vs010_usuario_actual()::text AS usuario, vs010_cliente_actual()::text AS cliente`;
    return fila;
  }, { base: web });

describe("la web nueva contra la base anterior, y después la migración", () => {
  test("entrar, elegir cliente, «Ahora», conectar X y salir; las sesiones abiertas siguen", async () => {
    const abierta = await entrar();
    const otra = await entrar();
    const yo = { usuario: PERSONA, cliente: CLIENTE };
    expect(await quienSoy(abierta)).toEqual(yo);
    expect(await estado()).toEqual({ funcion: null, entera: true });
    const sinMenciones = await ahora(abierta);
    await base.comoArranque((db) => sembrarMencion(db, CLIENTE, {
      en: hace(5), autor: "1", estado: "clasificada", enContra: true, tema: AGUA, alta: false,
    }));
    const antes = await ahora(abierta);
    expect(antes).not.toEqual(sinMenciones);
    expect(await empezarConX(abierta, 1)).toBe("guardado");
    expect(await cerrarSesion(otra, web)).toBe(true);

    base.copiar(LA_DEL_PASE);
    const migrada = base.prisma("migrate", "deploy");
    expect(migrada.codigo, migrada.salida).toBe(0);
    aplicarPrivilegios();
    expect(await estado()).toEqual({ funcion: "vs010_sesion_del_pase()", entera: false });

    expect(await quienSoy(abierta)).toEqual(yo);
    expect(await ahora(abierta)).toEqual(antes);
    expect(await empezarConX(abierta, 2)).toBe("guardado");
    expect(await validarSesion(otra, web)).toEqual({ estado: "invalida" });
    expect(await cerrarSesion(abierta, web)).toBe(true);
    expect(await validarSesion(abierta, web)).toEqual({ estado: "invalida" });
  }, PLAZO_MS);
});
