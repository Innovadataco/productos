/** La despedida que no abre se marca y deja de ir primero, por un sobre o por la llave entera. Datos inventados. */
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { despedidasDe } from "@/agente/aviso-destino/despedidas";
import {
  A, AJENA, apagar, B, comoAgente, conectarRoles, confirmar, consultar, contar, despedidas, DOBLE, DOBLE_EN_A, forzar,
  llavero, OTRA, type Quien, type Roles, sembrarAvisos, soltarRoles, vaciarAvisos,
} from "./apoyo/avisos";
import { numeroDePrueba } from "../apoyo/numeros";

const OTRA_EN_A: Quien = { cliente: A.id, usuario: OTRA };
const AJENA_EN_B: Quien = { cliente: B.id, usuario: AJENA };

let roles: Roles;

beforeAll(async () => {
  roles = conectarRoles();
  await sembrarAvisos(roles.arranque);
});
beforeEach(() => vaciarAvisos(roles.arranque));
afterAll(() => soltarRoles(roles));

/** Confirman todos y después apagan: así quedan todas, la primera de la lista la más antigua. */
async function despedir(...quienes: Array<readonly [Quien, number]>) {
  for (const [quien, n] of quienes) await confirmar(roles, quien, n);
  for (const [quien] of quienes) await apagar(roles, quien);
}

const romper = (usuario: string) => forzar(roles.arranque, `UPDATE aviso_despedida
  SET numero_sobre = numero_sobre || '{"tag":"AAAAAAAAAAAAAAAAAAAAAA=="}'::jsonb WHERE usuario_id = '${usuario}'`);

const pasada = async (cliente: string = A.id) => {
  const registrado: Array<readonly [string, Readonly<Record<string, string>>]> = [];
  const { despedidas: salen } = await comoAgente(roles, cliente, (tx) =>
    despedidasDe(tx, cliente, llavero, { registrar: (evento, datos) => void registrado.push([evento, datos]) }));
  return { usuarios: salen.map((d) => d.usuarioId), numeros: salen.map((d) => d.numero), registrado };
};

const marcadas = () => contar(roles.arranque, "aviso_despedida", "no_abre_en IS NOT NULL");

describe("un sobre que no abre", () => {
  test("se marca, y en la pasada siguiente sale la otra del mismo número", async () => {
    await despedir([OTRA_EN_A, 12], [DOBLE_EN_A, 12]);
    await romper(OTRA);
    const primera = await pasada();
    expect(primera.numeros).toEqual([]);
    expect(primera.registrado).toEqual([["aviso_sobre_no_abre", { cliente: A.id, usuario: OTRA }]]);
    expect(await marcadas()).toBe(1);
    expect(await pasada()).toMatchObject({ usuarios: [DOBLE], numeros: [numeroDePrueba(12)], registrado: [] });
  });

  test("la sana de otro cliente pasa delante", async () => {
    await despedir([OTRA_EN_A, 12], [AJENA_EN_B, 12]);
    await romper(OTRA);
    expect(await despedidas(roles, B.id)).toEqual([]);
    await pasada();
    expect((await pasada()).numeros).toEqual([]);
    expect((await pasada(B.id)).numeros).toEqual([numeroDePrueba(12)]);
  });

  test("entre marcadas va la que falló hace más", async () => {
    await despedir([OTRA_EN_A, 12], [DOBLE_EN_A, 12]);
    await romper(OTRA);
    await romper(DOBLE);
    const vistas = [];
    for (let i = 0; i < 4; i += 1) vistas.push((await pasada()).registrado[0]![1]["usuario"]);
    expect(vistas).toEqual([OTRA, DOBLE, OTRA, DOBLE]);
  });
});

test("si no abre la llave entera, se marcan todas las entregadas y no lanza", async () => {
  await despedir([OTRA_EN_A, 12], [DOBLE_EN_A, 13]);
  const [llave] = await consultar<{ sobre: unknown }>(roles.arranque,
    `SELECT sobre FROM llave_cliente WHERE cliente_id = '${A.id}'`);
  await forzar(roles.arranque, `UPDATE llave_cliente SET sobre = '{}'::jsonb WHERE cliente_id = '${A.id}'`);
  try {
    const r = await pasada();
    expect(r.numeros).toEqual([]);
    expect(r.registrado).toEqual([["aviso_llave_no_disponible", { cliente: A.id }]]);
    expect(await marcadas()).toBe(2);
  } finally {
    await forzar(roles.arranque,
      `UPDATE llave_cliente SET sobre = '${JSON.stringify(llave!.sobre)}'::jsonb WHERE cliente_id = '${A.id}'`);
  }
  expect((await pasada()).numeros).toHaveLength(2);
});

test("marcar no alcanza la de otro cliente", async () => {
  await despedir([OTRA_EN_A, 12]);
  await comoAgente(roles, B.id, (tx) => tx.$executeRawUnsafe(
    "SELECT public.vs010_aviso_despedida_no_abre(id) FROM (SELECT gen_random_uuid() AS id) x"));
  const [una] = await consultar<{ id: string }>(roles.arranque, "SELECT id::text AS id FROM aviso_despedida");
  await comoAgente(roles, B.id, (tx) =>
    tx.$executeRawUnsafe(`SELECT public.vs010_aviso_despedida_no_abre('${una!.id}')`));
  expect(await marcadas()).toBe(0);
  await comoAgente(roles, A.id, (tx) =>
    tx.$executeRawUnsafe(`SELECT public.vs010_aviso_despedida_no_abre('${una!.id}')`));
  expect(await marcadas()).toBe(1);
});
