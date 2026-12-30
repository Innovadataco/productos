/**
 * Prueba 2: el catálogo de PostgreSQL. Una tabla, una política, una función o un permiso que aparezca sin declararse
 * aquí hace fallar la prueba. Las mutaciones se aplican en una transacción que se deshace.
 */
import type { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import {
  funcionesDefiner,
  objetosNoAdmitidos,
  permisosAPublic,
  permisosDeLaAppYElAgente,
  politicas,
  problemasDeTablas,
} from "./apoyo/catalogo";
import { conectar } from "./apoyo/conexiones";
import { sinDejarRastro } from "./apoyo/transacciones";

/** Lista cerrada de tablas sin cliente_id, con su motivo. `rls`: si aun así deben llevar seguridad por fila. */
const SIN_CLIENTE_ID = {
  cliente: { rls: true, motivo: "es el inquilino: se filtra por su propio id" },
  usuario: { rls: true, motivo: "una persona puede estar en varios clientes: se filtra por usuario" },
  administrador_idc: { rls: true, motivo: "condición global de IDC, no de un cliente" },
  _prisma_migrations: { rls: false, motivo: "historial de Prisma: la app y el agente no tienen ningún permiso" },
};

const CLIENTE_ACTUAL = "( SELECT vs010_cliente_actual() AS vs010_cliente_actual)";
const USUARIO_ACTUAL = "( SELECT vs010_usuario_actual() AS vs010_usuario_actual)";

/** tabla | política | tipo | comando | roles | condición */
const POLITICAS = [
  "administrador_idc | administrador_idc_migrador_alta | PERMISSIVE | INSERT | vs010_migrador | CHECK true",
  "administrador_idc | administrador_idc_migrador_lee | PERMISSIVE | SELECT | vs010_migrador | USING true",
  `cliente | cliente_del_inquilino | PERMISSIVE | ALL | vs010_agente,vs010_app | USING (id = ${CLIENTE_ACTUAL}) | CHECK (id = ${CLIENTE_ACTUAL})`,
  "cliente | cliente_migrador_alta | PERMISSIVE | INSERT | vs010_migrador | CHECK true",
  "cliente | cliente_migrador_lee | PERMISSIVE | SELECT | vs010_migrador | USING true",
  "usuario | usuario_migrador_alta | PERMISSIVE | INSERT | vs010_migrador | CHECK true",
  "usuario | usuario_migrador_lee | PERMISSIVE | SELECT | vs010_migrador | USING true",
  "usuario | usuario_propio | PERMISSIVE | SELECT | vs010_app | USING (id = vs010_usuario_actual())",
  `usuario_cliente | usuario_cliente_del_inquilino | PERMISSIVE | ALL | vs010_app | USING (cliente_id = ${CLIENTE_ACTUAL}) | CHECK (cliente_id = ${CLIENTE_ACTUAL})`,
  "usuario_cliente | usuario_cliente_migrador_alta | PERMISSIVE | INSERT | vs010_migrador | CHECK true",
  "usuario_cliente | usuario_cliente_migrador_lee | PERMISSIVE | SELECT | vs010_migrador | USING true",
  `usuario_cliente | usuario_cliente_propias | PERMISSIVE | SELECT | vs010_app | USING (usuario_id = ${USUARIO_ACTUAL})`,
];

const FUNCIONES_DEFINER = ["vs010_clientes_activos | vs010_migrador | search_path=pg_catalog, pg_temp"];

const PERMISOS = [
  "vs010_agente EXECUTE vs010_cliente_actual",
  "vs010_agente EXECUTE vs010_clientes_activos",
  "vs010_app EXECUTE vs010_cliente_actual",
  "vs010_app EXECUTE vs010_usuario_actual",
  "vs010_app INSERT usuario_cliente",
  "vs010_app SELECT cliente",
  "vs010_app SELECT usuario",
  "vs010_app SELECT usuario_cliente",
];

let arranque: PrismaClient;

beforeAll(() => {
  arranque = conectar("ARRANQUE");
});

afterAll(async () => {
  await arranque?.$disconnect();
});

describe("catálogo", () => {
  test("toda tabla con cliente_id está protegida y las demás son las de la lista cerrada", async () => {
    expect(await problemasDeTablas(arranque, SIN_CLIENTE_ID)).toEqual([]);
  });

  test("sin vistas sin security_invoker, vistas materializadas, tablas foráneas, particiones ni secuencias", async () => {
    expect(await objetosNoAdmitidos(arranque)).toEqual([]);
  });

  test("las políticas son exactamente estas", async () => {
    expect(await politicas(arranque)).toEqual(POLITICAS);
  });

  test("las funciones SECURITY DEFINER son exactamente estas, con su search_path", async () => {
    expect(await funcionesDefiner(arranque)).toEqual(FUNCIONES_DEFINER);
  });

  test("PUBLIC no tiene permisos en tablas, columnas ni funciones", async () => {
    expect(await permisosAPublic(arranque)).toEqual([]);
  });

  test("la app y el agente tienen exactamente estos permisos (nada en _prisma_migrations)", async () => {
    expect(await permisosDeLaAppYElAgente(arranque)).toEqual(PERMISOS);
  });
});

describe("mutaciones que el catálogo debe ver", () => {
  test("una tabla nueva con cliente_id sin política", async () => {
    const problemas = await sinDejarRastro(arranque, "CREATE TABLE intrusa (cliente_id uuid)", (tx) =>
      problemasDeTablas(tx, SIN_CLIENTE_ID),
    );
    expect(problemas).toEqual([
      "intrusa sin seguridad por fila",
      "intrusa sin FORCE",
      "intrusa sin política",
      "intrusa admite cliente_id nulo",
    ]);
  });

  test("una tabla nueva sin cliente_id y fuera de la lista", async () => {
    const problemas = await sinDejarRastro(arranque, "CREATE TABLE intrusa (x int)", (tx) =>
      problemasDeTablas(tx, SIN_CLIENTE_ID),
    );
    expect(problemas).toEqual(["intrusa no tiene cliente_id ni está en la lista cerrada"]);
  });

  test("una política permisiva de más", async () => {
    const vistas = await sinDejarRastro(arranque, "CREATE POLICY de_mas ON usuario_cliente USING (true)", politicas);
    expect(vistas).not.toEqual(POLITICAS);
    expect(vistas.filter((p) => !POLITICAS.includes(p))).toEqual([
      "usuario_cliente | de_mas | PERMISSIVE | ALL | public | USING true",
    ]);
  });

  test("una vista, una secuencia y una vista materializada", async () => {
    const vistos = await sinDejarRastro(
      arranque,
      [
        "CREATE VIEW vista AS SELECT * FROM cliente",
        "CREATE VIEW vista_invocador WITH (security_invoker = true) AS SELECT * FROM cliente",
        "CREATE MATERIALIZED VIEW copia AS SELECT * FROM cliente",
        "CREATE SEQUENCE contador",
      ],
      objetosNoAdmitidos,
    );
    expect(vistos).toEqual(["contador (S)", "copia (m)", "vista (v)"]);
  });

  test("una función SECURITY DEFINER de más", async () => {
    const vistas = await sinDejarRastro(
      arranque,
      "CREATE FUNCTION suelta() RETURNS int LANGUAGE sql SECURITY DEFINER AS 'SELECT 1'",
      funcionesDefiner,
    );
    expect(vistas).toHaveLength(FUNCIONES_DEFINER.length + 1);
  });

  test("un permiso a PUBLIC en una tabla, una columna y una función", async () => {
    const vistos = await sinDejarRastro(
      arranque,
      [
        "GRANT SELECT ON cliente TO PUBLIC",
        "GRANT UPDATE (estado) ON usuario TO PUBLIC",
        "GRANT EXECUTE ON FUNCTION vs010_clientes_activos() TO PUBLIC",
      ],
      permisosAPublic,
    );
    expect(vistos).toEqual(["cliente: SELECT", "usuario.estado: UPDATE", "vs010_clientes_activos(): EXECUTE"]);
  });

  test("un permiso de columna de más para el agente", async () => {
    const vistos = await sinDejarRastro(
      arranque,
      "GRANT SELECT (clave_hash) ON usuario TO vs010_agente",
      permisosDeLaAppYElAgente,
    );
    expect(vistos.filter((p) => !PERMISOS.includes(p))).toEqual(["vs010_agente SELECT de columnas usuario"]);
  });
});
