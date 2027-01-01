/** La 0053: qué guarda la auditoría al cerrar y en la baja, y que la base no borra un permiso que X muestra vivo. */
import type { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { bajaEnTransaccion } from "@/comandos/baja";
import { avisoDeRevision } from "@/comandos/baja-retiros";
import { constaDeDetalle } from "@/conexion-x/consta";
import type { Constancia } from "@/conexion-x/constancia";
import { AJUSTES_CONEXION } from "@/conexion-x/tipos";
import type { Transaccion } from "@/db/con-cliente";
import { conMigrador } from "@/db/migrador";
import { agenteDe, detallesDe, dijoX, ronda, sembrarTodo } from "./apoyo/comandos-x";
import { conectar } from "./apoyo/conexiones";
import { CLIENTES } from "./apoyo/conexion-x";
import { vaciarBase } from "./apoyo/limpieza";

const [A] = CLIENTES;
const CLAVES_DE_CIERRE = [
  "autorizacion", "comprobacion_en", "comprobacion_estado", "motivo", "pudo_sobrar_permiso", "revisar_en_x",
];
const MINUTO = 60_000;

let arranque: PrismaClient;
let agente: PrismaClient;

beforeAll(() => {
  arranque = conectar("ARRANQUE");
  agente = conectar("AGENTE", 1);
});

afterAll(async () => {
  if (arranque) await vaciarBase(arranque);
  await Promise.all([arranque, agente].map((db) => db?.$disconnect()));
});

const baja = () => conMigrador((tx) => bajaEnTransaccion(tx, A.id));
const milisegundos = (valor: unknown) => Date.parse(String(valor));

describe("lo que queda en la auditoría", () => {
  test("el cierre comprobado del agente guarda el estado y la hora, y nada de lo que X escribió", async () => {
    await sembrarTodo(arranque, "por_retirar");
    const dicho = await ronda(agenteDe(agente), (antes) => dijoX(antes, 401));
    const [detalle] = await detallesDe(arranque, "X_CERRADA");
    expect(Object.keys(detalle!).sort()).toEqual(CLAVES_DE_CIERRE);
    expect(detalle).toMatchObject({ revisar_en_x: false, comprobacion_estado: 401 });
    expect(milisegundos(detalle!.comprobacion_en)).toBe(dicho!.comprobacion.en!.getTime());
    expect(constaDeDetalle(detalle)).toBe("comprobado");
  });

  test("un 401 cerrado a revisar tampoco se da por muerto", async () => {
    await sembrarTodo(arranque, "por_retirar");
    await arranque.$executeRawUnsafe(`UPDATE x_autorizacion SET permiso_sobrante = true, revisar_en_x = true
      WHERE cliente_id = '${A.id}'`);
    await ronda(agenteDe(agente), (antes) => dijoX(antes, 401));
    const [detalle] = await detallesDe(arranque, "X_REVISAR_EN_X");
    expect(detalle).toMatchObject({ revisar_en_x: true, comprobacion_estado: 401 });
    expect(constaDeDetalle(detalle)).toBe("no_se_sabe");
  });

  test("el cierre directo de un canje a medias no sabe nada", async () => {
    await sembrarTodo(arranque, "canjeando");
    await arranque.$executeRawUnsafe(`UPDATE x_autorizacion SET vence_en = now() - interval '1 second'
      WHERE cliente_id = '${A.id}'`);
    await agenteDe(agente).apartarVencidas();
    const [detalle] = await detallesDe(arranque, "X_REVISAR_EN_X");
    expect(detalle).toMatchObject({ comprobacion_estado: null, comprobacion_en: null });
    expect(constaDeDetalle(detalle)).toBe("no_se_sabe");
  });

  test("las demás acciones no cambian", async () => {
    await sembrarTodo(arranque, "vigente");
    await conMigrador((tx) => tx.$executeRawUnsafe(
      `UPDATE x_autorizacion SET estado = 'por_retirar', motivo = 'pedido' WHERE cliente_id = '${A.id}'`,
    ));
    const [detalle] = await detallesDe(arranque, "X_RETIRO_PEDIDO");
    expect(Object.keys(detalle!).sort()).toEqual(CLAVES_DE_CIERRE.filter((c) => !c.startsWith("comprobacion")));
  });

  test("la baja anota estado y hora de lo que borra por retirar", async () => {
    await sembrarTodo(arranque, "por_retirar");
    await ronda(agenteDe(agente), () => "no_confirmado");
    await baja();
    const [detalle] = await detallesDe(arranque, "X_REVISAR_EN_X");
    expect(Object.keys(detalle!).sort()).toEqual(CLAVES_DE_CIERRE);
    expect(constaDeDetalle(detalle)).toBe("no_se_sabe");
  });
});

/** El agente con su reloj en la mano, y el retiro sembrado ya con el 200. */
async function conEl200() {
  await sembrarTodo(arranque, "por_retirar");
  let adelanto = 0;
  const cola = agenteDe(agente, () => adelanto);
  const del200 = await ronda(cola, (antes) => dijoX(antes, 200));
  const alCumplirse = async (ms: number, segun: Parameters<typeof ronda>[1]) => {
    adelanto = ms;
    return ronda(cola, segun);
  };
  return { del200: del200!, alCumplirse };
}

const estados = () =>
  arranque.$queryRawUnsafe<Array<{ estado: string }>>(
    `SELECT estado FROM x_autorizacion WHERE cliente_id = '${A.id}'`,
  );

async function cerradoVivo(del200: Constancia): Promise<void> {
  const [detalle] = await detallesDe(arranque, "X_CERRADA");
  expect(detalle).toMatchObject({ revisar_en_x: true, comprobacion_estado: 200 });
  expect(milisegundos(detalle!.comprobacion_en)).toBe(del200.comprobacion.en!.getTime());
  expect(constaDeDetalle(detalle)).toBe("vivo");
  await baja();
}

describe("un permiso que X muestra vivo", () => {
  test("si X no vuelve a confirmar, no cierra antes del plazo; después se abandona como vivo", async () => {
    const { del200, alCumplirse } = await conEl200();
    await expect(baja()).rejects.toThrow(/X lo aceptaba/);

    const plazo = AJUSTES_CONEXION.abandonoRetiroMs;
    expect(await alCumplirse(plazo - 10 * MINUTO, (antes) => antes)).not.toBeNull();
    expect(await estados()).toEqual([{ estado: "por_retirar" }]);
    expect(await detallesDe(arranque, "X_CERRADA")).toEqual([]);

    expect(await alCumplirse(plazo + MINUTO, (antes) => antes)).not.toBeNull();
    await cerradoVivo(del200);
  });

  test.each([
    ["un 503", 503],
    ["ninguna respuesta", null],
  ] as const)("reconfirma y llega %s: al vencer el acceso se cierra como vivo", async (_caso, despues) => {
    const { del200, alCumplirse } = await conEl200();
    // Vuelve a confirmar los dos conservando el 200: los disparadores de la 0052 lo admiten.
    await alCumplirse(10 * MINUTO, (antes) => dijoX(antes, despues));
    expect(await estados()).toEqual([{ estado: "por_retirar" }]);
    await expect(baja()).rejects.toThrow(/X lo aceptaba/);

    // El acceso sembrado vence en una hora.
    await alCumplirse(120 * MINUTO, (antes) => antes);
    await cerradoVivo(del200);
  });

  test("un 401 después del 200 sí lo cierra comprobado", async () => {
    const { alCumplirse } = await conEl200();
    await alCumplirse(10 * MINUTO, (antes) => dijoX(antes, 401));
    const [detalle] = await detallesDe(arranque, "X_CERRADA");
    expect(detalle).toMatchObject({ revisar_en_x: false, comprobacion_estado: 401 });
    expect(constaDeDetalle(detalle)).toBe("comprobado");
    await baja();
  });

  test("el error de la base empieza como lo reconoce el comando anterior", async () => {
    await sembrarTodo(arranque, "por_retirar");
    await ronda(agenteDe(agente), (antes) => dijoX(antes, 200));
    const directa = arranque.$executeRawUnsafe(
      `UPDATE cliente SET estado = 'baja', baja_en = now() WHERE id = '${A.id}'`,
    );
    await expect(directa).rejects.toThrow(/vs010:x_baja_viva/);
  });
});

describe("una fila de auditoría anterior a la 0053", () => {
  test("se lee como «no se sabe»", async () => {
    await sembrarTodo(arranque, "cerrada");
    await arranque.$executeRawUnsafe(`INSERT INTO auditoria (cliente_id, accion, detalle) VALUES ('${A.id}',
      'X_REVISAR_EN_X', '{"motivo": "baja", "revisar_en_x": true, "pudo_sobrar_permiso": false}')`);
    const [detalle] = await detallesDe(arranque, "X_REVISAR_EN_X");
    expect(constaDeDetalle(detalle)).toBe("no_se_sabe");
  });

  test("el migrador lee de la auditoría solo lo que hay que revisar", async () => {
    await sembrarTodo(arranque, "cerrada");
    await arranque.$executeRawUnsafe(
      `INSERT INTO auditoria (cliente_id, accion) VALUES ('${A.id}', 'X_REVISAR_EN_X'), ('${A.id}', 'X_CERRADA')`,
    );
    const vistas = await conMigrador(
      (tx) => tx.$queryRaw<Array<{ accion: string }>>`SELECT DISTINCT accion FROM auditoria`,
    );
    expect(vistas).toEqual([{ accion: "X_REVISAR_EN_X" }]);
  });
});

describe("lo que `cliente:baja` lee de la auditoría", () => {
  test("una fila por combinación, no todo el historial, y el mismo aviso", async () => {
    await sembrarTodo(arranque, "cerrada");
    await arranque.$executeRawUnsafe(`INSERT INTO auditoria (cliente_id, accion, detalle)
      SELECT '${A.id}', 'X_REVISAR_EN_X', jsonb_build_object('autorizacion', n, 'revisar_en_x', true,
        'comprobacion_estado', CASE WHEN n % 2 = 0 THEN 200 END,
        'comprobacion_en', CASE WHEN n % 2 = 0 THEN '2030-01-01T00:00:00+00:00' END)
      FROM generate_series(1, 40) n`);
    let leidas = 0;
    const aviso = await conMigrador((tx) => {
      const contada = async (partes: TemplateStringsArray, ...valores: unknown[]) => {
        const filas = await tx.$queryRaw<unknown[]>(partes, ...valores);
        leidas += filas.length;
        return filas;
      };
      return avisoDeRevision({ $queryRaw: contada } as unknown as Transaccion, A.id);
    });
    expect([leidas, aviso?.includes("X mostró el permiso vivo")]).toEqual([2, true]);
  });
});
