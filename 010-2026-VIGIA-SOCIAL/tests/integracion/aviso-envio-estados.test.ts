/** Estados y reintentos (plan §3.3): fallas, inciertos, respuestas tardías, abandonados y número nuevo. Datos inventados. */
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import {
  conectarRoles, contar, DOBLE, DOBLE_EN_A, forzar, type Roles, sembrarAvisos, soltarRoles,
} from "./apoyo/avisos";
import {
  A, alerta, B, CANAL, cerrar, conAgenteAbierto, corte, destinosPara, enviar, envio, limpiar, pasar, revisar, tomar, tomarEn,
} from "./apoyo/avisos-envio";

let roles: Roles;

beforeAll(async () => {
  roles = conectarRoles();
  await sembrarAvisos(roles.arranque);
});
beforeEach(async () => {
  await limpiar(roles);
  await destinosPara(roles, DOBLE_EN_A);
});
afterAll(() => soltarRoles(roles));

const deDoble = (aviso: string) => envio(roles, aviso, DOBLE);
const nuevoNumero = () => forzar(roles.arranque, "UPDATE aviso_destino SET confirmado_en = clock_timestamp()");

test("enviado no vuelve a salir", async () => {
  const aviso = await alerta(roles);
  await enviar(roles, DOBLE_EN_A, aviso);
  expect(await deDoble(aviso)).toMatchObject({ estado: "enviado", motivo: null, en_min: null });
  expect(await revisar(roles)).toEqual([]);
  expect(await tomar(roles, DOBLE_EN_A, aviso)).toMatchObject({ sale: false, motivo: null });
  await nuevoNumero();
  expect(await revisar(roles)).toEqual([]);
});

test("una falla segura se reintenta a 1, 5, 15 y luego cada 30 minutos, más de 21 minutos", async () => {
  const aviso = await alerta(roles);
  for (const [n, minutos] of [1, 5, 15, 30, 30].entries()) {
    await enviar(roles, DOBLE_EN_A, aviso, "fallo");
    expect(await deDoble(aviso)).toMatchObject(
      { estado: "pendiente", motivo: "fallo_canal", fallas: n + 1, en_min: minutos, intento: n + 1 });
    await pasar(roles, `${minutos - 1} minutes 50 seconds`);
    expect(await revisar(roles)).toEqual([]);
    expect(await tomar(roles, DOBLE_EN_A, aviso)).toMatchObject({ sale: false, motivo: null });
    await pasar(roles, "11 seconds");
    expect(await revisar(roles)).toHaveLength(1);
  }
  expect(await contar(roles.arranque, "aviso_mensaje", "resultado = 'fallo'")).toBe(5);
});

test("una falla definitiva sale una vez; con un número confirmado después, empieza de cero", async () => {
  const aviso = await alerta(roles);
  await enviar(roles, DOBLE_EN_A, aviso, "fallo");
  await pasar(roles, "2 minutes");
  const t = await tomar(roles, DOBLE_EN_A, aviso);
  expect(await cerrar(roles, A.id, t, "fallo", true)).toBe(true);
  expect(await deDoble(aviso)).toMatchObject({ estado: "fallo", motivo: "numero_invalido", en_min: null });
  await pasar(roles, "1 hour");
  expect(await revisar(roles)).toEqual([]);
  await nuevoNumero();
  expect(await revisar(roles)).toHaveLength(1);
  expect(await tomar(roles, DOBLE_EN_A, aviso)).toMatchObject({ sale: true, intento: 3 });
  expect(await deDoble(aviso)).toMatchObject({ estado: "enviando", fallas: 0, inciertos: 0 });
});

describe("incierto", () => {
  test.each([["alerta", 2], ["corte", 10]] as const)("la %s se repite una vez a los %i minutos", async (tipo, minutos) => {
    const aviso = tipo === "alerta" ? await alerta(roles) : await corte(roles);
    await enviar(roles, DOBLE_EN_A, aviso, "incierto");
    expect(await deDoble(aviso)).toMatchObject({ estado: "pendiente", motivo: "incierto", inciertos: 1, en_min: minutos });
    await pasar(roles, `${minutos - 1} minutes 50 seconds`);
    expect(await revisar(roles)).toEqual([]);
    await pasar(roles, "11 seconds");
    await enviar(roles, DOBLE_EN_A, aviso, "incierto");
    expect(await deDoble(aviso)).toMatchObject({ estado: "incierto", motivo: "incierto", inciertos: 2, en_min: null });
    await nuevoNumero();
    await pasar(roles, "1 hour");
    expect(await revisar(roles)).toEqual([]);
  });

  test("las fallas y los inciertos se cuentan aparte", async () => {
    const aviso = await alerta(roles);
    for (const r of ["fallo", "incierto", "fallo"] as const) {
      await enviar(roles, DOBLE_EN_A, aviso, r);
      await pasar(roles, "1 hour");
    }
    expect(await deDoble(aviso)).toMatchObject({ estado: "pendiente", fallas: 2, inciertos: 1 });
  });
});

describe("abandonado y tardío", () => {
  test("«enviando» de menos de un minuto se respeta; de más, cualquier pasada lo declara incierto", async () => {
    const aviso = await alerta(roles);
    const viejo = await tomar(roles, DOBLE_EN_A, aviso);
    await pasar(roles, "50 seconds");
    await revisar(roles);
    expect(await deDoble(aviso)).toMatchObject({ estado: "enviando" });
    await pasar(roles, "11 seconds");
    await revisar(roles);
    expect(await deDoble(aviso)).toMatchObject({ estado: "pendiente", motivo: "incierto", inciertos: 1 });
    expect(await contar(roles.arranque, "aviso_mensaje", "resultado = 'incierto'")).toBe(1);
    await pasar(roles, "2 minutes");
    const nuevo = await tomar(roles, DOBLE_EN_A, aviso);
    expect(nuevo).toMatchObject({ sale: true, intento: 2 });
    // La respuesta del primero llega tarde: no pisa al segundo.
    expect(await cerrar(roles, A.id, viejo, "enviado")).toBe(false);
    expect(await deDoble(aviso)).toMatchObject({ estado: "enviando", intento: 2 });
    expect(await cerrar(roles, A.id, nuevo, "enviado")).toBe(true);
    expect(await cerrar(roles, A.id, nuevo, "fallo")).toBe(false);
  });

  test.each(["fallo", "incierto"] as const)("si el pico se cerró en vuelo y vuelve %s, no promete otro intento",
    async (resultado) => {
      const aviso = await alerta(roles);
      const t = await tomar(roles, DOBLE_EN_A, aviso);
      await forzar(roles.arranque, "UPDATE aviso_pico SET cerrado_en = clock_timestamp()");
      await revisar(roles);
      expect(await contar(roles.arranque, "aviso_cola", "terminado_en IS NOT NULL")).toBe(1);
      expect(await cerrar(roles, A.id, t, resultado)).toBe(true);
      expect(await deDoble(aviso)).toMatchObject({ estado: "pendiente", motivo: "ya_no_seguia", en_min: null });
      expect(await contar(roles.arranque, "aviso_mensaje", `resultado = '${resultado}'`)).toBe(1);
    });

  test("otro cliente no cierra el envío, y un resultado que no existe da error", async () => {
    const aviso = await alerta(roles);
    const t = await tomar(roles, DOBLE_EN_A, aviso);
    expect(await cerrar(roles, B.id, t, "enviado")).toBe(false);
    await expect(cerrar(roles, A.id, t, "otro" as "enviado")).rejects.toThrow(/resultado no existe/);
    expect(await deDoble(aviso)).toMatchObject({ estado: "enviando" });
  });
});

describe("número o llave que no abre", () => {
  test("en la misma transacción no cuenta, queda la razón y se reintenta en 30 minutos", async () => {
    const aviso = await alerta(roles);
    await conAgenteAbierto(roles, A.id, async (tx) => {
      const t = await tomarEn(tx, aviso, DOBLE);
      await tx.$executeRawUnsafe(`SELECT public.vs010_aviso_envio_no_abre('${t.envio}', ${t.intento})`);
    }, async () => {});
    expect(await deDoble(aviso)).toMatchObject({ estado: "pendiente", motivo: "numero_no_abre", en_min: 30 });
    expect(await contar(roles.arranque, "aviso_mensaje")).toBe(0);
    expect(await revisar(roles)).toEqual([]);
    await nuevoNumero();
    expect(await revisar(roles)).toHaveLength(1);
    expect(await tomar(roles, DOBLE_EN_A, aviso)).toMatchObject({ sale: true });
  });

  test("otro cliente no lo devuelve a la espera", async () => {
    const t = await tomar(roles, DOBLE_EN_A, await alerta(roles));
    await conAgenteAbierto(roles, B.id, async (tx) => {
      await tx.$executeRawUnsafe(`SELECT public.vs010_aviso_envio_no_abre('${t.envio}', ${t.intento})`);
    }, async () => {});
    expect(await contar(roles.arranque, "aviso_envio", "estado = 'enviando'")).toBe(1);
    expect(await contar(roles.arranque, "aviso_mensaje")).toBe(1);
  });

  test("sin la llave del cliente, cada aviso vivo dice por qué; los terminados no", async () => {
    const [muerto, a, c] = [await alerta(roles), await alerta(roles), await corte(roles)];
    const sinLlave = () => roles.agente.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.cliente_id', ${A.id}::text, true)`;
      await tx.$executeRawUnsafe(`SELECT public.vs010_aviso_envio_sin_llave('${CANAL}')`);
    });
    await sinLlave();
    await sinLlave();
    expect(await contar(roles.arranque, "aviso_envio", "motivo = 'llave_no_abre' AND usuario_id IS NULL")).toBe(2);
    for (const aviso of [a, c]) expect(await envio(roles, aviso, null)).toMatchObject({ motivo: "llave_no_abre" });
    expect(await envio(roles, muerto, null)).toBeUndefined();
  });
});
