/** La baja de una persona o de un cliente borra en el acto todo lo de avisos, con su aceptación y sin despedida. */
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { evaluarIntentos } from "@/agente/aviso-destino/codigos";
import { pedirCodigo } from "@/avisos/web";
import {
  A, AJENA, apagar, B, comoAgente, comoPersona, conectarRoles, confirmar, contar, contexto, cruzar, despedidas, DOBLE,
  DOBLE_EN_A, escribir, llavero,
  forzar, OTRA, pedirYEmitir, type Quien, type Roles, sembrarAvisos, soltarRoles, vaciarAvisos,
} from "./apoyo/avisos";
import { conectar } from "./apoyo/conexiones";
import { numeroDePrueba, REGLA_DE_PRUEBA } from "../apoyo/numeros";

const DOBLE_EN_B: Quien = { cliente: B.id, usuario: DOBLE };
const OTRA_EN_A: Quien = { cliente: A.id, usuario: OTRA };
const AJENA_EN_B: Quien = { cliente: B.id, usuario: AJENA };
const TABLAS = ["aviso_intento", "aviso_solicitud", "aviso_destino", "aviso_despedida", "aviso_aceptacion"];

let roles: Roles;
const migrador = conectar("MIGRADOR");

beforeAll(async () => {
  roles = conectarRoles();
  await sembrarAvisos(roles.arranque);
});
beforeEach(async () => {
  await vaciarAvisos(roles.arranque);
  await forzar(roles.arranque, "UPDATE usuario SET estado = 'activo'",
    "UPDATE cliente SET estado = 'activo', baja_en = NULL");
});
afterAll(async () => {
  await migrador.$disconnect();
  await soltarRoles(roles);
});

/** Algo de cada tabla para una persona en un cliente: confirma, cambia de número y deja un código a medias. */
async function llenar(quien: Quien, n: number) {
  await confirmar(roles, quien, n);
  await confirmar(roles, quien, n + 1);
  const { solicitud } = await pedirYEmitir(roles, quien, n + 2);
  await escribir(roles, quien, solicitud, "000000");
}

const filas = async (donde: string) =>
  Object.fromEntries(await Promise.all(TABLAS.map(async (t) => [t, await contar(roles.arranque, t, donde)])));

const EN_CERO = Object.fromEntries(TABLAS.map((t) => [t, 0]));

const bajaDeUsuario = (id: string) => migrador.$executeRawUnsafe(`UPDATE usuario SET estado = 'baja' WHERE id = '${id}'`);
const bajaDeCliente = (id: string) =>
  migrador.$executeRawUnsafe(`UPDATE cliente SET estado = 'baja', baja_en = now() WHERE id = '${id}'`);

describe.each([
  ["persona", () => bajaDeUsuario(DOBLE), `usuario_id = '${DOBLE}'`, `usuario_id <> '${DOBLE}'`],
  ["cliente", () => bajaDeCliente(A.id), `cliente_id = '${A.id}'`, `cliente_id <> '${A.id}'`],
])("la baja de %s", (_caso, baja, suyo, ajeno) => {
  test("no deja una fila suya, ni la aceptación, y no toca lo de los demás", async () => {
    await llenar(DOBLE_EN_A, 10);
    await llenar(DOBLE_EN_B, 20);
    await llenar(OTRA_EN_A, 30);
    await llenar(AJENA_EN_B, 40);
    const [antes, vecinos] = [await filas(suyo), await filas(ajeno)];
    expect(Object.values(antes).every((n) => Number(n) > 0), JSON.stringify(antes)).toBe(true);
    await baja();
    expect(await filas(suyo)).toEqual(EN_CERO);
    expect(await filas(ajeno)).toEqual(vecinos);
  });
});

test("la baja de uno no quita el aviso pendiente de otro con el mismo número", async () => {
  await confirmar(roles, OTRA_EN_A, 12);
  await confirmar(roles, AJENA_EN_B, 12);
  await apagar(roles, OTRA_EN_A);
  await apagar(roles, AJENA_EN_B);
  await bajaDeUsuario(OTRA);
  expect((await despedidas(roles, B.id)).map((d) => d.numero)).toEqual([numeroDePrueba(12)]);
});

test.each([
  ["persona", `UPDATE usuario SET estado = 'baja' WHERE id = '${OTRA}'`],
  ["cliente", `UPDATE cliente SET estado = 'baja' WHERE id = '${B.id}'`],
])("fuera de READ COMMITTED la baja de %s no borra nada de avisos", async (_caso, sql) => {
  await expect(roles.arranque.$transaction(
    [
      // Solo los de avisos a quién: los de antes ya lo exigen, y el de la cola lo diría con el mismo texto.
      roles.arranque.$executeRawUnsafe(`ALTER TABLE cliente DISABLE TRIGGER cliente_baja_pico_aviso`),
      roles.arranque.$executeRawUnsafe(`ALTER TABLE usuario DISABLE TRIGGER usuario_baja_cierra`),
      roles.arranque.$executeRawUnsafe(`ALTER TABLE cliente DISABLE TRIGGER cliente_baja_borra_lectura`),
      roles.arranque.$executeRawUnsafe(`ALTER TABLE cliente DISABLE TRIGGER cliente_baja_borra_persona`),
      roles.arranque.$executeRawUnsafe(`ALTER TABLE cliente DISABLE TRIGGER cliente_baja_conexion_x`),
      roles.arranque.$executeRawUnsafe(sql),
    ],
    { isolationLevel: "Serializable" },
  )).rejects.toThrow(/READ COMMITTED/);
});

test.each(TABLAS.filter((t) => t !== "aviso_intento"))("si algo queda en %s, la baja no se confirma", async (tabla) => {
  await llenar(OTRA_EN_A, 30);
  // Un borrado que no borra, como cuando falta una política.
  await roles.arranque.$executeRawUnsafe(
    "CREATE OR REPLACE FUNCTION freno_de_prueba() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RETURN NULL; END $$");
  await roles.arranque.$executeRawUnsafe(
    `CREATE TRIGGER a_freno_de_prueba BEFORE DELETE ON ${tabla} FOR EACH ROW EXECUTE FUNCTION freno_de_prueba()`);
  try {
    await expect(bajaDeUsuario(OTRA)).rejects.toThrow(/quedó algo|foreign key/);
    expect(await contar(roles.arranque, "usuario", `id = '${OTRA}' AND estado = 'activo'`)).toBe(1);
  } finally {
    await roles.arranque.$executeRawUnsafe(`DROP TRIGGER a_freno_de_prueba ON ${tabla}`);
    await roles.arranque.$executeRawUnsafe("DROP FUNCTION freno_de_prueba()");
  }
});

test.each([
  ["persona", () => bajaDeUsuario(DOBLE)],
  ["cliente", () => bajaDeCliente(A.id)],
])("un evaluar a la vez no deja un destino tras la baja de %s", async (_caso, baja) => {
  const { solicitud, codigo } = await pedirYEmitir(roles, DOBLE_EN_A, 12);
  await escribir(roles, DOBLE_EN_A, solicitud, codigo!);
  const espero = await cruzar(
    (sostener) => comoAgente(roles, A.id, async (tx) => {
      await evaluarIntentos(tx);
      await sostener();
    }),
    baja,
  );
  expect(espero).toBe(true);
  expect(await filas("true")).toEqual(EN_CERO);
});

test.each([
  ["persona", () => bajaDeUsuario(DOBLE)],
  ["cliente", () => bajaDeCliente(A.id)],
])("una solicitud con la transacción abierta no queda tras la baja de %s", async (_caso, baja) => {
  const espero = await cruzar(
    (sostener) => comoPersona(roles, DOBLE_EN_A, async (tx) => {
      await pedirCodigo(tx, contexto(DOBLE_EN_A), llavero, numeroDePrueba(12), REGLA_DE_PRUEBA);
      await sostener();
    }),
    baja,
  );
  expect(espero).toBe(true);
  expect(await filas("true")).toEqual(EN_CERO);
});

test.each([
  ["persona", () => bajaDeUsuario(DOBLE)],
  ["cliente", () => bajaDeCliente(A.id)],
])("una aceptación con la transacción abierta no queda tras la baja de %s", async (_caso, baja) => {
  const espero = await cruzar(
    (sostener) => comoPersona(roles, DOBLE_EN_A, async (tx) => {
      await tx.$executeRawUnsafe(`INSERT INTO aviso_aceptacion (id, cliente_id, usuario_id, texto_version)
        VALUES (gen_random_uuid(), '${A.id}', '${DOBLE}', 1)`);
      await sostener();
    }),
    baja,
  );
  expect(espero).toBe(true);
  expect(await filas("true")).toEqual(EN_CERO);
});

test("la purga no espera a una baja en curso: lo que ella tiene tomado se lo deja", async () => {
  const { solicitud } = await pedirYEmitir(roles, DOBLE_EN_A, 12);
  await escribir(roles, DOBLE_EN_A, solicitud, "000000");
  await forzar(roles.arranque, `UPDATE aviso_solicitud SET pedida_en = now() - interval '25 hours',
      emitida_en = now() - interval '25 hours', vence_en = now() - interval '25 hours' + interval '10 minutes'`,
    "UPDATE aviso_intento SET escrito_en = now() - interval '25 hours'");
  const espero = await cruzar(
    (sostener) => migrador.$transaction(async (tx) => {
      await tx.$executeRawUnsafe(`UPDATE usuario SET estado = 'baja' WHERE id = '${DOBLE}'`);
      await sostener();
    }),
    () => comoAgente(roles, B.id, (tx) => tx.$queryRawUnsafe("SELECT * FROM public.vs010_aviso_por_atender()")),
  );
  expect(espero).toBe(false);
  expect(await filas("true")).toEqual(EN_CERO);
});
