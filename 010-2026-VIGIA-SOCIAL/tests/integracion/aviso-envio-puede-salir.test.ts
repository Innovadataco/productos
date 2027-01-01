/** Qué puede salir (plan §3.2): cada condición, a los dos lados. Con el rol real del agente. Datos inventados. */
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import {
  AJENA, conectarRoles, contar, DOBLE, DOBLE_EN_A, forzar, OTRA, type Quien, type Roles, sembrarAvisos, soltarRoles,
} from "./apoyo/avisos";
import {
  A, alerta, B, CANAL, corte, destinosPara, envio, limpiar, pasar, revisar, tomar, ZONA,
} from "./apoyo/avisos-envio";
import { sembrarFilasX } from "./apoyo/conexion-x";

const OTRA_EN_A: Quien = { cliente: A.id, usuario: OTRA };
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

const terminado = (aviso: string) => contar(roles.arranque, "aviso_cola", `id = '${aviso}' AND terminado_en IS NOT NULL`);

/** Una autorización de X del cliente A, sin disparadores. */
async function conexion(estado: "vigente" | "cerrada") {
  await roles.arranque.$transaction(async (tx) => {
    await tx.$executeRawUnsafe("SET LOCAL session_replication_role = replica");
    await sembrarFilasX(tx, A, 0, estado);
  });
}

describe("alerta", () => {
  test("confirmada hace menos de 3 minutos sale, con la hora en que se abrió y su sobre", async () => {
    const aviso = await alerta(roles, A.id, { abiertoHace: "40 minutes", confirmadaHace: "170 seconds" });
    const t = await tomar(roles, DOBLE_EN_A, aviso);
    expect(t).toMatchObject({ sale: true, motivo: null, tipo: "alerta", intento: 1, llave_version: 1, dice_tope: null });
    expect(t.sobre).toMatchObject({ kid: "v1" });
    expect(Date.now() - t.desde!.getTime()).toBeGreaterThan(39 * 60_000);
    expect(await envio(roles, aviso, DOBLE)).toMatchObject({ estado: "enviando", motivo: null, intento: 1 });
    expect(await contar(roles.arranque, "aviso_mensaje", "resultado IS NULL AND frase IS NULL")).toBe(1);
  });

  test.each([
    ["hace más de 3 minutos", "190 seconds"],
    ["en el futuro", "-1 minute"],
  ])("confirmada %s no sale; queda la razón, se escribe una vez, y sale al confirmarse", async (_caso, confirmadaHace) => {
    const aviso = await alerta(roles, A.id, { confirmadaHace });
    expect(await tomar(roles, DOBLE_EN_A, aviso)).toMatchObject({ sale: false, motivo: "sin_confirmar", cambio: true });
    expect(await tomar(roles, DOBLE_EN_A, aviso)).toMatchObject({ sale: false, motivo: "sin_confirmar", cambio: false });
    await pasar(roles, "1 second");
    expect(await tomar(roles, DOBLE_EN_A, aviso)).toMatchObject({ sale: true });
  });

  test("un pico abierto antes de encender espera a «avisar» y sale una sola vez", async () => {
    await forzar(roles.arranque, "UPDATE aviso_encendido SET en = now() - interval '1 minute'");
    const aviso = await alerta(roles, A.id, { confirmadaHace: "2 minutes" });
    expect(await revisar(roles)).toEqual([{ aviso, tipo: "alerta", usuario: DOBLE }]);
    expect(await tomar(roles, DOBLE_EN_A, aviso)).toMatchObject({ sale: false, motivo: "sin_confirmar" });
    expect(await terminado(aviso)).toBe(0);
    await pasar(roles, "1 second");
    expect(await tomar(roles, DOBLE_EN_A, aviso)).toMatchObject({ sale: true });
    expect(await revisar(roles)).toEqual([]);
  });

  test("con el pico cerrado no sale: termina y queda la razón por persona", async () => {
    const aviso = await alerta(roles);
    await tomar(roles, DOBLE_EN_A, aviso, { alerta: 0 });
    await forzar(roles.arranque, "UPDATE aviso_pico SET cerrado_en = clock_timestamp()");
    expect(await tomar(roles, DOBLE_EN_A, aviso)).toMatchObject({ sale: false, motivo: "ya_no_seguia" });
    expect(await revisar(roles)).toEqual([]);
    expect(await terminado(aviso)).toBe(1);
    expect(await envio(roles, aviso, DOBLE)).toMatchObject({ estado: "pendiente", motivo: "ya_no_seguia" });
    expect(await tomar(roles, DOBLE_EN_A, aviso)).toMatchObject({ sale: false, motivo: null });
  });

  test("cerrado sin nadie intentado, la razón queda sin persona y no se repite", async () => {
    const aviso = await alerta(roles);
    await forzar(roles.arranque, "UPDATE aviso_pico SET cerrado_en = clock_timestamp()");
    await revisar(roles);
    await revisar(roles);
    expect(await contar(roles.arranque, "aviso_envio")).toBe(1);
    expect(await envio(roles, aviso, null)).toMatchObject({ motivo: "ya_no_seguia" });
  });
});

describe("corte", () => {
  test("posterior a encender, el último y sin conexión: sale con su hora", async () => {
    const aviso = await corte(roles);
    expect(await tomar(roles, DOBLE_EN_A, aviso)).toMatchObject({ sale: true, tipo: "corte" });
  });

  test("encolado antes de encender no sale", async () => {
    const aviso = await corte(roles, A.id, "2 hours");
    expect(await tomar(roles, DOBLE_EN_A, aviso)).toMatchObject({ sale: false, motivo: "anterior_a_encender" });
    expect(await revisar(roles)).toEqual([]);
    expect(await terminado(aviso)).toBe(1);
  });

  test("solo el más reciente del cliente", async () => {
    const viejo = await corte(roles, A.id, "20 minutes");
    const nuevo = await corte(roles, A.id, "5 minutes");
    expect(await tomar(roles, DOBLE_EN_A, viejo)).toMatchObject({ sale: false, motivo: "ya_no_seguia" });
    expect(await revisar(roles)).toEqual([{ aviso: nuevo, tipo: "corte", usuario: DOBLE }]);
    expect(await terminado(viejo)).toBe(1);
    expect(await terminado(nuevo)).toBe(0);
  });

  test.each([
    ["vigente, aunque se confirmara antes", "vigente", "- interval '1 day'"],
    ["cerrada y confirmada después", "cerrada", ""],
  ] as const)("con una conexión %s no sale", async (_caso, estado, cuando) => {
    const aviso = await corte(roles);
    await conexion(estado);
    await forzar(roles.arranque, `UPDATE x_autorizacion SET confirmada_en = now() ${cuando}`);
    expect(await tomar(roles, DOBLE_EN_A, aviso)).toMatchObject({ sale: false, motivo: "ya_no_seguia" });
    await revisar(roles);
    expect(await terminado(aviso)).toBe(1);
  });

  test("una conexión cerrada y confirmada antes del corte no lo calla", async () => {
    const aviso = await corte(roles);
    await conexion("cerrada");
    await forzar(roles.arranque, "UPDATE x_autorizacion SET confirmada_en = now() - interval '1 day'");
    expect(await tomar(roles, DOBLE_EN_A, aviso)).toMatchObject({ sale: true });
  });

  test("una hora de confirmación futura ya guardada no lo calla", async () => {
    const aviso = await corte(roles);
    await conexion("cerrada");
    await forzar(roles.arranque, "UPDATE x_autorizacion SET confirmada_en = '9999-01-01'");
    expect(await revisar(roles)).toEqual([{ aviso, tipo: "corte", usuario: DOBLE }]);
    expect(await tomar(roles, DOBLE_EN_A, aviso)).toMatchObject({ sale: true });
  });
});

describe("horario, destinatarios y encendido", () => {
  const horario = (desde: string, hasta: string) => forzar(roles.arranque,
    `UPDATE aviso_destino SET horario_desde = '${desde}', horario_hasta = '${hasta}'`);

  test("fuera de su horario espera; al abrirse sale", async () => {
    // En ZONA es cerca del mediodía.
    await horario("14:00", "19:00");
    const aviso = await alerta(roles);
    expect(await tomar(roles, DOBLE_EN_A, aviso)).toMatchObject({ sale: false, motivo: "fuera_de_horario" });
    await horario("09:00", "14:00");
    expect(await tomar(roles, DOBLE_EN_A, aviso)).toMatchObject({ sale: true });
  });

  test("sin destinatarios queda la razón, sin persona; al haber uno, sale", async () => {
    await forzar(roles.arranque, "DELETE FROM aviso_destino");
    const [a, c] = [await alerta(roles), await corte(roles)];
    expect(await revisar(roles)).toEqual([]);
    expect(await revisar(roles)).toEqual([]);
    for (const aviso of [a, c]) expect(await envio(roles, aviso, null)).toMatchObject({ motivo: "sin_destinatarios" });
    expect(await contar(roles.arranque, "aviso_envio")).toBe(2);
    await destinosPara(roles, OTRA_EN_A);
    expect((await revisar(roles)).map((f) => f.aviso)).toEqual([a, c]);
  });

  test("las alertas van primero y solo las del cliente activo", async () => {
    await destinosPara(roles, OTRA_EN_A, { cliente: B.id, usuario: AJENA });
    const c = await corte(roles);
    const a = await alerta(roles);
    await alerta(roles, B.id);
    expect(await revisar(roles)).toEqual([
      { aviso: a, tipo: "alerta", usuario: DOBLE }, { aviso: a, tipo: "alerta", usuario: OTRA },
      { aviso: c, tipo: "corte", usuario: DOBLE }, { aviso: c, tipo: "corte", usuario: OTRA },
    ]);
    const deB = await alerta(roles, B.id);
    expect(await tomar(roles, DOBLE_EN_A, deB)).toMatchObject({ sale: false, motivo: null });
  });

  test("sin encender no sale nada; encender guarda la primera hora", async () => {
    await forzar(roles.arranque, "DELETE FROM aviso_encendido");
    const aviso = await alerta(roles);
    expect(await revisar(roles)).toEqual([]);
    expect(await tomar(roles, DOBLE_EN_A, aviso)).toMatchObject({ sale: false, motivo: null });
    const encender = async () => {
      const [f] = await roles.agente.$queryRawUnsafe<Array<{ en: Date }>>(
        `SELECT public.vs010_aviso_encender('${CANAL}') AS en`);
      return f!.en.getTime();
    };
    const primera = await encender();
    expect(await encender()).toBe(primera);
    await expect(roles.agente.$queryRawUnsafe("SELECT public.vs010_aviso_encender('real')"))
      .rejects.toThrow(/aviso_encendido_canal/);
  });

  test.each([
    ["un tope nulo", `'${CANAL}', '${ZONA}', NULL, 10, 300, 100, 5`],
    ["un tope negativo", `'${CANAL}', '${ZONA}', 60, -1, 300, 100, 5`],
    ["sin zona", `'${CANAL}', NULL, 60, 10, 300, 100, 5`],
  ])("con %s no sale: da error", async (_caso, argumentos) => {
    const aviso = await alerta(roles);
    await expect(roles.agente.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.cliente_id', ${A.id}::text, true)`;
      await tx.$queryRawUnsafe(`SELECT sale FROM public.vs010_aviso_envio_tomar('${aviso}', '${DOBLE}', ${argumentos})`);
    })).rejects.toThrow(/argumentos de envío/);
  });
});
