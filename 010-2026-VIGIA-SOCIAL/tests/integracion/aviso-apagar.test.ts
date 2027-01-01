/** Apagar, los destinos que ve el agente, el horario, lo que se purga y el último mensaje al número anterior. */
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { evaluarIntentos } from "@/agente/aviso-destino/codigos";
import { destinosDe } from "@/agente/aviso-destino/destinos";
import { pedirCodigo, ponerHorario } from "@/avisos/web";
import { purgarAvisos } from "@/db/con-cliente";
import {
  A, ADMIN, AJENA, apagar, B, cerrar, comoAgente, comoPersona, conectarRoles, confirmar, consultar, contar, contexto,
  cruzar, despedidas, destinos, DOBLE, DOBLE_EN_A, emitir, escribir, estado, evaluar, forzar, llavero, OTRA, pedir,
  pedirYEmitir, type Quien, type Roles, sembrarAvisos, soltarRoles, uuid, vaciarAvisos,
} from "./apoyo/avisos";
import { interponer } from "./apoyo/transacciones";
import { numeroDePrueba, REGLA_DE_PRUEBA } from "../apoyo/numeros";

const DOBLE_EN_B: Quien = { cliente: B.id, usuario: DOBLE };
const OTRA_EN_A: Quien = { cliente: A.id, usuario: OTRA };
const AJENA_EN_B: Quien = { cliente: B.id, usuario: AJENA };

let roles: Roles;

beforeAll(async () => {
  roles = conectarRoles();
  await sembrarAvisos(roles.arranque);
});
beforeEach(() => vaciarAvisos(roles.arranque));
afterAll(() => soltarRoles(roles));

const numeros = async (cliente: string) => (await destinos(roles, cliente)).map((d) => d.numero);
const despedidos = async (cliente: string) => (await despedidas(roles, cliente)).map((d) => d.numero);

describe("apagar", () => {
  test("desde un cliente apaga todos y borra el número; los conteos y la aceptación quedan", async () => {
    await confirmar(roles, DOBLE_EN_A, 12);
    await confirmar(roles, DOBLE_EN_B, 13);
    await confirmar(roles, OTRA_EN_A, 14);
    await pedirYEmitir(roles, DOBLE_EN_B, 15);
    const aceptaciones = await contar(roles.arranque, "aviso_aceptacion");
    await apagar(roles, DOBLE_EN_A);

    expect(await numeros(A.id)).toEqual([numeroDePrueba(14)]);
    expect(await numeros(B.id)).toEqual([]);
    expect(await contar(roles.arranque, "aviso_solicitud", `usuario_id = '${DOBLE}' AND (estado <> 'anulada'
      OR num_nonnulls(numero_sobre, llave_version, numero_huella, codigo_huella, ultimos) > 0)`)).toBe(0);
    expect(await contar(roles.arranque, "aviso_solicitud", `usuario_id = '${DOBLE}' AND emitida_en IS NOT NULL`)).toBe(3);
    expect(await contar(roles.arranque, "aviso_tope", "clase = 'codigo'")).toBe(4);
    expect(await contar(roles.arranque, "aviso_aceptacion")).toBe(aceptaciones);
    expect(await contar(roles.arranque, "auditoria_cuenta", `accion = 'AVISOS_APAGADOS' AND usuario_id = '${DOBLE}'`))
      .toBe(1);
  });

  test("responde y audita igual con cero, uno o dos clientes", async () => {
    // Lo que contesta la base, no lo que devuelve `apagarAvisos`, que no devuelve nada.
    const responde = () => comoPersona(roles, DOBLE_EN_A, (tx) =>
      tx.$queryRaw`SELECT public.vs010_aviso_apagar()::text AS respuesta`);
    const respuestas = [await responde()];
    await confirmar(roles, DOBLE_EN_A, 12);
    respuestas.push(await responde());
    await confirmar(roles, DOBLE_EN_A, 12);
    await confirmar(roles, DOBLE_EN_B, 12);
    respuestas.push(await responde());
    expect(respuestas).toEqual(Array(3).fill([{ respuesta: "" }]));
    expect(await contar(roles.arranque, "auditoria_cuenta", "accion = 'AVISOS_APAGADOS'")).toBe(3);
  });

  test("después de apagar no hay número que reutilizar", async () => {
    await confirmar(roles, DOBLE_EN_A, 12);
    await apagar(roles, DOBLE_EN_A);
    await expect(pedir(roles, DOBLE_EN_A, null)).rejects.toThrow(/aviso_sin_numero/);
  });

  test("sin una sesión en uso, se niega", async () => {
    await expect(comoPersona(roles, { cliente: A.id, usuario: uuid(77) }, (tx) =>
      tx.$executeRawUnsafe("SELECT public.vs010_aviso_apagar()"))).rejects.toThrow(/VS001/);
  });
});

describe("apagar contra lo que va en curso", () => {
  test("apagar entre que el agente atiende y emite, con una vieja sin purgar: nadie muere y no queda número", async () => {
    await pedir(roles, DOBLE_EN_A, 12);
    await forzar(roles.arranque, "UPDATE aviso_solicitud SET pedida_en = now() - interval '25 hours'");
    await pedir(roles, DOBLE_EN_A, 13);
    let otro: Promise<void> = Promise.resolve();
    const db = {
      $transaction: ((fn: (tx: unknown) => Promise<unknown>, opciones: object) =>
        roles.agente.$transaction((tx) => fn(interponer(tx, {
          despues: async (sql) => {
            if (!sql.includes("por_atender")) return;
            otro = apagar(roles, DOBLE_EN_A);
            otro.catch(() => undefined);
            await new Promise((r) => setTimeout(r, 300));
          },
        })), opciones)) as never,
    };
    expect(await emitir(roles, A.id, { db })).toEqual([]);
    await expect(otro).resolves.toBeUndefined();
    expect(await contar(roles.arranque, "aviso_solicitud", "numero_sobre IS NOT NULL")).toBe(0);
  });

  test("una solicitud con la transacción abierta no sobrevive", async () => {
    const espero = await cruzar(
      (sostener) => comoPersona(roles, DOBLE_EN_A, async (tx) => {
        await pedirCodigo(tx, contexto(DOBLE_EN_A), llavero, numeroDePrueba(12), REGLA_DE_PRUEBA);
        await sostener();
      }),
      () => apagar(roles, DOBLE_EN_B),
    );
    expect(espero).toBe(true);
    expect(await contar(roles.arranque, "aviso_solicitud", "numero_sobre IS NOT NULL")).toBe(0);
  });

  test("un evaluar a la vez no deja un destino vivo", async () => {
    const { solicitud, codigo } = await pedirYEmitir(roles, DOBLE_EN_A, 12);
    await escribir(roles, DOBLE_EN_A, solicitud, codigo!);
    const espero = await cruzar(
      (sostener) => comoAgente(roles, A.id, async (tx) => {
        await evaluarIntentos(tx);
        await sostener();
      }),
      () => apagar(roles, DOBLE_EN_A),
    );
    expect(espero).toBe(true);
    expect(await contar(roles.arranque, "aviso_destino")).toBe(0);
    expect(await contar(roles.arranque, "aviso_despedida")).toBe(1);
  });
});

describe("los destinos del agente", () => {
  test("solo los confirmados y del cliente activo", async () => {
    await confirmar(roles, DOBLE_EN_A, 12);
    await confirmar(roles, AJENA_EN_B, 13);
    await pedirYEmitir(roles, OTRA_EN_A, 14);
    expect(await numeros(A.id)).toEqual([numeroDePrueba(12)]);
    expect(await numeros(B.id)).toEqual([numeroDePrueba(13)]);
  });

  test.each([
    ["de baja", `UPDATE usuario SET estado = 'baja' WHERE id = '${OTRA}'`,
      `UPDATE usuario SET estado = 'activo' WHERE id = '${OTRA}'`],
    ["que ya no es miembro", `DELETE FROM usuario_cliente WHERE usuario_id = '${OTRA}'`,
      `INSERT INTO usuario_cliente (cliente_id, usuario_id, rol) VALUES ('${A.id}', '${OTRA}', 'ejecutivo')`],
  ])("una persona %s deja de serlo", async (_caso, quitar, reponer) => {
    await confirmar(roles, OTRA_EN_A, 14);
    await forzar(roles.arranque, quitar);
    try {
      expect(await destinos(roles, A.id)).toEqual([]);
    } finally {
      await forzar(roles.arranque, reponer);
    }
    expect(await destinos(roles, A.id)).toHaveLength(1);
  });

  test("de un cliente de baja no se entrega nada", async () => {
    await confirmar(roles, DOBLE_EN_A, 12);
    await forzar(roles.arranque, `UPDATE cliente SET estado = 'baja' WHERE id = '${A.id}'`);
    try {
      await expect(destinos(roles, A.id)).rejects.toThrow(/no hay un cliente activo/);
    } finally {
      await forzar(roles.arranque, `UPDATE cliente SET estado = 'activo' WHERE id = '${A.id}'`);
    }
  });

  test("un sobre que no abre se omite y se registra solo con ids", async () => {
    await confirmar(roles, DOBLE_EN_A, 12);
    await forzar(roles.arranque, `UPDATE aviso_destino
      SET numero_sobre = numero_sobre || '{"tag":"AAAAAAAAAAAAAAAAAAAAAA=="}'::jsonb`);
    const registrado: unknown[] = [];
    const vistos = await comoAgente(roles, A.id, (tx) =>
      destinosDe(tx, A.id, llavero, { registrar: (...args) => void registrado.push(args), entorno: {} }));
    expect(vistos).toEqual([]);
    expect(registrado).toEqual([["aviso_sobre_no_abre", { cliente: A.id, usuario: DOBLE }]]);
  });
});

test("la zona que se entrega es la del cliente", async () => {
  await confirmar(roles, DOBLE_EN_A, 12);
  await confirmar(roles, DOBLE_EN_B, 13);
  await forzar(roles.arranque, `INSERT INTO parametro (cliente_id, clave, valor, version, autor_id, motivo)
    VALUES ('${A.id}', 'zona_horaria', '"America/Lima"', 1, '${DOBLE}', 'prueba')`);
  try {
    expect(await destinos(roles, A.id)).toMatchObject([{ zona: "America/Lima" }]);
    expect(await destinos(roles, B.id)).toMatchObject([{ zona: "America/Bogota" }]);
  } finally {
    await forzar(roles.arranque, "DELETE FROM parametro WHERE motivo = 'prueba'");
  }
});

test("la base entrega destinos y despedidas solo del cliente activo", async () => {
  const filas = (funcion: string) => comoAgente(roles, A.id, (tx) =>
    tx.$queryRawUnsafe(`SELECT usuario::text AS u FROM public.${funcion}()`));
  await confirmar(roles, DOBLE_EN_A, 12);
  await confirmar(roles, AJENA_EN_B, 13);
  expect(await filas("vs010_aviso_destinos")).toEqual([{ u: DOBLE }]);
  await apagar(roles, DOBLE_EN_A);
  await apagar(roles, AJENA_EN_B);
  expect(await filas("vs010_aviso_despedidas")).toEqual([{ u: DOBLE }]);
});

describe("el horario", () => {
  const poner = (quien: Quien, horario: { desde: string; hasta: string } | null) =>
    comoPersona(roles, quien, (tx) => ponerHorario(tx, horario));

  test("se guarda, se entrega con la zona y no filtra; al cambiar de número se conserva", async () => {
    await confirmar(roles, DOBLE_EN_A, 12);
    await poner(DOBLE_EN_A, { desde: "06:00", hasta: "10:00" });
    expect((await estado(roles, DOBLE_EN_A)).destino?.horario).toEqual({ desde: "06:00", hasta: "10:00" });
    expect(await destinos(roles, A.id)).toMatchObject([{ horario: { desde: "06:00", hasta: "10:00" } }]);
    await confirmar(roles, DOBLE_EN_A, 13);
    expect(await destinos(roles, A.id)).toMatchObject([{ horario: { desde: "06:00", hasta: "10:00" } }]);
    await poner(DOBLE_EN_A, null);
    expect(await destinos(roles, A.id)).toMatchObject([{ horario: null }]);
  });

  test("con la sesión de una persona, el cambio de horario de otra da cero filas y no se audita", async () => {
    await confirmar(roles, DOBLE_EN_A, 12);
    await confirmar(roles, OTRA_EN_A, 14);
    const cambiadas = await comoPersona(roles, DOBLE_EN_A, async (tx) => {
      // Aunque fije la variable vieja con la otra persona: quién es lo dice el pase.
      await tx.$executeRaw`SELECT set_config('app.usuario_id', ${OTRA}::text, true)`;
      return tx.$executeRaw`UPDATE aviso_destino SET horario_desde = '06:00'::time, horario_hasta = '10:00'::time
        WHERE usuario_id = ${OTRA}::text::uuid`;
    });
    expect(cambiadas).toBe(0);
    expect((await estado(roles, OTRA_EN_A)).destino?.horario).toBeNull();
    expect(await contar(roles.arranque, "auditoria", "accion = 'AVISO_HORARIO_CAMBIADO'")).toBe(0);
    expect(await contar(roles.arranque, "auditoria_cuenta", "accion = 'AVISO_HORARIO_CAMBIADO'")).toBe(0);
  });

  test.each([null, { desde: "06:00", hasta: "22:00" }])("sin número confirmado no se guarda (%j)", async (horario) => {
    await expect(poner(DOBLE_EN_A, horario)).rejects.toThrow(/número confirmado/);
  });

  test.each([["6:00", "22:00"], ["06:00", "24:00"], ["22:00", "06:00"], ["06:00", "06:00"]])(
    "de %s a %s se rechaza", async (desde, hasta) => {
      await expect(poner(DOBLE_EN_A, { desde, hasta })).rejects.toThrow("El horario no es válido.");
    });

  const guardar = (desde: string, hasta: string) => comoPersona(roles, DOBLE_EN_A, (tx) =>
    tx.$executeRawUnsafe(`UPDATE aviso_destino SET horario_desde = '${desde}', horario_hasta = '${hasta}'`));

  test("de 3 h 59 no se guarda, ni por ponerHorario ni escribiendo en la base; de 4 h sí", async () => {
    await confirmar(roles, DOBLE_EN_A, 12);
    await expect(poner(DOBLE_EN_A, { desde: "06:00", hasta: "09:59" }))
      .rejects.toThrow("El horario debe ser de al menos 4 horas.");
    await expect(guardar("06:00", "09:59")).rejects.toThrow(/aviso_destino_horario_minimo/);
    expect(await guardar("06:00", "10:00")).toBe(1);
    await poner(DOBLE_EN_A, { desde: "12:00", hasta: "16:00" });
  });
});

describe("el último mensaje al número anterior", () => {
  test("cambiar de número deja la del anterior, que no es destino", async () => {
    await confirmar(roles, DOBLE_EN_A, 12);
    expect(await despedidas(roles, A.id)).toEqual([]);
    await confirmar(roles, DOBLE_EN_A, 13);
    expect(await despedidas(roles, A.id))
      .toEqual([{ id: expect.any(String), usuarioId: DOBLE, numero: numeroDePrueba(12) }]);
    expect(await numeros(A.id)).toEqual([numeroDePrueba(13)]);
  });

  test("apagar deja la de cada número confirmado, por 24 horas", async () => {
    await confirmar(roles, DOBLE_EN_A, 12);
    await confirmar(roles, DOBLE_EN_B, 13);
    await apagar(roles, DOBLE_EN_A);
    expect(await despedidos(A.id)).toEqual([numeroDePrueba(12)]);
    expect(await despedidos(B.id)).toEqual([numeroDePrueba(13)]);
    expect(await consultar(roles.arranque,
      "SELECT DISTINCT extract(epoch FROM vence_en - creada_en)::int / 3600 AS horas FROM aviso_despedida"))
      .toEqual([{ horas: 24 }]);
  });

  test("lo nunca confirmado no deja nada", async () => {
    await pedirYEmitir(roles, DOBLE_EN_A, 12);
    await pedirYEmitir(roles, DOBLE_EN_A, 13);
    await apagar(roles, DOBLE_EN_A);
    expect(await contar(roles.arranque, "aviso_despedida")).toBe(0);
  });

  test("confirmar otra vez el mismo número no deja nada", async () => {
    await confirmar(roles, DOBLE_EN_A, 12);
    await confirmar(roles, DOBLE_EN_A, 12);
    expect(await contar(roles.arranque, "aviso_despedida")).toBe(0);
  });

  test("y borra las pendientes de ese número", async () => {
    await confirmar(roles, DOBLE_EN_A, 12);
    await apagar(roles, DOBLE_EN_A);
    await confirmar(roles, DOBLE_EN_A, 12);
    expect(await contar(roles.arranque, "aviso_despedida")).toBe(0);
  });

  test("sale aunque el número siga activo en otro cliente", async () => {
    await confirmar(roles, DOBLE_EN_A, 12);
    await confirmar(roles, DOBLE_EN_B, 12);
    await confirmar(roles, DOBLE_EN_A, 13);
    expect(await numeros(B.id)).toEqual([numeroDePrueba(12)]);
    expect(await despedidos(A.id)).toEqual([numeroDePrueba(12)]);
  });

  async function enDosClientes() {
    await confirmar(roles, OTRA_EN_A, 12);
    await confirmar(roles, AJENA_EN_B, 12);
    await apagar(roles, OTRA_EN_A);
    await apagar(roles, AJENA_EN_B);
    expect(await contar(roles.arranque, "aviso_despedida")).toBe(2);
  }

  test("un número en dos clientes: una sola entrega, la más antigua, y cerrarla borra las dos", async () => {
    await enDosClientes();
    const [primera] = await despedidas(roles, A.id);
    expect(await despedidas(roles, B.id)).toEqual([]);
    await cerrar(roles, A.id, primera!.id);
    expect(await contar(roles.arranque, "aviso_despedida")).toBe(0);
  });

  test("si la más antigua es de alguien que ya no está, se entrega la siguiente", async () => {
    await enDosClientes();
    await forzar(roles.arranque, `UPDATE usuario SET estado = 'baja' WHERE id = '${OTRA}'`);
    try {
      expect(await despedidos(A.id)).toEqual([]);
      expect(await despedidos(B.id)).toEqual([numeroDePrueba(12)]);
    } finally {
      await forzar(roles.arranque, `UPDATE usuario SET estado = 'activo' WHERE id = '${OTRA}'`);
    }
  });

  test("cerrar con un id de otro cliente o inventado no hace nada y responde igual", async () => {
    await confirmar(roles, DOBLE_EN_A, 12);
    await apagar(roles, DOBLE_EN_A);
    const [una] = await despedidas(roles, A.id);
    expect(await cerrar(roles, B.id, una!.id)).toBeUndefined();
    expect(await cerrar(roles, A.id, uuid(9))).toBeUndefined();
    expect(await contar(roles.arranque, "aviso_despedida")).toBe(1);
  });

  test("vencida no se entrega aunque nadie la haya purgado; la purga la borra, sea de quien sea", async () => {
    await confirmar(roles, DOBLE_EN_A, 12);
    await apagar(roles, DOBLE_EN_A);
    await forzar(roles.arranque,
      "UPDATE aviso_despedida SET creada_en = now() - interval '25 hours', vence_en = now() - interval '1 hour'");
    expect(await despedidas(roles, A.id)).toEqual([]);
    expect(await contar(roles.arranque, "aviso_despedida")).toBe(1);
    await purgarAvisos(roles.agente);
    expect(await contar(roles.arranque, "aviso_despedida")).toBe(0);
  });
});

describe("la purga de lo de más de 24 h", () => {
  test("borra solicitudes, intentos y huellas de cualquier cliente, y respeta lo cargado por comando", async () => {
    const { solicitud } = await pedirYEmitir(roles, DOBLE_EN_A, 12);
    await escribir(roles, DOBLE_EN_A, solicitud, "000000");
    await evaluar(roles, A.id);
    await forzar(roles.arranque,
      `UPDATE aviso_solicitud SET pedida_en = now() - interval '25 hours', emitida_en = now() - interval '25 hours',
        vence_en = now() - interval '25 hours' + interval '10 minutes'`,
      "UPDATE aviso_intento SET escrito_en = now() - interval '25 hours'",
      "UPDATE aviso_tope SET en = now() - interval '25 hours'",
      `INSERT INTO aviso_solicitud (id, cliente_id, usuario_id, estado, pedida_en) VALUES
        ('${uuid(1)}', '${A.id}', '${OTRA}', 'por_aceptar', now() - interval '25 hours')`);
    await purgarAvisos(roles.agente);
    expect(await consultar(roles.arranque, "SELECT estado FROM aviso_solicitud")).toEqual([{ estado: "por_aceptar" }]);
    expect(await contar(roles.arranque, "aviso_intento")).toBe(0);
    expect(await contar(roles.arranque, "aviso_tope")).toBe(0);
  });
});

test("la purga borra también lo escrito sobre lo cargado por comando", async () => {
  await forzar(roles.arranque,
    `INSERT INTO aviso_solicitud (id, cliente_id, usuario_id, estado) VALUES
      ('${uuid(1)}', '${A.id}', '${OTRA}', 'por_aceptar')`,
    `INSERT INTO aviso_intento (id, cliente_id, usuario_id, solicitud_id, codigo_huella, escrito_en) VALUES
      ('${uuid(2)}', '${A.id}', '${OTRA}', '${uuid(1)}', decode(repeat('cc', 32), 'hex'), now() - interval '25 hours')`);
  await purgarAvisos(roles.agente);
  expect(await contar(roles.arranque, "aviso_solicitud")).toBe(1);
  expect(await contar(roles.arranque, "aviso_intento")).toBe(0);
});

describe("el administrador de IDC", () => {
  test("que no es miembro no enciende avisos", async () => {
    await expect(pedir(roles, { cliente: A.id, usuario: ADMIN }, 12)).rejects.toThrow(/row-level security/);
    expect(await contar(roles.arranque, "aviso_solicitud")).toBe(0);
  });
});
