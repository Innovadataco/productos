/** Lo que «revisar» dice que acaba de escribir, para el registro: cada razón una vez, cuando la escribe o la cambia. */
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import {
  comoAgente, conectarRoles, contar, DOBLE, DOBLE_EN_A, forzar, OTRA, type Roles, sembrarAvisos, soltarRoles,
} from "./apoyo/avisos";
import {
  A, alerta, CANAL, corte, destinosPara, enviar, envio, envios, limpiar, pasar, revisarTodo, tomar,
} from "./apoyo/avisos-envio";
import { vaciarBase } from "./apoyo/limpieza";

let roles: Roles;

beforeAll(async () => {
  roles = conectarRoles();
  await vaciarBase(roles.arranque);
  await sembrarAvisos(roles.arranque);
});
beforeEach(() => limpiar(roles));
afterAll(() => soltarRoles(roles));

const cerrarPico = () =>
  forzar(roles.arranque, "UPDATE aviso_pico SET cerrado_en = greatest(clock_timestamp(), abierto_en)");

describe("las razones que devuelve «revisar»", () => {
  test("una pareja que toca va sin motivo", async () => {
    await destinosPara(roles, DOBLE_EN_A);
    const aviso = await alerta(roles);
    expect(await revisarTodo(roles)).toEqual([{ aviso, tipo: "alerta", usuario: DOBLE, motivo: null }]);
  });

  test("sin destinatarios: sin persona, y solo la primera vez", async () => {
    const aviso = await alerta(roles);
    expect(await revisarTodo(roles)).toEqual([{ aviso, tipo: "alerta", usuario: null, motivo: "sin_destinatarios" }]);
    expect(await revisarTodo(roles)).toEqual([]);
  });

  test("anterior a encender", async () => {
    await destinosPara(roles, DOBLE_EN_A);
    const aviso = await corte(roles, A.id, "2 hours");
    expect(await revisarTodo(roles)).toEqual([{ aviso, tipo: "corte", usuario: null, motivo: "anterior_a_encender" }]);
    expect(await revisarTodo(roles)).toEqual([]);
  });

  test("ya no seguía: una por cada persona que estaba pendiente", async () => {
    await destinosPara(roles, DOBLE_EN_A);
    const aviso = await alerta(roles);
    expect(await tomar(roles, DOBLE_EN_A, aviso, { alerta: 0 })).toMatchObject({ motivo: "tope" });
    await cerrarPico();
    expect(await revisarTodo(roles)).toEqual([{ aviso, tipo: "alerta", usuario: DOBLE, motivo: "ya_no_seguia" }]);
    expect(await revisarTodo(roles)).toEqual([]);
  });

  test("la que ya salió a todos no deja ninguna razón al cerrarse, ni la que no era de nadie", async () => {
    await destinosPara(roles, DOBLE_EN_A);
    const aviso = await alerta(roles);
    await comoAgente(roles, A.id, (tx) => tx.$executeRawUnsafe(`SELECT public.vs010_aviso_envio_sin_llave('${CANAL}')`));
    expect(await envios(roles, aviso, null)).toHaveLength(1);
    await enviar(roles, DOBLE_EN_A, aviso);
    await cerrarPico();
    expect(await revisarTodo(roles)).toEqual([]);
    expect(await envios(roles, aviso, null)).toEqual([]);
    expect(await envio(roles, aviso, DOBLE)).toMatchObject({ estado: "enviado", motivo: null });
    expect(await contar(roles.arranque, "aviso_cola", "terminado_en IS NOT NULL")).toBe(1);
  });

  test("si salió a unos y otro se quedó sin intento, queda la razón sin persona", async () => {
    await destinosPara(roles, DOBLE_EN_A, { cliente: A.id, usuario: OTRA });
    const aviso = await alerta(roles);
    await enviar(roles, DOBLE_EN_A, aviso);
    await cerrarPico();
    expect(await revisarTodo(roles)).toEqual([{ aviso, tipo: "alerta", usuario: null, motivo: "ya_no_seguia" }]);
  });

  test("un «enviando» abandonado es un incierto, y se dice una vez", async () => {
    await destinosPara(roles, DOBLE_EN_A);
    const aviso = await alerta(roles);
    expect(await tomar(roles, DOBLE_EN_A, aviso)).toMatchObject({ sale: true });
    expect(await revisarTodo(roles)).toEqual([]);
    await pasar(roles, "2 minutes");
    expect(await revisarTodo(roles)).toEqual([{ aviso, tipo: "alerta", usuario: DOBLE, motivo: "incierto" }]);
    expect(await revisarTodo(roles)).toEqual([]);
  });
});
