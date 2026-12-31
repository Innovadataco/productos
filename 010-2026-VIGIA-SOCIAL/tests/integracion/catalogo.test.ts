/**
 * Prueba 2: el catálogo de PostgreSQL. Una tabla, una política, una función o un permiso que aparezca sin declararse
 * aquí hace fallar la prueba. Las mutaciones se aplican en una transacción que se deshace.
 */
import type { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import {
  disparadores,
  esquemasPropios,
  funcionesDefiner,
  huellasDeFunciones,
  objetosNoAdmitidos,
  permisosAPublic,
  permisosDeLosRolesDeServicio,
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
  sesion: { rls: true, motivo: "es de una persona, no de un cliente: su cliente activo puede no estar elegido" },
  auditoria_cuenta: { rls: true, motivo: "huella de la cuenta de una persona, no de un cliente" },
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
  "auditoria_cuenta | auditoria_cuenta_migrador_alta | PERMISSIVE | INSERT | vs010_migrador | CHECK true",
  `cliente | cliente_del_inquilino | PERMISSIVE | ALL | vs010_agente,vs010_app | USING (id = ${CLIENTE_ACTUAL}) | CHECK (id = ${CLIENTE_ACTUAL})`,
  "cliente | cliente_migrador_alta | PERMISSIVE | INSERT | vs010_migrador | CHECK true",
  "cliente | cliente_migrador_baja | PERMISSIVE | UPDATE | vs010_migrador | USING true | CHECK true",
  "cliente | cliente_migrador_lee | PERMISSIVE | SELECT | vs010_migrador | USING true",
  `gasto_ciclo | gasto_ciclo_inquilino_alta | PERMISSIVE | INSERT | vs010_agente | CHECK (cliente_id = ${CLIENTE_ACTUAL})`,
  `gasto_ciclo | gasto_ciclo_inquilino_cambio | PERMISSIVE | UPDATE | vs010_agente | USING (cliente_id = ${CLIENTE_ACTUAL}) | CHECK (cliente_id = ${CLIENTE_ACTUAL})`,
  `gasto_ciclo | gasto_ciclo_inquilino_lee | PERMISSIVE | SELECT | vs010_agente,vs010_app | USING (cliente_id = ${CLIENTE_ACTUAL})`,
  `gasto_reserva | gasto_reserva_inquilino_alta | PERMISSIVE | INSERT | vs010_agente | CHECK (cliente_id = ${CLIENTE_ACTUAL})`,
  `gasto_reserva | gasto_reserva_inquilino_cambio | PERMISSIVE | UPDATE | vs010_agente | USING (cliente_id = ${CLIENTE_ACTUAL}) | CHECK (cliente_id = ${CLIENTE_ACTUAL})`,
  `gasto_reserva | gasto_reserva_inquilino_lee | PERMISSIVE | SELECT | vs010_agente,vs010_app | USING (cliente_id = ${CLIENTE_ACTUAL})`,
  `llave_cliente | llave_cliente_inquilino_lee | PERMISSIVE | SELECT | vs010_agente,vs010_app | USING (cliente_id = ${CLIENTE_ACTUAL})`,
  "llave_cliente | llave_cliente_migrador_alta | PERMISSIVE | INSERT | vs010_migrador | CHECK true",
  "llave_cliente | llave_cliente_migrador_baja | PERMISSIVE | UPDATE | vs010_migrador | USING true | CHECK true",
  "llave_cliente | llave_cliente_migrador_lee | PERMISSIVE | SELECT | vs010_migrador | USING true",
  `parametro | parametro_inquilino_alta | PERMISSIVE | INSERT | vs010_app | CHECK ((cliente_id = ${CLIENTE_ACTUAL}) AND (autor_id = ${USUARIO_ACTUAL}) AND ( SELECT vs010_autor_habilitado() AS vs010_autor_habilitado))`,
  `parametro | parametro_inquilino_lee | PERMISSIVE | SELECT | vs010_agente,vs010_app | USING (cliente_id = ${CLIENTE_ACTUAL})`,
  "sesion | sesion_migrador_alta | PERMISSIVE | INSERT | vs010_migrador | CHECK true",
  "sesion | sesion_migrador_cambio | PERMISSIVE | UPDATE | vs010_migrador | USING true | CHECK true",
  "sesion | sesion_migrador_lee | PERMISSIVE | SELECT | vs010_migrador | USING true",
  "usuario | usuario_migrador_alta | PERMISSIVE | INSERT | vs010_migrador | CHECK true",
  "usuario | usuario_migrador_baja | PERMISSIVE | UPDATE | vs010_migrador | USING true | CHECK true",
  "usuario | usuario_migrador_lee | PERMISSIVE | SELECT | vs010_migrador | USING true",
  `usuario | usuario_propio | PERMISSIVE | SELECT | vs010_app | USING ((id = ${USUARIO_ACTUAL}) AND (estado = 'activo'::text))`,
  `usuario_cliente | usuario_cliente_del_inquilino | PERMISSIVE | ALL | vs010_app | USING (cliente_id = ${CLIENTE_ACTUAL}) | CHECK (cliente_id = ${CLIENTE_ACTUAL})`,
  "usuario_cliente | usuario_cliente_migrador_alta | PERMISSIVE | INSERT | vs010_migrador | CHECK true",
  "usuario_cliente | usuario_cliente_migrador_lee | PERMISSIVE | SELECT | vs010_migrador | USING true",
  `usuario_cliente | usuario_cliente_propias | PERMISSIVE | SELECT | vs010_app | USING ((usuario_id = ${USUARIO_ACTUAL}) AND (EXISTS ( SELECT 1
   FROM usuario u
  WHERE ((u.id = usuario_cliente.usuario_id) AND (u.estado = 'activo'::text)))))`,
  `x_estado | x_estado_inquilino_alta | PERMISSIVE | INSERT | vs010_agente | CHECK (cliente_id = ${CLIENTE_ACTUAL})`,
  `x_estado | x_estado_inquilino_cambio | PERMISSIVE | UPDATE | vs010_agente | USING (cliente_id = ${CLIENTE_ACTUAL}) | CHECK (cliente_id = ${CLIENTE_ACTUAL})`,
  `x_estado | x_estado_inquilino_lee | PERMISSIVE | SELECT | vs010_agente,vs010_app | USING (cliente_id = ${CLIENTE_ACTUAL})`,
];

/** Firma completa de cada una: un argumento o una columna de salida que cambie se ve aquí. */
const FUNCIONES_DEFINER = [
  "vs010_autor_habilitado() -> boolean | vs010_migrador | search_path=pg_catalog, pg_temp",
  "vs010_cliente_actual() -> uuid | vs010_migrador | search_path=pg_catalog, pg_temp",
  "vs010_cliente_admitido(p_usuario uuid, p_cliente uuid) -> boolean | vs010_migrador | search_path=pg_catalog, pg_temp",
  "vs010_clientes_activos() -> SETOF uuid | vs010_migrador | search_path=pg_catalog, pg_temp",
  "vs010_sesion_abrir(p_usuario uuid, p_huella bytea, p_vida_min integer, p_inactividad_min integer) -> timestamp with time zone | vs010_migrador | search_path=pg_catalog, pg_temp",
  "vs010_sesion_cerrar(p_huella bytea) -> boolean | vs010_migrador | search_path=pg_catalog, pg_temp",
  "vs010_sesion_fijar_cliente(p_huella bytea, p_huella_nueva bytea, p_cliente uuid) -> boolean | vs010_migrador | search_path=pg_catalog, pg_temp",
  "vs010_sesion_sin_alargar() -> trigger | vs010_migrador | search_path=pg_catalog, pg_temp",
  "vs010_sesion_tomar(p_huella bytea) -> TABLE(sesion uuid, de_usuario uuid, en_cliente uuid, vence_el timestamp with time zone, inactiva boolean) | vs010_migrador | search_path=pg_catalog, pg_temp",
  "vs010_sesion_validar(p_huella bytea) -> TABLE(motivo text, usuario uuid, cliente uuid, vence timestamp with time zone) | vs010_migrador | search_path=pg_catalog, pg_temp",
  "vs010_sesion_viva(p_huella bytea) -> TABLE(sesion uuid, de_usuario uuid, en_cliente uuid, vence_el timestamp with time zone, inactiva boolean) | vs010_migrador | search_path=pg_catalog, pg_temp",
  "vs010_usuario_baja_cierra() -> trigger | vs010_migrador | search_path=pg_catalog, pg_temp",
];

const PERMISOS = [
  "vs010_agente EXECUTE vs010_cliente_actual",
  "vs010_agente EXECUTE vs010_clientes_activos",
  "vs010_agente INSERT de columnas auditoria",
  "vs010_agente INSERT de columnas gasto_ciclo",
  "vs010_agente INSERT de columnas gasto_reserva",
  "vs010_agente INSERT x_estado",
  "vs010_agente SELECT gasto_ciclo",
  "vs010_agente SELECT gasto_reserva",
  "vs010_agente SELECT llave_cliente",
  "vs010_agente SELECT parametro",
  "vs010_agente SELECT x_estado",
  "vs010_agente UPDATE de columnas gasto_ciclo",
  "vs010_agente UPDATE de columnas gasto_reserva",
  "vs010_agente UPDATE de columnas x_estado",
  "vs010_app EXECUTE vs010_autor_habilitado",
  "vs010_app EXECUTE vs010_cliente_actual",
  "vs010_app EXECUTE vs010_sesion_cerrar",
  "vs010_app EXECUTE vs010_sesion_fijar_cliente",
  "vs010_app EXECUTE vs010_sesion_validar",
  "vs010_app EXECUTE vs010_usuario_actual",
  "vs010_app INSERT de columnas auditoria",
  "vs010_app INSERT de columnas parametro",
  "vs010_app SELECT auditoria",
  "vs010_app SELECT cliente",
  "vs010_app SELECT de columnas gasto_reserva",
  "vs010_app SELECT gasto_ciclo",
  "vs010_app SELECT llave_cliente",
  "vs010_app SELECT parametro",
  "vs010_app SELECT usuario",
  "vs010_app SELECT usuario_cliente",
  "vs010_app SELECT x_estado",
  "vs010_ingreso EXECUTE vs010_sesion_abrir",
];

const PERMISOS_POR_COLUMNA = [
  "vs010_agente INSERT auditoria (accion, actor_id, cliente_id, detalle)",
  "vs010_agente INSERT gasto_ciclo (cliente_id, fin, inicio, servicio)",
  "vs010_agente INSERT gasto_reserva (abierta_en, ciclo_inicio, cliente_id, dia, peor_micro, servicio)",
  "vs010_agente UPDATE gasto_ciclo (actualizado_en, total_micro)",
  "vs010_agente UPDATE gasto_reserva (cerrada_en, costo_micro, estado)",
  "vs010_agente UPDATE x_estado (fallas, freno_dia, freno_proximo, freno_sondeos, hasta, motivo)",
  "vs010_app INSERT auditoria (accion, actor_id, cliente_id, detalle)",
  "vs010_app INSERT parametro (autor_id, clave, cliente_id, motivo, valor, version)",
  "vs010_app SELECT gasto_reserva (cliente_id, dia, estado, peor_micro, servicio)",
  "vs010_migrador UPDATE cliente (baja_en, estado)",
  "vs010_migrador UPDATE llave_cliente (destruida_en, sobre)",
  "vs010_migrador UPDATE usuario (estado)",
];

/** tabla | disparador | estado | definición completa (una condición WHEN o un cambio de columnas se ve aquí) */
const DISPARADORES: string[] = [
  "auditoria | auditoria_sin_cambios | O | CREATE TRIGGER auditoria_sin_cambios BEFORE DELETE OR UPDATE ON public.auditoria FOR EACH STATEMENT EXECUTE FUNCTION vs010_solo_insercion()",
  "auditoria | auditoria_sin_vaciado | O | CREATE TRIGGER auditoria_sin_vaciado BEFORE TRUNCATE ON public.auditoria FOR EACH STATEMENT EXECUTE FUNCTION vs010_solo_insercion()",
  "auditoria_cuenta | auditoria_cuenta_sin_cambios | O | CREATE TRIGGER auditoria_cuenta_sin_cambios BEFORE DELETE OR UPDATE ON public.auditoria_cuenta FOR EACH STATEMENT EXECUTE FUNCTION vs010_solo_insercion()",
  "auditoria_cuenta | auditoria_cuenta_sin_vaciado | O | CREATE TRIGGER auditoria_cuenta_sin_vaciado BEFORE TRUNCATE ON public.auditoria_cuenta FOR EACH STATEMENT EXECUTE FUNCTION vs010_solo_insercion()",
  "cliente | cliente_baja_sin_vuelta | O | CREATE TRIGGER cliente_baja_sin_vuelta BEFORE UPDATE ON public.cliente FOR EACH ROW EXECUTE FUNCTION vs010_baja_sin_vuelta()",
  "gasto_ciclo | gasto_ciclo_previo | O | CREATE TRIGGER gasto_ciclo_previo BEFORE INSERT OR UPDATE OF previo_micro ON public.gasto_ciclo FOR EACH ROW EXECUTE FUNCTION vs010_gasto_ciclo_previo()",
  "gasto_reserva | gasto_reserva_sin_reabrir | O | CREATE TRIGGER gasto_reserva_sin_reabrir BEFORE UPDATE ON public.gasto_reserva FOR EACH ROW EXECUTE FUNCTION vs010_gasto_reserva_sin_reabrir()",
  "llave_cliente | llave_cliente_sin_revivir | O | CREATE TRIGGER llave_cliente_sin_revivir BEFORE UPDATE ON public.llave_cliente FOR EACH ROW EXECUTE FUNCTION vs010_llave_sin_revivir()",
  "parametro | parametro_sin_cambios | O | CREATE TRIGGER parametro_sin_cambios BEFORE DELETE OR UPDATE ON public.parametro FOR EACH STATEMENT EXECUTE FUNCTION vs010_solo_insercion()",
  "parametro | parametro_sin_vaciado | O | CREATE TRIGGER parametro_sin_vaciado BEFORE TRUNCATE ON public.parametro FOR EACH STATEMENT EXECUTE FUNCTION vs010_solo_insercion()",
  "parametro | parametro_version_consecutiva | O | CREATE TRIGGER parametro_version_consecutiva BEFORE INSERT ON public.parametro FOR EACH ROW EXECUTE FUNCTION vs010_parametro_version()",
  "sesion | sesion_sin_alargar | O | CREATE TRIGGER sesion_sin_alargar BEFORE UPDATE ON public.sesion FOR EACH ROW EXECUTE FUNCTION vs010_sesion_sin_alargar()",
  "usuario | usuario_baja_cierra | O | CREATE TRIGGER usuario_baja_cierra AFTER UPDATE OF estado ON public.usuario FOR EACH ROW WHEN (((new.estado = 'baja'::text) AND (old.estado <> 'baja'::text))) EXECUTE FUNCTION vs010_usuario_baja_cierra()",
];

/**
 * función | md5 de su cuerpo, para las de disparador, las SECURITY DEFINER y las dos que leen quién está activo. Si un
 * cambio de cuerpo es a propósito (migración nueva), se actualiza aquí. El md5 va en grupos de tres para que no parezca
 * un número largo.
 */
const HUELLAS: string[] = [
  "vs010_autor_habilitado | 72c-745-280-33f-ea8-668-626-988-77c-ddb-f1",
  "vs010_baja_sin_vuelta | 33a-504-c6f-728-b67-a5d-327-a7b-45e-222-1e",
  "vs010_cliente_actual | 481-4a9-5fa-27b-733-e1c-93d-0a1-4bf-620-52",
  "vs010_cliente_admitido | 2ad-95f-c8b-5ae-cce-58a-134-965-696-067-3f",
  "vs010_clientes_activos | d46-569-511-d2c-a2b-023-4c9-be5-32a-9dc-5a",
  "vs010_gasto_ciclo_previo | bd2-7f1-e2a-548-e7b-25d-07b-858-468-cd2-0b",
  "vs010_gasto_reserva_sin_reabrir | eea-23d-66c-e81-975-1df-25c-4ad-574-ed4-0b",
  "vs010_llave_sin_revivir | f50-769-bb8-f72-f8d-f95-da0-d23-63b-3e7-5d",
  "vs010_parametro_version | 688-e3b-5ef-810-3d1-5bf-c12-af6-b8a-775-c7",
  "vs010_sesion_abrir | 1d5-fd5-51a-b05-53f-c41-57f-bc3-4f6-5be-00",
  "vs010_sesion_cerrar | 7dc-041-adb-c5b-f50-ec1-8e9-d9b-8af-899-c8",
  "vs010_sesion_fijar_cliente | 83a-41c-d0e-793-e22-ff1-dd2-6ef-918-b9a-5a",
  "vs010_sesion_sin_alargar | c1e-9d1-6ae-f3a-6e3-cb0-155-1fd-7c2-752-63",
  "vs010_sesion_tomar | fe6-8d7-76e-f77-58d-94d-cfa-fd8-f2f-dd4-b1",
  "vs010_sesion_validar | 054-df3-e1a-75b-25c-fbc-638-205-651-02e-a3",
  "vs010_sesion_viva | dc6-f28-f57-b6b-e36-e8b-c81-06c-bd4-09f-62",
  "vs010_solo_insercion | c5f-abf-9a1-baf-69f-53b-be6-92f-069-6ae-ab",
  "vs010_usuario_actual | afa-d33-d21-8a9-026-ecd-43d-a5d-dfa-9e6-24",
  "vs010_usuario_baja_cierra | f30-b18-231-847-b75-f55-676-d13-fc8-741-74",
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

  test("el cuerpo de las funciones que protegen datos es exactamente este", async () => {
    expect(await huellasDeFunciones(arranque)).toEqual(HUELLAS);
  });

  test("no hay ningún esquema propio además de public", async () => {
    expect(await esquemasPropios(arranque)).toEqual([]);
  });

  test("PUBLIC no tiene permisos en tablas, columnas ni funciones", async () => {
    expect(await permisosAPublic(arranque)).toEqual([]);
  });

  test("la app, el agente y el ingreso tienen exactamente estos permisos (el ingreso, solo abrir sesión)", async () => {
    expect(await permisosDeLosRolesDeServicio(arranque)).toEqual(PERMISOS);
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
      expect.stringMatching(/^auditoria \| auditoria_sin_vaciado \| D \| /),
    ]);
  });

  test("un disparador que nunca salta, con WHEN (false)", async () => {
    const antes = await disparadores(arranque);
    const vistos = await sinDejarRastro(
      arranque,
      [
        "DROP TRIGGER auditoria_sin_cambios ON auditoria",
        `CREATE TRIGGER auditoria_sin_cambios BEFORE UPDATE OR DELETE ON auditoria
           FOR EACH STATEMENT WHEN (false) EXECUTE FUNCTION vs010_solo_insercion()`,
      ],
      disparadores,
    );
    expect(vistos.filter((d) => !antes.includes(d))).toEqual([expect.stringContaining("WHEN (false)")]);
  });

  test("el cuerpo alterado de una función de disparador", async () => {
    const antes = await huellasDeFunciones(arranque);
    const vistas = await sinDejarRastro(
      arranque,
      "CREATE OR REPLACE FUNCTION vs010_solo_insercion() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RETURN NULL; END $$",
      huellasDeFunciones,
    );
    expect(vistas.filter((h) => !antes.includes(h))).toEqual([expect.stringMatching(/^vs010_solo_insercion \| /)]);
  });

  test("un esquema propio de más, con una tabla", async () => {
    const vistos = await sinDejarRastro(
      arranque,
      ["CREATE SCHEMA escondido", "CREATE TABLE escondido.copia (cliente_id uuid)"],
      esquemasPropios,
    );
    expect(vistos).toEqual(["escondido"]);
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

  test.each([
    ["una tabla", "GRANT SELECT ON usuario TO vs010_ingreso", "vs010_ingreso SELECT usuario"],
    ["una función", "GRANT EXECUTE ON FUNCTION vs010_clientes_activos() TO vs010_ingreso", "vs010_ingreso EXECUTE vs010_clientes_activos"],
  ])("%s de más para el ingreso", async (_caso, concesion, visto) => {
    const vistos = await sinDejarRastro(arranque, concesion, permisosDeLosRolesDeServicio);
    expect(vistos.filter((p) => !PERMISOS.includes(p))).toEqual([visto]);
  });

  test("un permiso de columna de más para el agente", async () => {
    const vistos = await sinDejarRastro(
      arranque,
      "GRANT SELECT (creado_en) ON usuario TO vs010_agente",
      permisosDeLosRolesDeServicio,
    );
    expect(vistos.filter((p) => !PERMISOS.includes(p))).toEqual(["vs010_agente SELECT de columnas usuario"]);
  });
});
