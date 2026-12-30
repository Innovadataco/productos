/**
 * Prueba 2: el catálogo de PostgreSQL. Una tabla, una política, una función o un permiso que aparezca sin declararse
 * aquí hace fallar la prueba. Las mutaciones se aplican en una transacción que se deshace.
 */
import type { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import {
  disparadores,
  funcionesDefiner,
  objetosNoAdmitidos,
  permisosAPublic,
  permisosDeLaAppYElAgente,
  permisosPorColumna,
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
  `auditoria | auditoria_agente_alta | PERMISSIVE | INSERT | vs010_agente | CHECK ((cliente_id = ${CLIENTE_ACTUAL}) AND (accion = 'LECTURA_EJECUTADA'::text) AND (actor_id IS NULL))`,
  `auditoria | auditoria_app_alta | PERMISSIVE | INSERT | vs010_app | CHECK ((cliente_id = ${CLIENTE_ACTUAL}) AND (accion = 'CAMBIO_PARAMETRO'::text) AND (actor_id = ${USUARIO_ACTUAL}))`,
  `auditoria | auditoria_inquilino_lee | PERMISSIVE | SELECT | vs010_app | USING (cliente_id = ${CLIENTE_ACTUAL})`,
  "auditoria | auditoria_migrador_alta | PERMISSIVE | INSERT | vs010_migrador | CHECK true",
  `cliente | cliente_del_inquilino | PERMISSIVE | ALL | vs010_agente,vs010_app | USING (id = ${CLIENTE_ACTUAL}) | CHECK (id = ${CLIENTE_ACTUAL})`,
  "cliente | cliente_migrador_alta | PERMISSIVE | INSERT | vs010_migrador | CHECK true",
  "cliente | cliente_migrador_baja | PERMISSIVE | UPDATE | vs010_migrador | USING true | CHECK true",
  "cliente | cliente_migrador_lee | PERMISSIVE | SELECT | vs010_migrador | USING true",
  `llave_cliente | llave_cliente_inquilino_lee | PERMISSIVE | SELECT | vs010_agente,vs010_app | USING (cliente_id = ${CLIENTE_ACTUAL})`,
  "llave_cliente | llave_cliente_migrador_alta | PERMISSIVE | INSERT | vs010_migrador | CHECK true",
  "llave_cliente | llave_cliente_migrador_baja | PERMISSIVE | UPDATE | vs010_migrador | USING true | CHECK true",
  "llave_cliente | llave_cliente_migrador_lee | PERMISSIVE | SELECT | vs010_migrador | USING true",
  `parametro | parametro_inquilino_alta | PERMISSIVE | INSERT | vs010_app | CHECK (cliente_id = ${CLIENTE_ACTUAL})`,
  `parametro | parametro_inquilino_lee | PERMISSIVE | SELECT | vs010_agente,vs010_app | USING (cliente_id = ${CLIENTE_ACTUAL})`,
  "usuario | usuario_migrador_alta | PERMISSIVE | INSERT | vs010_migrador | CHECK true",
  "usuario | usuario_migrador_lee | PERMISSIVE | SELECT | vs010_migrador | USING true",
  "usuario | usuario_propio | PERMISSIVE | SELECT | vs010_app | USING (id = vs010_usuario_actual())",
  `usuario_cliente | usuario_cliente_del_inquilino | PERMISSIVE | ALL | vs010_app | USING (cliente_id = ${CLIENTE_ACTUAL}) | CHECK (cliente_id = ${CLIENTE_ACTUAL})`,
  "usuario_cliente | usuario_cliente_migrador_alta | PERMISSIVE | INSERT | vs010_migrador | CHECK true",
  "usuario_cliente | usuario_cliente_migrador_lee | PERMISSIVE | SELECT | vs010_migrador | USING true",
  `usuario_cliente | usuario_cliente_propias | PERMISSIVE | SELECT | vs010_app | USING (usuario_id = ${USUARIO_ACTUAL})`,
];

const FUNCIONES_DEFINER = [
  "vs010_clientes_activos | vs010_migrador | search_path=pg_catalog, pg_temp",
  "vs010_entrar_cliente | vs010_migrador | search_path=pg_catalog, pg_temp",
];

const PERMISOS = [
  "vs010_agente EXECUTE vs010_cliente_actual",
  "vs010_agente EXECUTE vs010_clientes_activos",
  "vs010_agente INSERT de columnas auditoria",
  "vs010_agente SELECT llave_cliente",
  "vs010_agente SELECT parametro",
  "vs010_app EXECUTE vs010_cliente_actual",
  "vs010_app EXECUTE vs010_entrar_cliente",
  "vs010_app EXECUTE vs010_usuario_actual",
  "vs010_app INSERT de columnas auditoria",
  "vs010_app INSERT de columnas parametro",
  "vs010_app INSERT usuario_cliente",
  "vs010_app SELECT auditoria",
  "vs010_app SELECT cliente",
  "vs010_app SELECT llave_cliente",
  "vs010_app SELECT parametro",
  "vs010_app SELECT usuario",
  "vs010_app SELECT usuario_cliente",
];

const PERMISOS_POR_COLUMNA = [
  "vs010_agente INSERT auditoria (accion, actor_id, cliente_id, detalle)",
  "vs010_app INSERT auditoria (accion, actor_id, cliente_id, detalle)",
  "vs010_app INSERT parametro (autor_id, clave, cliente_id, motivo, valor, version)",
  "vs010_migrador UPDATE cliente (baja_en, estado)",
  "vs010_migrador UPDATE llave_cliente (destruida_en, sobre)",
];

/** tabla | disparador | estado | cuándo */
const DISPARADORES = [
  "auditoria | auditoria_sin_cambios | O | BEFORE DELETE OR UPDATE FOR EACH STATEMENT",
  "auditoria | auditoria_sin_vaciado | O | BEFORE TRUNCATE FOR EACH STATEMENT",
  "cliente | cliente_baja_sin_vuelta | O | BEFORE UPDATE FOR EACH ROW",
  "llave_cliente | llave_cliente_sin_revivir | O | BEFORE UPDATE FOR EACH ROW",
  "parametro | parametro_sin_cambios | O | BEFORE DELETE OR UPDATE FOR EACH STATEMENT",
  "parametro | parametro_sin_vaciado | O | BEFORE TRUNCATE FOR EACH STATEMENT",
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

  test("los permisos por columna son exactamente estos", async () => {
    expect(await permisosPorColumna(arranque)).toEqual(PERMISOS_POR_COLUMNA);
  });

  test("los disparadores están presentes y habilitados", async () => {
    expect(await disparadores(arranque)).toEqual(DISPARADORES);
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

  test("un disparador deshabilitado", async () => {
    const vistos = await sinDejarRastro(arranque, "ALTER TABLE auditoria DISABLE TRIGGER auditoria_sin_vaciado", disparadores);
    expect(vistos.filter((d) => !DISPARADORES.includes(d))).toEqual([
      "auditoria | auditoria_sin_vaciado | D | BEFORE TRUNCATE FOR EACH STATEMENT",
    ]);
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
