/** El último mensaje al número anterior: intentos y estado en su fila. Con el rol real del agente. Datos inventados. */
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import {
  A, AJENA, B, comoAgente, conectarRoles, consultar, contar, DOBLE, forzar, HUELLA, OTRA, type Roles,
  sembrarAvisos, SOBRE, soltarRoles, uuid,
} from "./apoyo/avisos";
import { conAgenteAbierto, limpiar } from "./apoyo/avisos-envio";

let roles: Roles;

beforeAll(async () => {
  roles = conectarRoles();
  await sembrarAvisos(roles.arranque);
});
beforeEach(() => limpiar(roles));
afterAll(() => soltarRoles(roles));

/** Las tres del mismo número: dos en A, la más antigua primero, y una en B. */
async function sembrar(cuantas = 2) {
  const filas = [[1, A.id, DOBLE, "3 hours"], [2, A.id, OTRA, "2 hours"], [3, B.id, AJENA, "1 hour"]] as const;
  await forzar(roles.arranque, ...filas.slice(0, cuantas).map(([n, cliente, usuario, hace]) =>
    `INSERT INTO aviso_despedida (id, cliente_id, usuario_id, numero_sobre, llave_version, numero_huella, creada_en,
      vence_en) VALUES ('${uuid(n)}', '${cliente}', '${usuario}', ${SOBRE}, 1, ${HUELLA("d")},
      now() - interval '${hace}', now() - interval '${hace}' + interval '24 hours')`));
}

const salen = async (cliente: string = A.id) =>
  (await comoAgente(roles, cliente, (tx) => tx.$queryRawUnsafe<Array<{ id: string }>>(
    "SELECT id::text AS id FROM public.vs010_aviso_despedidas()"))).map((f) => f.id);

const tomarla = async (id: string, cliente: string = A.id) => {
  const [f] = await comoAgente(roles, cliente, (tx) => tx.$queryRawUnsafe<Array<{ intento: number | null }>>(
    `SELECT public.vs010_aviso_despedida_tomar('${id}') AS intento`));
  return f!.intento;
};

const resultado = async (id: string, intento: number, r: string, definitivo = false, cliente: string = A.id) => {
  const [f] = await comoAgente(roles, cliente, (tx) => tx.$queryRawUnsafe<Array<{ hecho: boolean }>>(
    `SELECT public.vs010_aviso_despedida_resultado('${id}', ${intento}, '${r}', ${definitivo}) AS hecho`));
  return f!.hecho;
};

const pasar = (cuanto: string) => forzar(roles.arranque, `UPDATE aviso_despedida SET
  proximo_en = proximo_en - interval '${cuanto}', enviando_en = enviando_en - interval '${cuanto}'`);
const quedan = () => contar(roles.arranque, "aviso_despedida");

test("en curso no sale otra del mismo número, ni desde otro cliente", async () => {
  await sembrar(3);
  expect(await salen()).toEqual([uuid(1)]);
  expect(await tomarla(uuid(2))).toBeNull();
  expect(await tomarla(uuid(1))).toBe(1);
  expect(await salen()).toEqual([]);
  expect(await salen(B.id)).toEqual([]);
  expect(await tomarla(uuid(1))).toBeNull();
});

test("enviada se borra ese número en todos los clientes; un intento viejo no hace nada", async () => {
  await sembrar(3);
  await tomarla(uuid(1));
  expect(await resultado(uuid(1), 7, "enviado")).toBe(false);
  expect(await resultado(uuid(1), 1, "enviado", false, B.id)).toBe(false);
  expect(await resultado(uuid(1), 1, "enviado")).toBe(true);
  expect(await quedan()).toBe(0);
});

test("una falla definitiva borra solo esa y sale la siguiente", async () => {
  await sembrar(3);
  await tomarla(uuid(1));
  await resultado(uuid(1), 1, "fallo", true);
  expect(await quedan()).toBe(2);
  expect(await salen()).toEqual([uuid(2)]);
});

test("una falla segura espera 1 y 5 minutos, y mientras no sale otra del número", async () => {
  await sembrar(2);
  for (const [n, minutos] of [1, 5].entries()) {
    expect(await tomarla(uuid(1))).toBe(n + 1);
    await resultado(uuid(1), n + 1, "fallo");
    await pasar(`${minutos - 1} minutes 50 seconds`);
    expect(await salen()).toEqual([]);
    await pasar("11 seconds");
    expect(await salen()).toEqual([uuid(1)]);
  }
});

test("un incierto se repite a los 2 minutos; el segundo la cierra", async () => {
  await sembrar(3);
  await tomarla(uuid(1));
  await resultado(uuid(1), 1, "incierto");
  await pasar("110 seconds");
  expect(await salen()).toEqual([]);
  await pasar("11 seconds");
  expect(await tomarla(uuid(1))).toBe(2);
  await resultado(uuid(1), 2, "incierto");
  expect(await quedan()).toBe(0);
});

test("en curso de más de un minuto es un incierto, y el segundo la cierra", async () => {
  await sembrar(2);
  await tomarla(uuid(1));
  await pasar("61 seconds");
  expect(await tomarla(uuid(1))).toBeNull();
  const [f] = await consultar(roles.arranque,
    `SELECT inciertos, enviando_en IS NULL AS libre FROM aviso_despedida WHERE id = '${uuid(1)}'`);
  expect(f).toEqual({ inciertos: 1, libre: true });
  expect(await resultado(uuid(1), 1, "enviado")).toBe(false);
  await pasar("121 seconds");
  expect(await tomarla(uuid(1))).toBe(2);
  await pasar("61 seconds");
  expect(await tomarla(uuid(1))).toBeNull();
  expect(await quedan()).toBe(0);
});

test("dos agentes a la vez: la toma uno solo", async () => {
  await sembrar(1);
  let segundo: number | null = -1;
  const espero = await conAgenteAbierto(roles, A.id,
    (tx) => tx.$queryRawUnsafe(`SELECT public.vs010_aviso_despedida_tomar('${uuid(1)}') AS intento`),
    async () => (segundo = await tomarla(uuid(1))));
  expect([espero, segundo]).toEqual([false, null]);
});
