/**
 * `cuenta:alta-admin` y `cuenta:acceso` contra la base real, conectados como vs010_migrador, y la comprobación del rol de
 * ingreso al arrancar. Necesita las migraciones 0015 a 0021, sus privilegios y la limpieza con las tablas nuevas. Los
 * datos son inventados.
 */
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import type { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { altaAdminEnTransaccion } from "@/comandos/cuenta/alta-admin";
import { AVISO_DE_ASCENSO } from "@/comandos/despacho";
import { comprobarIngresoAlArrancar } from "@/db/arranque";
import { conMigrador } from "@/db/migrador";
import { conectar, urlDe } from "./apoyo/conexiones";
import { vaciarBase } from "./apoyo/limpieza";

const RAIZ = fileURLToPath(new URL("../..", import.meta.url));
const ORIGEN = "http://localhost:5011";
const PLAZO_MS = 3 * 1e4;
const OPERADORA = "operadora@ejemplo.example";
const PERSONA = "persona@ejemplo.example";

let arranque: PrismaClient;
let ingreso: PrismaClient;

beforeAll(() => {
  arranque = conectar("ARRANQUE");
  ingreso = conectar("INGRESO", 1);
});

beforeEach(async () => {
  await vaciarBase(arranque);
});

afterAll(async () => {
  if (arranque) await vaciarBase(arranque);
  await Promise.all([arranque, ingreso].map((db) => db?.$disconnect()));
});

function correr(argumentos: string[], entorno: Record<string, string> = {}) {
  return spawnSync("node_modules/.bin/tsx", ["src/comandos/principal.ts", ...argumentos], {
    cwd: RAIZ,
    encoding: "utf8",
    timeout: PLAZO_MS,
    env: {
      ...process.env,
      VIGIA_URL_MIGRADOR: urlDe("MIGRADOR"),
      VIGIA_RP_ID: "localhost",
      VIGIA_ORIGEN: ORIGEN,
      ...entorno,
    },
  });
}

function altaAdmin(correo: string, operador?: string): string {
  const r = correr(["alta-admin", "--correo", correo, ...(operador ? ["--operador", operador] : [])]);
  expect(r.stderr).toBe("");
  return (JSON.parse(r.stdout) as { usuarioId: string }).usuarioId;
}

async function crearPersona(correo: string): Promise<string> {
  const [fila] = await arranque.$queryRaw<Array<{ id: string }>>`
    INSERT INTO usuario (correo) VALUES (${correo}) RETURNING id::text AS id`;
  return fila!.id;
}

const administradores = () =>
  arranque.$queryRaw<Array<{ id: string }>>`SELECT usuario_id::text AS id FROM administrador_idc`;
const auditoria = (accion: string) =>
  arranque.$queryRaw<Array<{ usuario: string; actor: string | null }>>`
    SELECT usuario_id::text AS usuario, actor_id::text AS actor FROM auditoria_cuenta
    WHERE accion = ${accion} ORDER BY en`;
const enlaces = () =>
  arranque.$queryRaw<Array<{ usuario: string; huella: Buffer; cierre: string | null }>>`
    SELECT usuario_id::text AS usuario, huella, cierre FROM enlace_acceso ORDER BY creado_en`;

describe("cuenta:alta-admin", () => {
  test("el primero va sin operador; después se exige y queda como actor", async () => {
    const primera = altaAdmin(OPERADORA);
    const sinOperador = correr(["alta-admin", "--correo", PERSONA]);
    expect([sinOperador.status, sinOperador.stdout]).toEqual([1, ""]);
    expect(sinOperador.stderr).toMatch(/--operador/);
    expect(await administradores()).toEqual([{ id: primera }]);

    const segunda = altaAdmin(PERSONA, OPERADORA);

    expect(await auditoria("ALTA_ADMIN")).toEqual([
      { usuario: primera, actor: null },
      { usuario: segunda, actor: primera },
    ]);
  });

  test("asciende a un usuario activo sin crear otro", async () => {
    const id = await crearPersona(PERSONA);
    const r = correr(["alta-admin", "--correo", PERSONA]);
    expect([r.status, r.stderr]).toEqual([0, `${AVISO_DE_ASCENSO}\n`]);
    expect(JSON.parse(r.stdout)).toEqual({ usuarioId: id, llavesRevocadas: 0 });
    expect(await administradores()).toEqual([{ id }]);
  });

  test("dos primeros administradores a la vez: entra uno solo", async () => {
    const anterior = process.env.VIGIA_URL_MIGRADOR;
    process.env.VIGIA_URL_MIGRADOR = urlDe("MIGRADOR");
    try {
      const resultados = await Promise.allSettled(
        [OPERADORA, PERSONA].map((correo) => conMigrador((tx) => altaAdminEnTransaccion(tx, { correo }))),
      );
      expect(resultados.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
      expect(await administradores()).toHaveLength(1);
    } finally {
      process.env.VIGIA_URL_MIGRADOR = anterior;
    }
  });
});

describe("cuenta:acceso", () => {
  const acceso = (correo: string) => correr(["acceso", "--correo", correo, "--operador", OPERADORA]);
  const huellaDelEnlace = (salida: string): Buffer => {
    const [, codigo] = /^http:\/\/localhost:5011\/primera-vez#([A-Za-z0-9_-]{43})$/m.exec(salida)!;
    return createHash("sha256").update(codigo!, "utf8").digest();
  };
  const sirve = async (huella: Buffer): Promise<boolean> =>
    (await ingreso.$queryRaw<unknown[]>`
      SELECT identificador FROM public.vs010_enlace_mirar(${huella}::bytea, ${"localhost"}::text)`).length === 1;

  test("el enlace impreso sirve, se guarda solo su huella y el siguiente lo reemplaza", async () => {
    const operadora = altaAdmin(OPERADORA);
    const persona = await crearPersona(PERSONA);

    const uno = acceso(PERSONA);
    expect([uno.status, uno.stderr]).toEqual([0, ""]);
    expect(uno.stdout).toMatch(/Vence el \d{4}-\d{2}-\d{2}T/);
    const primera = huellaDelEnlace(uno.stdout);
    expect(await enlaces()).toEqual([{ usuario: persona, huella: primera, cierre: null }]);
    expect(await sirve(primera)).toBe(true);

    const segunda = huellaDelEnlace(acceso(PERSONA).stdout);

    expect((await enlaces()).map((e) => e.cierre)).toEqual(["reemplazado", null]);
    expect([await sirve(primera), await sirve(segunda)]).toEqual([false, true]);
    expect((await auditoria("ENLACE_CREADO")).map((a) => a.actor)).toEqual([operadora, operadora]);
  });

  test("un correo que no existe y uno de baja dan el mismo mensaje y no crean enlace", async () => {
    altaAdmin(OPERADORA);
    await crearPersona(PERSONA);
    await arranque.$executeRaw`UPDATE usuario SET estado = 'baja' WHERE correo = ${PERSONA}`;

    for (const correo of [PERSONA, "nadie@ejemplo.example"]) {
      const r = acceso(correo);
      expect([r.status, r.stdout, r.stderr]).toEqual([1, "", "No se pudo crear el enlace.\n"]);
    }
    expect(await enlaces()).toEqual([]);
  });

  test("sin VIGIA_ORIGEN no toca la base", async () => {
    altaAdmin(OPERADORA);
    const r = correr(["acceso", "--correo", OPERADORA, "--operador", OPERADORA], { VIGIA_ORIGEN: "" });
    expect([r.status, r.stdout]).toEqual([1, ""]);
    expect(r.stderr).toMatch(/VIGIA_ORIGEN/);
    expect(await enlaces()).toEqual([]);
  });

  test("como vs010_app se niega", async () => {
    altaAdmin(OPERADORA);
    const r = correr(["acceso", "--correo", OPERADORA, "--operador", OPERADORA], { VIGIA_URL_MIGRADOR: urlDe("APP") });
    expect([r.status, r.stdout]).toEqual([1, ""]);
    expect(await enlaces()).toEqual([]);
  });
});

describe("el rol de ingreso al arrancar", () => {
  // Primero el fallo: una comprobación que sale bien se recuerda para el resto del proceso.
  test("con la URL de otro rol rechaza y con la suya pasa", async () => {
    const anterior = process.env.VIGIA_URL_INGRESO;
    const propia = urlDe("INGRESO");
    try {
      process.env.VIGIA_URL_INGRESO = urlDe("APP");
      await expect(comprobarIngresoAlArrancar()).rejects.toThrow(/vs010_ingreso.*otro rol/);
      process.env.VIGIA_URL_INGRESO = propia;
      await expect(comprobarIngresoAlArrancar()).resolves.toBeUndefined();
    } finally {
      process.env.VIGIA_URL_INGRESO = anterior;
    }
  });
});
