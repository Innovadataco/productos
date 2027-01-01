/** `aviso_envio` se va antes que su aviso y con las bajas. Mirado como dueño de la base. Datos inventados. */
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { purgarAvisos } from "@/db/con-cliente";
import {
  AJENA, comoAgente, conectarRoles, contar, DOBLE, DOBLE_EN_A, forzar, OTRA, type Quien, type Roles, sembrarAvisos,
  soltarRoles,
} from "./apoyo/avisos";
import { A, alerta, B, corte, destinosPara, enviar, limpiar, revisar } from "./apoyo/avisos-envio";
import { conectar } from "./apoyo/conexiones";

const OTRA_EN_A: Quien = { cliente: A.id, usuario: OTRA };
const AJENA_EN_B: Quien = { cliente: B.id, usuario: AJENA };
let roles: Roles;
const migrador = conectar("MIGRADOR");

beforeAll(async () => {
  roles = conectarRoles();
  await sembrarAvisos(roles.arranque);
});
beforeEach(async () => {
  await limpiar(roles);
  await destinosPara(roles, DOBLE_EN_A, OTRA_EN_A, AJENA_EN_B);
  for (const quien of [DOBLE_EN_A, OTRA_EN_A, AJENA_EN_B]) {
    const aviso = quien === OTRA_EN_A ? await corte(roles) : await alerta(roles, quien.cliente);
    await enviar(roles, quien, aviso);
  }
});
afterAll(async () => {
  await migrador.$disconnect();
  await soltarRoles(roles);
});

const filas = async (donde = "true") =>
  [await contar(roles.arranque, "aviso_envio", donde), await contar(roles.arranque, "aviso_mensaje", donde)];

test("la purga de 30 días borra el envío y sus mensajes antes que su aviso", async () => {
  await forzar(roles.arranque, "UPDATE aviso_cola SET en = now() - interval '31 days'",
    "UPDATE aviso_pico SET cerrado_en = now() - interval '31 days', abierto_en = now() - interval '32 days', ultima_alerta_en = now() - interval '32 days'");
  for (const c of [A, B]) {
    await comoAgente(roles, c.id, (tx) => tx.$queryRawUnsafe("SELECT public.vs010_aviso_cola_purgar() AS n"));
  }
  expect(await filas()).toEqual([0, 0]);
  expect(await contar(roles.arranque, "aviso_cola")).toBe(0);
});

describe.each([
  ["persona", `UPDATE usuario SET estado = 'baja' WHERE id = '${DOBLE}'`, `usuario_id = '${DOBLE}'`],
  ["cliente", `UPDATE cliente SET estado = 'baja', baja_en = now() WHERE id = '${A.id}'`, `cliente_id = '${A.id}'`],
])("la baja de %s", (caso, sql, suyo) => {
  test("no deja envíos ni mensajes suyos, y no toca los demás", async () => {
    await migrador.$executeRawUnsafe(sql);
    expect(await filas(suyo)).toEqual([0, 0]);
    expect(await filas()).toEqual(caso === "persona" ? [2, 2] : [1, 1]);
  });

  test("lo que una baja simultánea dejó lo borra la purga", async () => {
    await forzar(roles.arranque, sql);
    expect((await filas(suyo))[0]).toBeGreaterThan(0);
    await purgarAvisos(roles.agente);
    expect(await filas(suyo)).toEqual([0, 0]);
    expect((await filas())[0]).toBeGreaterThan(0);
  });
});

test("si algo queda en aviso_envio, la baja no se confirma", async () => {
  await roles.arranque.$executeRawUnsafe(
    "CREATE OR REPLACE FUNCTION freno_de_prueba() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RETURN NULL; END $$");
  await roles.arranque.$executeRawUnsafe(
    "CREATE TRIGGER a_freno_de_prueba BEFORE DELETE ON aviso_envio FOR EACH ROW EXECUTE FUNCTION freno_de_prueba()");
  try {
    await expect(migrador.$executeRawUnsafe(`UPDATE usuario SET estado = 'baja' WHERE id = '${OTRA}'`))
      .rejects.toThrow(/quedó algo/);
    expect(await contar(roles.arranque, "usuario", `id = '${OTRA}' AND estado = 'activo'`)).toBe(1);
  } finally {
    await roles.arranque.$executeRawUnsafe("DROP TRIGGER a_freno_de_prueba ON aviso_envio");
    await roles.arranque.$executeRawUnsafe("DROP FUNCTION freno_de_prueba()");
  }
});

test("revisar no deja filas sobre un cliente con la baja en curso", async () => {
  await forzar(roles.arranque, "DELETE FROM aviso_destino");
  await alerta(roles);
  const antes = (await filas())[0];
  await migrador.$transaction(async (tx) => {
    await tx.$executeRawUnsafe(`UPDATE cliente SET estado = 'baja', baja_en = now() WHERE id = '${A.id}'`);
    expect(await revisar(roles)).toEqual([]);
  }, { timeout: 4_000 });
  expect((await filas(`cliente_id = '${A.id}'`))[0]).toBe(0);
  expect(antes).toBeGreaterThan(0);
});
