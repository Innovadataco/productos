/** Dos transacciones: dos agentes, filas retenidas y el candado de topes, que se pide de último. Datos inventados. */
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import {
  AJENA, conectarRoles, contar, DOBLE, DOBLE_EN_A, OTRA, type Quien, type Roles, sembrarAvisos, soltarRoles,
} from "./apoyo/avisos";
import {
  A, alerta, B, conAgenteAbierto, conFilaTomada, destinosPara, limpiar, retenedor, revisar, type Tomado, tomar, tomarEn,
} from "./apoyo/avisos-envio";

const OTRA_EN_A: Quien = { cliente: A.id, usuario: OTRA };
const DOBLE_EN_B: Quien = { cliente: B.id, usuario: DOBLE };
const AJENA_EN_B: Quien = { cliente: B.id, usuario: AJENA };
const CANDADO = "SELECT 1 AS x FROM aviso_candado FOR UPDATE";
let roles: Roles;
const otro = retenedor();

beforeAll(async () => {
  roles = conectarRoles();
  await sembrarAvisos(roles.arranque);
});
beforeEach(async () => {
  await limpiar(roles);
  await destinosPara(roles, DOBLE_EN_A, OTRA_EN_A, AJENA_EN_B);
});
afterAll(async () => {
  await otro.$disconnect();
  await soltarRoles(roles);
});

const mensajes = () => contar(roles.arranque, "aviso_mensaje");

describe("dos agentes a la vez", () => {
  test.each(["nueva", "que ya existe"])("la misma pareja con fila %s: sale una sola vez", async (caso) => {
    const aviso = await alerta(roles);
    if (caso !== "nueva") await tomar(roles, DOBLE_EN_A, aviso, { alerta: 0 });
    let segundo: Tomado | undefined;
    await conAgenteAbierto(roles, A.id, (tx) => tomarEn(tx, aviso, DOBLE),
      async () => (segundo = await tomar(roles, DOBLE_EN_A, aviso)));
    expect(segundo).toMatchObject({ sale: false, motivo: null });
    expect(await mensajes()).toBe(1);
    expect(await contar(roles.arranque, "aviso_envio")).toBe(1);
  });

  test("con cupo para uno, dos personas no lo gastan dos veces: el segundo espera el candado y lo ve", async () => {
    const aviso = await alerta(roles);
    let segundo: Tomado | undefined;
    const espero = await conAgenteAbierto(roles, A.id, (tx) => tomarEn(tx, aviso, DOBLE, { alerta: 1 }),
      async () => (segundo = await tomar(roles, OTRA_EN_A, aviso, { alerta: 1 })));
    expect(espero).toBe(true);
    expect(segundo).toMatchObject({ sale: false, motivo: "tope" });
    expect(await mensajes()).toBe(1);
  });

  test("el total de todos tampoco se pasa entre dos clientes", async () => {
    const [a, b] = [await alerta(roles), await alerta(roles, B.id)];
    let segundo: Tomado | undefined;
    const espero = await conAgenteAbierto(roles, A.id,
      (tx) => tomarEn(tx, a, DOBLE, { totalAlerta: 1, reserva: 0 }),
      async () => (segundo = await tomar(roles, AJENA_EN_B, b, { totalAlerta: 1, reserva: 0 })));
    expect(espero).toBe(true);
    expect(segundo).toMatchObject({ sale: false, motivo: "tope" });
  });

  test("dos clientes de la misma persona llegan al tope a la vez: el segundo espera, ve al primero y dice la única", async () => {
    await destinosPara(roles, DOBLE_EN_B);
    const [a, b] = [await alerta(roles), await alerta(roles, B.id)];
    let primero: Tomado | undefined;
    let segundo: Tomado | undefined;
    const espero = await conAgenteAbierto(roles, A.id,
      async (tx) => (primero = await tomarEn(tx, a, DOBLE, { alerta: 1 })),
      async () => (segundo = await tomar(roles, DOBLE_EN_B, b, { alerta: 1 })));
    expect(espero).toBe(true);
    expect(primero).toMatchObject({ sale: true, dice_tope: "una_cuenta" });
    expect(segundo).toMatchObject({ sale: true, dice_tope: "unica" });
  });
});

describe("no se espera a nadie salvo el candado", () => {
  test.each([
    ["la persona", `SELECT 1 AS x FROM usuario WHERE id = '${DOBLE}' FOR NO KEY UPDATE`],
    ["su número", `SELECT 1 AS x FROM aviso_destino WHERE usuario_id = '${DOBLE}' FOR UPDATE`],
  ])("con %s retenida, la alerta sale igual", async (_caso, sql) => {
    const aviso = await alerta(roles);
    let t: Tomado | undefined;
    expect(await conFilaTomada(otro, sql, async () => (t = await tomar(roles, DOBLE_EN_A, aviso)))).toBe(false);
    expect(t).toMatchObject({ sale: true });
  });

  test.each([
    ["el cliente (como en una baja o x:cambiar-cuenta)", `SELECT 1 AS x FROM cliente WHERE id = '${A.id}' FOR UPDATE`],
    ["el pico (como «avisar» anotando)", `SELECT 1 AS x FROM aviso_pico WHERE cliente_id = '${A.id}' FOR UPDATE`],
  ])("con %s tomado no sale, sin razón ni cambio", async (_caso, sql) => {
    const aviso = await alerta(roles);
    let t: Tomado | undefined;
    expect(await conFilaTomada(otro, sql, async () => (t = await tomar(roles, DOBLE_EN_A, aviso)))).toBe(false);
    expect(t).toMatchObject({ sale: false, motivo: null, cambio: false });
    expect(await mensajes()).toBe(0);
  });

  test("con su fila de envío tomada no espera", async () => {
    const aviso = await alerta(roles);
    await tomar(roles, DOBLE_EN_A, aviso, { alerta: 0 });
    let t: Tomado | undefined;
    expect(await conFilaTomada(otro, "SELECT 1 AS x FROM aviso_envio FOR UPDATE",
      async () => (t = await tomar(roles, DOBLE_EN_A, aviso)))).toBe(false);
    expect(t).toMatchObject({ sale: false, motivo: null });
  });

  test("el candado se pide solo si cabe: con el tope gastado no se espera", async () => {
    const aviso = await alerta(roles);
    let t: Tomado | undefined;
    expect(await conFilaTomada(otro, CANDADO, async () => (t = await tomar(roles, DOBLE_EN_A, aviso, { alerta: 0 }))))
      .toBe(false);
    expect(t).toMatchObject({ motivo: "tope" });
    expect(await conFilaTomada(otro, CANDADO, async () => (t = await tomar(roles, DOBLE_EN_A, aviso)))).toBe(true);
    expect(t).toMatchObject({ sale: true });
  });

  test("revisar no espera por una fila tomada: deja el aviso entero para después", async () => {
    const aviso = await alerta(roles);
    await tomar(roles, DOBLE_EN_A, aviso, { alerta: 0 });
    await roles.arranque.$executeRawUnsafe("UPDATE aviso_pico SET cerrado_en = clock_timestamp()");
    expect(await conFilaTomada(otro, "SELECT 1 AS x FROM aviso_envio FOR UPDATE", () => revisar(roles))).toBe(false);
    expect(await contar(roles.arranque, "aviso_cola", "terminado_en IS NOT NULL")).toBe(0);
    await revisar(roles);
    expect(await contar(roles.arranque, "aviso_cola", "terminado_en IS NOT NULL")).toBe(1);
    expect(await contar(roles.arranque, "aviso_envio", "motivo = 'ya_no_seguia' AND usuario_id IS NOT NULL")).toBe(1);
  });
});
