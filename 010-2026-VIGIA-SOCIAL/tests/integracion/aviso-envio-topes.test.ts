/** Los topes y «Hoy ya no le enviaré más mensajes» (plan §3.3 y §7). Con el rol real del agente. Datos inventados. */
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import {
  AJENA, conectarRoles, consultar, contar, DOBLE, DOBLE_EN_A, forzar, OTRA, type Quien, type Roles, sembrarAvisos,
  soltarRoles, uuid,
} from "./apoyo/avisos";
import {
  A, alerta, B, cerrar, corte, destinosPara, enviar, envio, limpiar, pasar, type Resultado, revisar, tomar, ZONA,
} from "./apoyo/avisos-envio";

const OTRA_EN_A: Quien = { cliente: A.id, usuario: OTRA };
const DOBLE_EN_B: Quien = { cliente: B.id, usuario: DOBLE };
const AJENA_EN_B: Quien = { cliente: B.id, usuario: AJENA };
let roles: Roles;

beforeAll(async () => {
  roles = conectarRoles();
  await sembrarAvisos(roles.arranque);
});
beforeEach(() => limpiar(roles));
afterAll(() => soltarRoles(roles));

const TOPE = { sale: false, motivo: "tope" };
/** Pasó el día del cliente: lo guardado se corre uno atrás. */
const otroDia = () => forzar(roles.arranque,
  "UPDATE aviso_mensaje SET dia = dia - 1, en = en - interval '25 hours', callado_hasta = callado_hasta - interval '1 day'");

describe("el tope del cliente y el de todos", () => {
  beforeEach(() => destinosPara(roles, DOBLE_EN_A, AJENA_EN_B));

  test("el tope del día es de mensajes: cuentan enviando, inciertos y repeticiones; no las fallas seguras", async () => {
    const aviso = await alerta(roles);
    await enviar(roles, DOBLE_EN_A, aviso, "fallo", { alerta: 2 });
    await pasar(roles, "2 minutes");
    await enviar(roles, DOBLE_EN_A, aviso, "incierto", { alerta: 2 });
    await pasar(roles, "2 minutes");
    await enviar(roles, DOBLE_EN_A, aviso, "enviado", { alerta: 3 });
    const otro = await alerta(roles);
    expect(await tomar(roles, DOBLE_EN_A, otro, { alerta: 2 })).toMatchObject(TOPE);
    expect(await tomar(roles, DOBLE_EN_A, otro, { alerta: 3 })).toMatchObject({ sale: true });
    const tercero = await alerta(roles);
    expect(await tomar(roles, DOBLE_EN_A, tercero, { alerta: 3 })).toMatchObject(TOPE);
  });

  test("gastado el total, salen los reservados de cada cliente y no más", async () => {
    await enviar(roles, DOBLE_EN_A, await alerta(roles), "enviado", { totalAlerta: 1, reserva: 0 });
    const b1 = await alerta(roles, B.id);
    expect(await tomar(roles, AJENA_EN_B, b1, { totalAlerta: 1, reserva: 0 })).toMatchObject(TOPE);
    await enviar(roles, AJENA_EN_B, b1, "enviado", { totalAlerta: 1, reserva: 1 });
    expect(await tomar(roles, AJENA_EN_B, await alerta(roles, B.id), { totalAlerta: 1, reserva: 1 })).toMatchObject(TOPE);
  });

  test("los cortes tienen su tope y su total, sin reserva; las alertas no los gastan", async () => {
    await enviar(roles, DOBLE_EN_A, await alerta(roles), "enviado");
    await enviar(roles, DOBLE_EN_A, await corte(roles), "enviado", { corte: 1, totalCorte: 2 });
    expect(await tomar(roles, DOBLE_EN_A, await corte(roles, A.id, "1 minute"), { corte: 1 })).toMatchObject(TOPE);
    await enviar(roles, AJENA_EN_B, await corte(roles, B.id), "enviado", { corte: 1, totalCorte: 2 });
    expect(await tomar(roles, AJENA_EN_B, await corte(roles, B.id, "1 minute"), { totalCorte: 2, reserva: 5 }))
      .toMatchObject(TOPE);
  });

  test("el total es de 24 horas corridas", async () => {
    await enviar(roles, DOBLE_EN_A, await alerta(roles), "enviado");
    const b = await alerta(roles, B.id);
    await forzar(roles.arranque, "UPDATE aviso_mensaje SET en = now() - interval '23 hours 59 minutes'");
    expect(await tomar(roles, AJENA_EN_B, b, { totalAlerta: 1, reserva: 0 })).toMatchObject(TOPE);
    await forzar(roles.arranque, "UPDATE aviso_mensaje SET en = now() - interval '24 hours 1 minute'");
    expect(await tomar(roles, AJENA_EN_B, b, { totalAlerta: 1, reserva: 0 })).toMatchObject({ sale: true });
  });

  test("el día es el de la zona de cada cliente", async () => {
    // Siempre en fechas distintas: van 26 horas una de otra.
    const [este, oeste] = ["Pacific/Kiritimati", "Etc/GMT+12"];
    for (const [quien, zona] of [[DOBLE_EN_A, este], [AJENA_EN_B, oeste]] as const) {
      const t = await tomar(roles, quien, await alerta(roles, quien.cliente), { alerta: 1 }, zona);
      expect(t).toMatchObject({ sale: true });
    }
    const dias = await consultar<{ n: number }>(roles.arranque, "SELECT count(DISTINCT dia)::int AS n FROM aviso_mensaje");
    expect(dias).toEqual([{ n: 2 }]);
    // A otra persona: a la primera ya se le dijo «Hoy ya no».
    await destinosPara(roles, OTRA_EN_A);
    const aviso = await alerta(roles);
    expect(await tomar(roles, OTRA_EN_A, aviso, { alerta: 1 }, este)).toMatchObject(TOPE);
    // En la otra zona es otro día: cabe.
    expect(await tomar(roles, OTRA_EN_A, aviso, { alerta: 1 }, oeste)).toMatchObject({ sale: true });
  });

  test("lo callado por el tope no se pierde: al día siguiente sale lo que siga siendo cierto", async () => {
    // El corte primero: después de «Hoy ya no» no saldría.
    await enviar(roles, DOBLE_EN_A, await corte(roles, A.id, "20 minutes"), "enviado", { corte: 1 });
    await enviar(roles, DOBLE_EN_A, await alerta(roles), "enviado", { alerta: 1 });
    const [a, c] = [await alerta(roles), await corte(roles)];
    expect(await tomar(roles, DOBLE_EN_A, a, { alerta: 1 })).toMatchObject(TOPE);
    expect(await tomar(roles, DOBLE_EN_A, c, { corte: 1 })).toMatchObject(TOPE);
    await otroDia();
    await pasar(roles, "1 second");
    // El corte primero: la alerta de hoy vuelve a agotar el cupo y a decirlo.
    expect(await tomar(roles, DOBLE_EN_A, c, { corte: 1 })).toMatchObject({ sale: true });
    expect(await tomar(roles, DOBLE_EN_A, a, { alerta: 1 })).toMatchObject({ sale: true });
  });

  test("si no alcanza, cada uno que falta tiene su razón y no falta siempre el mismo", async () => {
    await destinosPara(roles, OTRA_EN_A);
    const primero = await alerta(roles);
    await enviar(roles, DOBLE_EN_A, primero, "enviado", { alerta: 2 });
    const segundo = await alerta(roles);
    expect((await revisar(roles)).map((f) => f.usuario)).toEqual([OTRA, DOBLE]);
    await enviar(roles, OTRA_EN_A, segundo, "enviado", { alerta: 2 });
    expect(await tomar(roles, DOBLE_EN_A, segundo, { alerta: 2 })).toMatchObject(TOPE);
    expect(await envio(roles, segundo, DOBLE)).toMatchObject({ estado: "pendiente", motivo: "tope" });
  });
});

describe("«Hoy ya no le enviaré más mensajes»", () => {
  test("se dice en el mensaje tras el cual no cabe otra ronda entera; antes no", async () => {
    await destinosPara(roles, DOBLE_EN_A, OTRA_EN_A);
    const aviso = await alerta(roles);
    // Caben 4: tras el segundo quedan 2, una ronda; tras el tercero queda 1.
    expect(await enviar(roles, DOBLE_EN_A, aviso, "enviado", { alerta: 4 })).toMatchObject({ dice_tope: null });
    expect(await enviar(roles, OTRA_EN_A, aviso, "enviado", { alerta: 4 })).toMatchObject({ dice_tope: null });
    const otro = await alerta(roles);
    expect(await enviar(roles, DOBLE_EN_A, otro, "enviado", { alerta: 4 })).toMatchObject({ dice_tope: "unica" });
  });

  test("con el total gastado cuenta la reserva; el corte no lo dice", async () => {
    await destinosPara(roles, DOBLE_EN_A);
    expect(await enviar(roles, DOBLE_EN_A, await alerta(roles), "enviado", { totalAlerta: 1, reserva: 2 }))
      .toMatchObject({ dice_tope: null });
    expect(await enviar(roles, DOBLE_EN_A, await alerta(roles), "enviado", { totalAlerta: 1, reserva: 2 }))
      .toMatchObject({ dice_tope: "unica" });
    await limpiar(roles);
    await destinosPara(roles, DOBLE_EN_A);
    expect(await enviar(roles, DOBLE_EN_A, await corte(roles), "enviado", { corte: 1 })).toMatchObject({ dice_tope: null });
  });

  test("calla ese cliente, también el corte y aunque se libere cupo; el otro cliente sigue llegando", async () => {
    await destinosPara(roles, DOBLE_EN_A, DOBLE_EN_B, OTRA_EN_A);
    const t = await enviar(roles, DOBLE_EN_A, await alerta(roles), "enviado", { alerta: 2 });
    expect(t).toMatchObject({ dice_tope: "una_cuenta" });
    const [a, c] = [await alerta(roles), await corte(roles)];
    expect(await tomar(roles, DOBLE_EN_A, a)).toMatchObject(TOPE);
    expect(await tomar(roles, DOBLE_EN_A, c)).toMatchObject(TOPE);
    // A otra persona del mismo cliente no se le dijo.
    expect(await tomar(roles, OTRA_EN_A, a)).toMatchObject({ sale: true });
    expect(await tomar(roles, DOBLE_EN_B, await alerta(roles, B.id))).toMatchObject({ sale: true });
    expect(await tomar(roles, DOBLE_EN_B, await corte(roles, B.id))).toMatchObject({ sale: true });
    await otroDia();
    await pasar(roles, "1 second");
    expect(await tomar(roles, DOBLE_EN_A, c)).toMatchObject({ sale: true });
  });

  test("el callado acaba al empezar el día siguiente del cliente", async () => {
    await destinosPara(roles, DOBLE_EN_A);
    await enviar(roles, DOBLE_EN_A, await alerta(roles), "enviado", { alerta: 1 });
    const [fila] = await consultar<{ hora: string; dias: number }>(roles.arranque, `SELECT
      to_char(callado_hasta AT TIME ZONE '${ZONA}', 'HH24:MI:SS') AS hora,
      (callado_hasta - en < interval '24 hours')::int AS dias FROM aviso_mensaje`);
    expect(fila).toEqual({ hora: "00:00:00", dias: 1 });
  });

  test.each([
    ["incierto", "cuenta como dicha", TOPE],
    ["fallo", "no se dijo", { sale: true }],
  ] as const)("si ese envío quedó en %s, %s", async (resultado, _caso, esperado) => {
    await destinosPara(roles, DOBLE_EN_A);
    const t = await enviar(roles, DOBLE_EN_A, await alerta(roles), resultado, { alerta: 2, totalAlerta: 1, reserva: 0 });
    expect(t).toMatchObject({ dice_tope: "unica" });
    expect(await tomar(roles, DOBLE_EN_A, await corte(roles))).toMatchObject(esperado);
  });

  // La única excepción a los topes: sin ella, con una sola persona la frase cae siempre en el último cupo y no se repetiría.
  test.each([
    ["el del cliente", { alerta: 1 }],
    ["el de todos y la reserva", { totalAlerta: 1, reserva: 0 }],
    ["los dos", { alerta: 1, totalAlerta: 1, reserva: 1 }],
  ])("su repetición sale con %s gastado, una sola vez y cuenta", async (_caso, topes) => {
    await destinosPara(roles, DOBLE_EN_A);
    const aviso = await alerta(roles);
    expect(await enviar(roles, DOBLE_EN_A, aviso, "incierto", topes)).toMatchObject({ dice_tope: "unica" });
    await destinosPara(roles, DOBLE_EN_B, OTRA_EN_A);
    await pasar(roles, "2 minutes");
    expect(await enviar(roles, DOBLE_EN_A, aviso, "incierto", topes)).toMatchObject({ intento: 2, dice_tope: "una_cuenta" });
    await pasar(roles, "1 hour");
    expect(await tomar(roles, DOBLE_EN_A, aviso, topes)).toMatchObject({ sale: false, motivo: null });
    // Queda uno por encima del tope, y nadie más pasa por eso: ni otra persona ni otro aviso.
    expect(await contar(roles.arranque, "aviso_mensaje", "resultado = 'incierto'")).toBe(2);
    expect(await tomar(roles, OTRA_EN_A, aviso, topes)).toMatchObject(TOPE);
    expect(await tomar(roles, DOBLE_EN_A, await alerta(roles), topes)).toMatchObject(TOPE);
  });

  test("si la repetición falla sin salir, se vuelve a intentar: todavía no se ha repetido", async () => {
    await destinosPara(roles, DOBLE_EN_A);
    const aviso = await alerta(roles);
    await enviar(roles, DOBLE_EN_A, aviso, "incierto", { alerta: 1 });
    await pasar(roles, "2 minutes");
    await enviar(roles, DOBLE_EN_A, aviso, "fallo", { alerta: 1 });
    await pasar(roles, "1 minute");
    expect(await enviar(roles, DOBLE_EN_A, aviso, "enviado", { alerta: 1 })).toMatchObject({ intento: 3, dice_tope: "unica" });
  });

  test("cambiar de número a mitad no da otra repetición", async () => {
    await destinosPara(roles, DOBLE_EN_A);
    const aviso = await alerta(roles);
    await enviar(roles, DOBLE_EN_A, aviso, "incierto", { alerta: 1 });
    await pasar(roles, "2 minutes");
    expect(await cerrar(roles, A.id, await tomar(roles, DOBLE_EN_A, aviso, { alerta: 1 }), "fallo", true)).toBe(true);
    // Un número nuevo empieza de cero: la repetición pendiente le sale a ese, y ahí se acaba.
    await pasar(roles, "1 minute");
    await forzar(roles.arranque, "UPDATE aviso_destino SET confirmado_en = clock_timestamp()");
    await enviar(roles, DOBLE_EN_A, aviso, "incierto", { alerta: 1 });
    await pasar(roles, "2 minutes");
    expect(await tomar(roles, DOBLE_EN_A, aviso, { alerta: 1 })).toMatchObject(TOPE);
  });

  test("la repetición de un incierto que no la dijo respeta el tope", async () => {
    await destinosPara(roles, DOBLE_EN_A);
    const aviso = await alerta(roles);
    expect(await enviar(roles, DOBLE_EN_A, aviso, "incierto")).toMatchObject({ dice_tope: null });
    await pasar(roles, "2 minutes");
    expect(await tomar(roles, DOBLE_EN_A, aviso, { alerta: 1 })).toMatchObject(TOPE);
  });

  test("con el pico ya cerrado no se repite", async () => {
    await destinosPara(roles, DOBLE_EN_A);
    const aviso = await alerta(roles);
    await enviar(roles, DOBLE_EN_A, aviso, "incierto", { alerta: 1 });
    await pasar(roles, "2 minutes");
    await forzar(roles.arranque, "UPDATE aviso_pico SET cerrado_en = clock_timestamp()");
    expect(await tomar(roles, DOBLE_EN_A, aviso, { alerta: 1 })).toMatchObject({ sale: false, motivo: "ya_no_seguia" });
  });

  describe("en otro día del cliente se arma de nuevo, sin excepción", () => {
    let aviso: string;
    beforeEach(async () => {
      await destinosPara(roles, DOBLE_EN_A);
      aviso = await alerta(roles);
      await enviar(roles, DOBLE_EN_A, aviso, "incierto", { alerta: 2, totalAlerta: 1, reserva: 0 });
      await otroDia();
      await pasar(roles, "2 minutes");
    });

    test("con cupo sale sin la frase y no calla ese día", async () => {
      expect(await tomar(roles, DOBLE_EN_A, aviso)).toMatchObject({ sale: true, intento: 2, dice_tope: null });
      expect(await tomar(roles, DOBLE_EN_A, await corte(roles))).toMatchObject({ sale: true });
    });

    test("si gasta el último cupo del día nuevo, lleva la frase de ese día", async () => {
      await destinosPara(roles, DOBLE_EN_B);
      expect(await tomar(roles, DOBLE_EN_A, aviso, { alerta: 1 })).toMatchObject({ sale: true, dice_tope: "una_cuenta" });
    });

    test("sin cupo en el día nuevo, no sale", async () => {
      await destinosPara(roles, OTRA_EN_A);
      await enviar(roles, OTRA_EN_A, aviso, "enviado", { alerta: 1 });
      expect(await tomar(roles, DOBLE_EN_A, aviso, { alerta: 1 })).toMatchObject(TOPE);
    });
  });
});

describe("cuál de las tres frases", () => {
  const C = uuid(503);
  const DOBLE_EN_C: Quien = { cliente: C, usuario: DOBLE };
  const miembro = (cliente: string) =>
    `INSERT INTO usuario_cliente (cliente_id, usuario_id, rol) VALUES ('${cliente}', '${DOBLE}', 'ejecutivo')`;
  /** Gasta el cupo de ese cliente en un mensaje a esa persona, que lleva la frase. */
  const callar = async (quien: Quien, resultado: Resultado = "enviado") =>
    (await enviar(roles, quien, await alerta(roles, quien.cliente), resultado, { alerta: 1 })).dice_tope;

  beforeAll(() => forzar(roles.arranque,
    `INSERT INTO cliente (id, nombre) VALUES ('${C}', 'Cliente Ficticio 3')`, miembro(C)));

  test("sin otros clientes, la única", async () => {
    await destinosPara(roles, DOBLE_EN_A, AJENA_EN_B);
    expect(await callar(DOBLE_EN_A)).toBe("unica");
  });

  test("con otros y ninguno callado, una cuenta; que otra persona esté callada ahí no cuenta", async () => {
    await destinosPara(roles, DOBLE_EN_A, DOBLE_EN_B, DOBLE_EN_C, AJENA_EN_B);
    await callar(AJENA_EN_B);
    expect(await callar(DOBLE_EN_A)).toBe("una_cuenta");
  });

  test("con unos callados y otros no, algunas cuentas; con todos callados, la única", async () => {
    await destinosPara(roles, DOBLE_EN_A, DOBLE_EN_B, DOBLE_EN_C);
    expect(await callar(DOBLE_EN_B)).toBe("una_cuenta");
    expect(await callar(DOBLE_EN_C)).toBe("algunas_cuentas");
    expect(await callar(DOBLE_EN_A)).toBe("unica");
  });

  test.each([
    ["enviado", "unica"],
    ["incierto", "unica"],
    ["fallo", "una_cuenta"],
  ] as const)("si el «hoy ya no» del otro quedó en %s, va %s", async (resultado, frase) => {
    await destinosPara(roles, DOBLE_EN_A, DOBLE_EN_B);
    await callar(DOBLE_EN_B, resultado);
    expect(await callar(DOBLE_EN_A)).toBe(frase);
  });

  test("el que se está enviando en el otro cuenta como callado", async () => {
    await destinosPara(roles, DOBLE_EN_A, DOBLE_EN_B);
    await tomar(roles, DOBLE_EN_B, await alerta(roles, B.id), { alerta: 1 });
    expect(await callar(DOBLE_EN_A)).toBe("unica");
  });

  test("callado ayer no cuenta", async () => {
    await destinosPara(roles, DOBLE_EN_A, DOBLE_EN_B);
    await callar(DOBLE_EN_B);
    await otroDia();
    expect(await callar(DOBLE_EN_A)).toBe("una_cuenta");
  });

  describe("con cada cliente en su zona, manda la hora en que acaba el día de cada uno", () => {
    // Siempre en fechas distintas: van 26 horas una de otra.
    const [este, oeste] = ["Pacific/Kiritimati", "Etc/GMT+12"];
    beforeEach(async () => {
      await destinosPara(roles, DOBLE_EN_A, DOBLE_EN_B);
      expect(await tomar(roles, DOBLE_EN_B, await alerta(roles, B.id), { alerta: 1 }, este)).toMatchObject({ sale: true });
    });
    const enElOeste = async () => tomar(roles, DOBLE_EN_A, await alerta(roles), { alerta: 1 }, oeste);

    test("sigue callado aunque su fecha sea otra", async () => {
      expect(await enElOeste()).toMatchObject({ dice_tope: "unica" });
    });

    test("ya no lo está si su día acabó, aunque su fecha sea la del que envía", async () => {
      await forzar(roles.arranque, `UPDATE aviso_mensaje SET callado_hasta = now() - interval '1 minute',
        dia = (now() AT TIME ZONE '${oeste}')::date`);
      expect(await enElOeste()).toMatchObject({ dice_tope: "una_cuenta" });
    });
  });

  test("un cliente dado de baja no cuenta", async () => {
    await destinosPara(roles, DOBLE_EN_A, DOBLE_EN_B);
    await forzar(roles.arranque, `UPDATE cliente SET estado = 'baja', baja_en = now() WHERE id = '${B.id}'`);
    expect(await callar(DOBLE_EN_A)).toBe("unica");
  });

  test("uno del que ya no es miembro tampoco", async () => {
    await destinosPara(roles, DOBLE_EN_A, DOBLE_EN_C);
    await forzar(roles.arranque, `DELETE FROM usuario_cliente WHERE cliente_id = '${C}'`);
    try {
      expect(await callar(DOBLE_EN_A)).toBe("unica");
    } finally {
      await forzar(roles.arranque, miembro(C));
    }
  });

  test.each([
    ["el único otro", [DOBLE_EN_B], "unica"],
    ["uno de los otros", [DOBLE_EN_B, DOBLE_EN_C], "algunas_cuentas"],
  ] as const)("la repetición elige otra vez: si entre las dos calló %s", async (_caso, otros, frase) => {
    await destinosPara(roles, DOBLE_EN_A, ...otros);
    const aviso = await alerta(roles);
    expect(await enviar(roles, DOBLE_EN_A, aviso, "incierto", { alerta: 1 })).toMatchObject({ dice_tope: "una_cuenta" });
    await callar(DOBLE_EN_B);
    await pasar(roles, "2 minutes");
    expect(await enviar(roles, DOBLE_EN_A, aviso, "enviado", { alerta: 1 })).toMatchObject({ intento: 2, dice_tope: frase });
  });
});
