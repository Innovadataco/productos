/** Cinco intentos sin revisar por persona y cliente, también con dos altas a la vez sobre dos solicitudes. */
import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";
import {
  A, comoPersona, conectarRoles, contar, cruzar, DOBLE, DOBLE_EN_A, forzar, HUELLA, pedir, type Roles, sembrarAvisos,
  soltarRoles, uuid, vaciarAvisos,
} from "./apoyo/avisos";

let roles: Roles;

beforeAll(async () => {
  roles = conectarRoles();
  await sembrarAvisos(roles.arranque);
});
beforeEach(() => vaciarAvisos(roles.arranque));
afterAll(() => soltarRoles(roles));

const alta = (solicitud: string, n: number) =>
  `INSERT INTO aviso_intento (id, cliente_id, usuario_id, solicitud_id, codigo_huella)
    VALUES ('${uuid(n)}', '${A.id}', '${DOBLE}', '${solicitud}', ${HUELLA("c")})`;

test.each(["RepeatableRead", "Serializable"] as const)("en %s no se escribe: no vería los anteriores", async (nivel) => {
  const solicitud = await pedir(roles, DOBLE_EN_A, 12);
  await expect(roles.app.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT set_config('app.cliente_id', ${A.id}::text, true),
      set_config('app.usuario_id', ${DOBLE}::text, true)`;
    await tx.$executeRawUnsafe(alta(solicitud, 10));
  }, { isolationLevel: nivel })).rejects.toThrow(/READ COMMITTED/);
  expect(await contar(roles.arranque, "aviso_intento")).toBe(0);
});

test("la segunda alta espera a la primera y se rechaza", async () => {
  const vieja = await pedir(roles, DOBLE_EN_A, 12);
  const nueva = await pedir(roles, DOBLE_EN_A, null);
  await forzar(roles.arranque, ...[1, 2, 3, 4].map((n) => `INSERT INTO aviso_intento
    (id, cliente_id, usuario_id, solicitud_id, codigo_huella, escrito_en)
    VALUES ('${uuid(n)}', '${A.id}', '${DOBLE}', '${vieja}', ${HUELLA("c")}, now())`));
  let rechazo = "";
  const espero = await cruzar(
    (sostener) => comoPersona(roles, DOBLE_EN_A, async (tx) => {
      await tx.$executeRawUnsafe(alta(vieja, 10));
      await sostener();
    }),
    () => comoPersona(roles, DOBLE_EN_A, (tx) => tx.$executeRawUnsafe(alta(nueva, 11)))
      .catch((e) => (rechazo = String(e))),
  );
  expect(espero).toBe(true);
  expect(rechazo).toMatch(/aviso_espere/);
  expect(await contar(roles.arranque, "aviso_intento")).toBe(5);
});
