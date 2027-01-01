/**
 * Lo propio (la fila de `usuario` y las relaciones) es solo del usuario activo, y el migrador, de un usuario, solo
 * cambia el estado. Con los roles reales; las mutaciones van en transacciones que se deshacen. Datos inventados.
 */
import type { Prisma, PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { conectar } from "./apoyo/conexiones";
import { vaciarBase } from "./apoyo/limpieza";
import { pasarARol, sinDejarRastro } from "./apoyo/transacciones";
import { abrirPase } from "./apoyo/web";

const uuidDe = (digito: string): string => [8, 4, 4, 4, 12].map((largo) => digito.repeat(largo)).join("-");
const CLIENTE = uuidDe("c");
const ACTIVO = uuidDe("f");
/** Nace activo y el migrador lo da de baja. Es además administrador de IDC. */
const DE_BAJA = uuidDe("9");

let arranque: PrismaClient;
let migrador: PrismaClient;
let app: PrismaClient;
let filasDadasDeBaja: number;

beforeAll(async () => {
  arranque = conectar("ARRANQUE");
  migrador = conectar("MIGRADOR");
  app = conectar("APP", 1);
  await vaciarBase(arranque);
  for (const sentencia of [
    `INSERT INTO cliente (id, nombre) VALUES ('${CLIENTE}', 'Cliente Ficticio de lo propio')`,
    `INSERT INTO usuario (id, correo) VALUES ('${ACTIVO}', 'activo@ejemplo.example'), ('${DE_BAJA}', 'baja@ejemplo.example')`,
    `INSERT INTO usuario_cliente (cliente_id, usuario_id, rol) VALUES ('${CLIENTE}', '${ACTIVO}', 'ejecutivo'),
       ('${CLIENTE}', '${DE_BAJA}', 'ejecutivo')`,
    `INSERT INTO administrador_idc (usuario_id) VALUES ('${DE_BAJA}')`,
  ]) {
    await migrador.$executeRawUnsafe(sentencia);
  }
  filasDadasDeBaja = await migrador.$executeRawUnsafe(`UPDATE usuario SET estado = 'baja' WHERE id = '${DE_BAJA}'`);
});

afterAll(async () => {
  if (arranque) await vaciarBase(arranque);
  await Promise.all([arranque, migrador, app].map((db) => db?.$disconnect()));
});

type Propio = { filas: string[]; relaciones: string[] };

/** Lo que la app ve en `usuario` y `usuario_cliente` con el usuario (y, si se da, el cliente) que tenga fijado. */
async function leer(tx: Prisma.TransactionClient): Promise<Propio> {
  return {
    filas: (await tx.usuario.findMany({ select: { id: true } })).map((u) => u.id),
    relaciones: (await tx.usuarioCliente.findMany({ select: { usuarioId: true } })).map((r) => r.usuarioId).sort(),
  };
}

const comoApp = async (usuario: string, cliente = ""): Promise<Propio> => {
  const { pase } = await abrirPase(arranque, usuario, cliente);
  return app.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT set_config('app.sesion', ${pase}::text, true)`;
    return leer(tx);
  });
};

const mutado = (sentencias: string[], usuario: string): Promise<Propio> =>
  sinDejarRastro(arranque, sentencias, async (tx) => {
    await pasarARol(tx, "vs010_app", { usuario });
    return leer(tx);
  });

/**
 * La sesión de quien está de baja ya no pasa. Para probar que las políticas además lo ocultan, hay que dejarla pasar:
 * la definición de sesión viva sin mirar el estado de la persona, en una transacción que se deshace.
 */
const SESION_SIN_ESTADO = `CREATE OR REPLACE FUNCTION vs010_sesion_viva(p_huella bytea)
  RETURNS TABLE (sesion uuid, de_usuario uuid, en_cliente uuid, vence_el timestamptz, inactiva boolean)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
  AS $$ SELECT s.id, s.usuario_id, s.cliente_activo, s.vence_en, false FROM public.sesion AS s WHERE s.huella = p_huella $$`;

const NADA: Propio = { filas: [], relaciones: [] };
const SOLO_SU_ID = "id = (SELECT vs010_usuario_actual())";
const SOLO_SUS_RELACIONES = "usuario_id = (SELECT vs010_usuario_actual())";

describe("lo propio es solo del usuario activo", () => {
  test("el activo lee su fila y sus relaciones", async () => {
    expect(await comoApp(ACTIVO)).toEqual({ filas: [ACTIVO], relaciones: [ACTIVO] });
  });

  test.each([
    ["sin cliente", ""],
    ["con su cliente", CLIENTE],
  ])("la sesión del de baja es un error y no un vacío, %s", async (_caso, cliente) => {
    await expect(comoApp(DE_BAJA, cliente)).rejects.toThrow(/VS001/);
  });

  test("aunque la sesión dejara pasar al de baja, las políticas lo ocultan", async () => {
    expect(await mutado([SESION_SIN_ESTADO], DE_BAJA)).toEqual(NADA);
  });

  test("mutación: sin la condición de estado en usuario, el de baja lee su fila", async () => {
    const vistas = await mutado([SESION_SIN_ESTADO, `ALTER POLICY usuario_propio ON usuario USING (${SOLO_SU_ID})`], DE_BAJA);
    expect(vistas.filas).toEqual([DE_BAJA]);
  });

  // La política de las relaciones pregunta por el estado ella misma: no depende de la de `usuario`.
  test("aun si la política de usuario admitiera al de baja, sus relaciones siguen ocultas", async () => {
    const vistas = await mutado([SESION_SIN_ESTADO, `ALTER POLICY usuario_propio ON usuario USING (${SOLO_SU_ID})`], DE_BAJA);
    expect(vistas.relaciones).toEqual([]);
  });

  test("mutación: sin ninguna de las dos condiciones, el de baja lee sus relaciones", async () => {
    const vistas = await mutado(
      [
        SESION_SIN_ESTADO,
        `ALTER POLICY usuario_propio ON usuario USING (${SOLO_SU_ID})`,
        `ALTER POLICY usuario_cliente_propias ON usuario_cliente USING (${SOLO_SUS_RELACIONES})`,
      ],
      DE_BAJA,
    );
    expect(vistas.relaciones).toEqual([DE_BAJA]);
  });
});

describe("lo que el migrador cambia de un usuario", () => {
  test("cambia el estado", async () => {
    expect(filasDadasDeBaja).toBe(1);
    const [fila] = await arranque.$queryRaw<Array<{ estado: string }>>`
      SELECT estado FROM usuario WHERE id = ${DE_BAJA}::uuid`;
    expect(fila?.estado).toBe("baja");
  });

  test.each([
    ["el correo", "correo = 'otro@ejemplo.example'"],
    ["el id", `id = '${uuidDe("1")}'`],
    ["la fecha de creación", "creado_en = now()"],
    ["el estado junto con el correo", "estado = 'activo', correo = 'otro@ejemplo.example'"],
  ])("no cambia %s", async (_caso, cambio) => {
    await expect(migrador.$executeRawUnsafe(`UPDATE usuario SET ${cambio}`)).rejects.toThrow(/permission denied/);
  });

  // La condición de administrador no es una columna de usuario: es la tabla administrador_idc, sin política de cambio.
  test("no cambia quién es administrador de IDC", async () => {
    expect(await migrador.$executeRawUnsafe(`UPDATE administrador_idc SET usuario_id = '${ACTIVO}'`)).toBe(0);
  });
});
