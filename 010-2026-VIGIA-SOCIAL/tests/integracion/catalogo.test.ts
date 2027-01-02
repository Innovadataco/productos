/**
 * Prueba 2: el catálogo de PostgreSQL. Una tabla, una política, una función o un permiso que aparezca sin declararse
 * aquí hace fallar la prueba. Las mutaciones se aplican en una transacción que se deshace.
 */
import type { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import {
  candadosPorNombre,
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
  llave_acceso: { rls: true, motivo: "es de una persona: una llave sirve para todos sus clientes" },
  enlace_acceso: { rls: true, motivo: "es de una persona, no de un cliente" },
  reto_gastado: { rls: true, motivo: "huella de un reto usado: no es de nadie" },
  intento_acceso: { rls: true, motivo: "cuenta fallos de una llave o un enlace de una persona" },
  clave_maestra_comprobacion: { rls: true, motivo: "es de la clave maestra, no de un cliente" },
  aviso_tope: { rls: true, motivo: "huella de un número para sus topes: sin cliente ni persona" },
  aviso_candado: { rls: true, motivo: "una sola fila para contar los topes de a uno: sin datos de nadie" },
  aviso_encendido: { rls: true, motivo: "la hora en que se encendió cada canal: de ningún cliente" },
  _prisma_migrations: { rls: false, motivo: "historial de Prisma: la app y el agente no tienen ningún permiso" },
};

const CLIENTE_ACTUAL = "( SELECT vs010_cliente_actual() AS vs010_cliente_actual)";
const USUARIO_ACTUAL = "( SELECT vs010_usuario_actual() AS vs010_usuario_actual)";

/** tabla | política | tipo | comando | roles | condición */
const POLITICAS = [
  "administrador_idc | administrador_idc_migrador_alta | PERMISSIVE | INSERT | vs010_migrador | CHECK true",
  "administrador_idc | administrador_idc_migrador_lee | PERMISSIVE | SELECT | vs010_migrador | USING true",
  `analisis_mencion | analisis_mencion_agente_alta | PERMISSIVE | INSERT | vs010_agente | CHECK (cliente_id = ${CLIENTE_ACTUAL})`,
  `analisis_mencion | analisis_mencion_agente_borra | PERMISSIVE | DELETE | vs010_agente | USING (cliente_id = ${CLIENTE_ACTUAL})`,
  `analisis_mencion | analisis_mencion_agente_cambio | PERMISSIVE | UPDATE | vs010_agente | USING (cliente_id = ${CLIENTE_ACTUAL}) | CHECK (cliente_id = ${CLIENTE_ACTUAL})`,
  `analisis_mencion | analisis_mencion_agente_lee | PERMISSIVE | SELECT | vs010_agente | USING (cliente_id = ${CLIENTE_ACTUAL})`,
  "analisis_mencion | analisis_mencion_migrador_borra | PERMISSIVE | DELETE | vs010_migrador | USING true",
  "analisis_mencion | analisis_mencion_migrador_lee | PERMISSIVE | SELECT | vs010_migrador | USING true",
  `analisis_mencion | analisis_mencion_web_lee | PERMISSIVE | SELECT | vs010_app | USING ((cliente_id = ${CLIENTE_ACTUAL}) AND ((vence_en IS NULL) OR (vence_en > now())))`,
  `analisis_total_dia | analisis_total_dia_agente_alta | PERMISSIVE | INSERT | vs010_agente | CHECK (cliente_id = ${CLIENTE_ACTUAL})`,
  `analisis_total_dia | analisis_total_dia_agente_cambio | PERMISSIVE | UPDATE | vs010_agente | USING (cliente_id = ${CLIENTE_ACTUAL}) | CHECK (cliente_id = ${CLIENTE_ACTUAL})`,
  `analisis_total_dia | analisis_total_dia_agente_lee | PERMISSIVE | SELECT | vs010_agente | USING (cliente_id = ${CLIENTE_ACTUAL})`,
  "analisis_total_dia | analisis_total_dia_migrador_borra | PERMISSIVE | DELETE | vs010_migrador | USING true",
  "analisis_total_dia | analisis_total_dia_migrador_lee | PERMISSIVE | SELECT | vs010_migrador | USING true",
  `auditoria | auditoria_agente_alta | PERMISSIVE | INSERT | vs010_agente | CHECK ((cliente_id = ${CLIENTE_ACTUAL}) AND (accion = 'LECTURA_EJECUTADA'::text) AND (actor_id IS NULL))`,
  `auditoria | auditoria_app_alta | PERMISSIVE | INSERT | vs010_app | CHECK ((cliente_id = ${CLIENTE_ACTUAL}) AND (accion = 'CAMBIO_PARAMETRO'::text) AND (actor_id = ${USUARIO_ACTUAL}))`,
  `auditoria | auditoria_inquilino_lee | PERMISSIVE | SELECT | vs010_app | USING (cliente_id = ${CLIENTE_ACTUAL})`,
  "auditoria | auditoria_migrador_alta | PERMISSIVE | INSERT | vs010_migrador | CHECK true",
  "auditoria | auditoria_migrador_lee_revisar | PERMISSIVE | SELECT | vs010_migrador | USING (accion = 'X_REVISAR_EN_X'::text)",
  "auditoria_cuenta | auditoria_cuenta_migrador_alta | PERMISSIVE | INSERT | vs010_migrador | CHECK true",
  "aviso_aceptacion | aviso_aceptacion_migrador_borra | PERMISSIVE | DELETE | vs010_migrador | USING true",
  "aviso_aceptacion | aviso_aceptacion_migrador_lee | PERMISSIVE | SELECT | vs010_migrador | USING true",
  "aviso_aceptacion | aviso_aceptacion_web_alta | PERMISSIVE | INSERT | vs010_app | CHECK ((cliente_id = ( SELECT vs010_cliente_actual() AS vs010_cliente_actual)) AND (usuario_id = ( SELECT vs010_usuario_actual() AS vs010_usuario_actual)) AND (EXISTS ( SELECT 1\n   FROM usuario_cliente r\n  WHERE ((r.cliente_id = aviso_aceptacion.cliente_id) AND (r.usuario_id = aviso_aceptacion.usuario_id)))))",
  "aviso_candado | aviso_candado_migrador_cambio | PERMISSIVE | UPDATE | vs010_migrador | USING true | CHECK true",
  "aviso_candado | aviso_candado_migrador_lee | PERMISSIVE | SELECT | vs010_migrador | USING true",
  "aviso_cola | aviso_cola_migrador_alta | PERMISSIVE | INSERT | vs010_migrador | CHECK true",
  "aviso_cola | aviso_cola_migrador_borra | PERMISSIVE | DELETE | vs010_migrador | USING true",
  "aviso_cola | aviso_cola_migrador_cambio | PERMISSIVE | UPDATE | vs010_migrador | USING true | CHECK true",
  "aviso_cola | aviso_cola_migrador_lee | PERMISSIVE | SELECT | vs010_migrador | USING true",
  "aviso_despedida | aviso_despedida_migrador_alta | PERMISSIVE | INSERT | vs010_migrador | CHECK true",
  "aviso_despedida | aviso_despedida_migrador_borra | PERMISSIVE | DELETE | vs010_migrador | USING true",
  "aviso_despedida | aviso_despedida_migrador_cambio | PERMISSIVE | UPDATE | vs010_migrador | USING true | CHECK true",
  "aviso_despedida | aviso_despedida_migrador_lee | PERMISSIVE | SELECT | vs010_migrador | USING true",
  "aviso_destino | aviso_destino_migrador_alta | PERMISSIVE | INSERT | vs010_migrador | CHECK true",
  "aviso_destino | aviso_destino_migrador_borra | PERMISSIVE | DELETE | vs010_migrador | USING true",
  "aviso_destino | aviso_destino_migrador_cambio | PERMISSIVE | UPDATE | vs010_migrador | USING true | CHECK true",
  "aviso_destino | aviso_destino_migrador_lee | PERMISSIVE | SELECT | vs010_migrador | USING true",
  "aviso_destino | aviso_destino_web_horario | PERMISSIVE | UPDATE | vs010_app | USING ((cliente_id = ( SELECT vs010_cliente_actual() AS vs010_cliente_actual)) AND (usuario_id = ( SELECT vs010_usuario_actual() AS vs010_usuario_actual))) | CHECK ((cliente_id = ( SELECT vs010_cliente_actual() AS vs010_cliente_actual)) AND (usuario_id = ( SELECT vs010_usuario_actual() AS vs010_usuario_actual)))",
  "aviso_destino | aviso_destino_web_lee | PERMISSIVE | SELECT | vs010_app | USING ((cliente_id = ( SELECT vs010_cliente_actual() AS vs010_cliente_actual)) AND (usuario_id = ( SELECT vs010_usuario_actual() AS vs010_usuario_actual)))",
  "aviso_encendido | aviso_encendido_migrador_alta | PERMISSIVE | INSERT | vs010_migrador | CHECK true",
  "aviso_encendido | aviso_encendido_migrador_lee | PERMISSIVE | SELECT | vs010_migrador | USING true",
  "aviso_envio | aviso_envio_migrador_alta | PERMISSIVE | INSERT | vs010_migrador | CHECK true",
  "aviso_envio | aviso_envio_migrador_borra | PERMISSIVE | DELETE | vs010_migrador | USING true",
  "aviso_envio | aviso_envio_migrador_cambio | PERMISSIVE | UPDATE | vs010_migrador | USING true | CHECK true",
  "aviso_envio | aviso_envio_migrador_lee | PERMISSIVE | SELECT | vs010_migrador | USING true",
  "aviso_intento | aviso_intento_migrador_borra | PERMISSIVE | DELETE | vs010_migrador | USING true",
  "aviso_intento | aviso_intento_migrador_cambio | PERMISSIVE | UPDATE | vs010_migrador | USING true | CHECK true",
  "aviso_intento | aviso_intento_migrador_lee | PERMISSIVE | SELECT | vs010_migrador | USING true",
  "aviso_intento | aviso_intento_web_alta | PERMISSIVE | INSERT | vs010_app | CHECK ((cliente_id = ( SELECT vs010_cliente_actual() AS vs010_cliente_actual)) AND (usuario_id = ( SELECT vs010_usuario_actual() AS vs010_usuario_actual)) AND (EXISTS ( SELECT 1\n   FROM usuario_cliente r\n  WHERE ((r.cliente_id = aviso_intento.cliente_id) AND (r.usuario_id = aviso_intento.usuario_id)))))",
  "aviso_intento | aviso_intento_web_lee | PERMISSIVE | SELECT | vs010_app | USING ((cliente_id = ( SELECT vs010_cliente_actual() AS vs010_cliente_actual)) AND (usuario_id = ( SELECT vs010_usuario_actual() AS vs010_usuario_actual)))",
  "aviso_mensaje | aviso_mensaje_migrador_alta | PERMISSIVE | INSERT | vs010_migrador | CHECK true",
  "aviso_mensaje | aviso_mensaje_migrador_borra | PERMISSIVE | DELETE | vs010_migrador | USING true",
  "aviso_mensaje | aviso_mensaje_migrador_cambio | PERMISSIVE | UPDATE | vs010_migrador | USING true | CHECK true",
  "aviso_mensaje | aviso_mensaje_migrador_lee | PERMISSIVE | SELECT | vs010_migrador | USING true",
  "aviso_pico | aviso_pico_migrador_alta | PERMISSIVE | INSERT | vs010_migrador | CHECK true",
  "aviso_pico | aviso_pico_migrador_borra | PERMISSIVE | DELETE | vs010_migrador | USING true",
  "aviso_pico | aviso_pico_migrador_cambio | PERMISSIVE | UPDATE | vs010_migrador | USING true | CHECK true",
  "aviso_pico | aviso_pico_migrador_lee | PERMISSIVE | SELECT | vs010_migrador | USING true",
  "aviso_solicitud | aviso_solicitud_migrador_alta | PERMISSIVE | INSERT | vs010_migrador | CHECK true",
  "aviso_solicitud | aviso_solicitud_migrador_borra | PERMISSIVE | DELETE | vs010_migrador | USING true",
  "aviso_solicitud | aviso_solicitud_migrador_cambio | PERMISSIVE | UPDATE | vs010_migrador | USING true | CHECK true",
  "aviso_solicitud | aviso_solicitud_migrador_lee | PERMISSIVE | SELECT | vs010_migrador | USING true",
  "aviso_solicitud | aviso_solicitud_web_alta | PERMISSIVE | INSERT | vs010_app | CHECK ((cliente_id = ( SELECT vs010_cliente_actual() AS vs010_cliente_actual)) AND (usuario_id = ( SELECT vs010_usuario_actual() AS vs010_usuario_actual)) AND (EXISTS ( SELECT 1\n   FROM usuario_cliente r\n  WHERE ((r.cliente_id = aviso_solicitud.cliente_id) AND (r.usuario_id = aviso_solicitud.usuario_id)))))",
  "aviso_solicitud | aviso_solicitud_web_lee | PERMISSIVE | SELECT | vs010_app | USING ((cliente_id = ( SELECT vs010_cliente_actual() AS vs010_cliente_actual)) AND (usuario_id = ( SELECT vs010_usuario_actual() AS vs010_usuario_actual)))",
  "aviso_tope | aviso_tope_migrador_alta | PERMISSIVE | INSERT | vs010_migrador | CHECK true",
  "aviso_tope | aviso_tope_migrador_borra | PERMISSIVE | DELETE | vs010_migrador | USING true",
  "aviso_tope | aviso_tope_migrador_cambio | PERMISSIVE | UPDATE | vs010_migrador | USING true | CHECK true",
  "aviso_tope | aviso_tope_migrador_lee | PERMISSIVE | SELECT | vs010_migrador | USING true",
  "clave_maestra_comprobacion | clave_maestra_comprobacion_agente_lee | PERMISSIVE | SELECT | vs010_agente | USING true",
  "clave_maestra_comprobacion | clave_maestra_comprobacion_migrador_alta | PERMISSIVE | INSERT | vs010_migrador | CHECK true",
  "clave_maestra_comprobacion | clave_maestra_comprobacion_migrador_lee | PERMISSIVE | SELECT | vs010_migrador | USING true",
  `cliente | cliente_del_inquilino | PERMISSIVE | ALL | vs010_agente,vs010_app | USING (id = ${CLIENTE_ACTUAL}) | CHECK (id = ${CLIENTE_ACTUAL})`,
  "cliente | cliente_migrador_alta | PERMISSIVE | INSERT | vs010_migrador | CHECK true",
  "cliente | cliente_migrador_baja | PERMISSIVE | UPDATE | vs010_migrador | USING true | CHECK true",
  "cliente | cliente_migrador_lee | PERMISSIVE | SELECT | vs010_migrador | USING true",
  `cuenta_seguidores | cuenta_seguidores_inquilino_alta | PERMISSIVE | INSERT | vs010_agente | CHECK (cliente_id = ${CLIENTE_ACTUAL})`,
  `cuenta_seguidores | cuenta_seguidores_inquilino_lee | PERMISSIVE | SELECT | vs010_agente,vs010_app | USING (cliente_id = ${CLIENTE_ACTUAL})`,
  "cuenta_seguidores | cuenta_seguidores_migrador_borra | PERMISSIVE | DELETE | vs010_migrador | USING true",
  "cuenta_seguidores | cuenta_seguidores_migrador_lee | PERMISSIVE | SELECT | vs010_migrador | USING true",
  "enlace_acceso | enlace_acceso_migrador_alta | PERMISSIVE | INSERT | vs010_migrador | CHECK true",
  "enlace_acceso | enlace_acceso_migrador_cambio | PERMISSIVE | UPDATE | vs010_migrador | USING true | CHECK true",
  "enlace_acceso | enlace_acceso_migrador_lee | PERMISSIVE | SELECT | vs010_migrador | USING true",
  "enlace_acceso | enlace_acceso_migrador_purga | PERMISSIVE | DELETE | vs010_migrador | USING (vence_en < (now() - '30 days'::interval))",
  `gasto_ciclo | gasto_ciclo_inquilino_alta | PERMISSIVE | INSERT | vs010_agente | CHECK (cliente_id = ${CLIENTE_ACTUAL})`,
  `gasto_ciclo | gasto_ciclo_inquilino_cambio | PERMISSIVE | UPDATE | vs010_agente | USING (cliente_id = ${CLIENTE_ACTUAL}) | CHECK (cliente_id = ${CLIENTE_ACTUAL})`,
  `gasto_ciclo | gasto_ciclo_inquilino_lee | PERMISSIVE | SELECT | vs010_agente,vs010_app | USING (cliente_id = ${CLIENTE_ACTUAL})`,
  `gasto_reserva | gasto_reserva_inquilino_alta | PERMISSIVE | INSERT | vs010_agente | CHECK (cliente_id = ${CLIENTE_ACTUAL})`,
  `gasto_reserva | gasto_reserva_inquilino_cambio | PERMISSIVE | UPDATE | vs010_agente | USING (cliente_id = ${CLIENTE_ACTUAL}) | CHECK (cliente_id = ${CLIENTE_ACTUAL})`,
  `gasto_reserva | gasto_reserva_inquilino_lee | PERMISSIVE | SELECT | vs010_agente,vs010_app | USING (cliente_id = ${CLIENTE_ACTUAL})`,
  "intento_acceso | intento_acceso_migrador_alta | PERMISSIVE | INSERT | vs010_migrador | CHECK true",
  "intento_acceso | intento_acceso_migrador_cambio | PERMISSIVE | UPDATE | vs010_migrador | USING true | CHECK true",
  "intento_acceso | intento_acceso_migrador_lee | PERMISSIVE | SELECT | vs010_migrador | USING true",
  "intento_acceso | intento_acceso_migrador_purga | PERMISSIVE | DELETE | vs010_migrador | USING (hora < (now() - '30 days'::interval))",
  `lectura_cliente | lectura_cliente_inquilino_alta | PERMISSIVE | INSERT | vs010_agente | CHECK (cliente_id = ${CLIENTE_ACTUAL})`,
  `lectura_cliente | lectura_cliente_inquilino_cambio | PERMISSIVE | UPDATE | vs010_agente | USING (cliente_id = ${CLIENTE_ACTUAL}) | CHECK (cliente_id = ${CLIENTE_ACTUAL})`,
  `lectura_cliente | lectura_cliente_inquilino_lee | PERMISSIVE | SELECT | vs010_agente,vs010_app | USING (cliente_id = ${CLIENTE_ACTUAL})`,
  "lectura_cliente | lectura_cliente_migrador_borra | PERMISSIVE | DELETE | vs010_migrador | USING true",
  "lectura_cliente | lectura_cliente_migrador_cambio | PERMISSIVE | UPDATE | vs010_migrador | USING true | CHECK true",
  "lectura_cliente | lectura_cliente_migrador_lee | PERMISSIVE | SELECT | vs010_migrador | USING true",
  `lectura_fuente | lectura_fuente_inquilino_alta | PERMISSIVE | INSERT | vs010_agente | CHECK (cliente_id = ${CLIENTE_ACTUAL})`,
  `lectura_fuente | lectura_fuente_inquilino_cambio | PERMISSIVE | UPDATE | vs010_agente | USING (cliente_id = ${CLIENTE_ACTUAL}) | CHECK (cliente_id = ${CLIENTE_ACTUAL})`,
  `lectura_fuente | lectura_fuente_inquilino_lee | PERMISSIVE | SELECT | vs010_agente,vs010_app | USING (cliente_id = ${CLIENTE_ACTUAL})`,
  "lectura_fuente | lectura_fuente_migrador_borra | PERMISSIVE | DELETE | vs010_migrador | USING true",
  "lectura_fuente | lectura_fuente_migrador_lee | PERMISSIVE | SELECT | vs010_migrador | USING true",
  "llave_acceso | llave_acceso_migrador_alta | PERMISSIVE | INSERT | vs010_migrador | CHECK true",
  "llave_acceso | llave_acceso_migrador_cambio | PERMISSIVE | UPDATE | vs010_migrador | USING true | CHECK true",
  "llave_acceso | llave_acceso_migrador_lee | PERMISSIVE | SELECT | vs010_migrador | USING true",
  `llave_cliente | llave_cliente_inquilino_lee | PERMISSIVE | SELECT | vs010_agente,vs010_app | USING (cliente_id = ${CLIENTE_ACTUAL})`,
  "llave_cliente | llave_cliente_migrador_alta | PERMISSIVE | INSERT | vs010_migrador | CHECK true",
  "llave_cliente | llave_cliente_migrador_baja | PERMISSIVE | UPDATE | vs010_migrador | USING true | CHECK true",
  "llave_cliente | llave_cliente_migrador_lee | PERMISSIVE | SELECT | vs010_migrador | USING true",
  `parametro | parametro_inquilino_lee | PERMISSIVE | SELECT | vs010_agente,vs010_app | USING (cliente_id = ${CLIENTE_ACTUAL})`,
  "parametro | parametro_migrador_alta_temas | PERMISSIVE | INSERT | vs010_migrador | CHECK (clave = 'temas'::text)",
  "parametro | parametro_migrador_lee_temas | PERMISSIVE | SELECT | vs010_migrador | USING (clave = 'temas'::text)",
  `persona_vigilada | persona_vigilada_inquilino_lee | PERMISSIVE | SELECT | vs010_agente,vs010_app | USING (cliente_id = ${CLIENTE_ACTUAL})`,
  "persona_vigilada | persona_vigilada_migrador_alta | PERMISSIVE | INSERT | vs010_migrador | CHECK true",
  "persona_vigilada | persona_vigilada_migrador_borra | PERMISSIVE | DELETE | vs010_migrador | USING true",
  "persona_vigilada | persona_vigilada_migrador_lee | PERMISSIVE | SELECT | vs010_migrador | USING true",
  `publicacion | publicacion_agente_alta | PERMISSIVE | INSERT | vs010_agente | CHECK (cliente_id = ${CLIENTE_ACTUAL})`,
  `publicacion | publicacion_agente_bloquea | PERMISSIVE | UPDATE | vs010_agente | USING ((cliente_id = ${CLIENTE_ACTUAL}) AND (origen = 'mencion'::text) AND (vence_en <= now())) | CHECK false`,
  `publicacion | publicacion_agente_borra | PERMISSIVE | DELETE | vs010_agente | USING ((cliente_id = ${CLIENTE_ACTUAL}) AND (origen = 'mencion'::text) AND (vence_en <= now()))`,
  `publicacion | publicacion_agente_lee | PERMISSIVE | SELECT | vs010_agente | USING (cliente_id = ${CLIENTE_ACTUAL})`,
  "publicacion | publicacion_migrador_borra | PERMISSIVE | DELETE | vs010_migrador | USING true",
  "publicacion | publicacion_migrador_lee | PERMISSIVE | SELECT | vs010_migrador | USING true",
  `publicacion | publicacion_web_lee | PERMISSIVE | SELECT | vs010_app | USING ((cliente_id = ${CLIENTE_ACTUAL}) AND ((vence_en IS NULL) OR (vence_en > now())))`,
  `publicacion_cifras | publicacion_cifras_agente_alta | PERMISSIVE | INSERT | vs010_agente | CHECK (cliente_id = ${CLIENTE_ACTUAL})`,
  `publicacion_cifras | publicacion_cifras_agente_lee | PERMISSIVE | SELECT | vs010_agente | USING (cliente_id = ${CLIENTE_ACTUAL})`,
  "publicacion_cifras | publicacion_cifras_migrador_borra | PERMISSIVE | DELETE | vs010_migrador | USING true",
  "publicacion_cifras | publicacion_cifras_migrador_lee | PERMISSIVE | SELECT | vs010_migrador | USING true",
  `publicacion_cifras | publicacion_cifras_web_lee | PERMISSIVE | SELECT | vs010_app | USING ((cliente_id = ${CLIENTE_ACTUAL}) AND (EXISTS ( SELECT 1
   FROM publicacion p
  WHERE (p.id = publicacion_cifras.publicacion_id))))`,
  `publicacion_huella | publicacion_huella_agente_alta | PERMISSIVE | INSERT | vs010_agente | CHECK (cliente_id = ${CLIENTE_ACTUAL})`,
  `publicacion_huella | publicacion_huella_agente_bloquea | PERMISSIVE | UPDATE | vs010_agente | USING ((cliente_id = ${CLIENTE_ACTUAL}) AND (vence_en <= now())) | CHECK false`,
  `publicacion_huella | publicacion_huella_agente_borra | PERMISSIVE | DELETE | vs010_agente | USING ((cliente_id = ${CLIENTE_ACTUAL}) AND (vence_en <= now()))`,
  `publicacion_huella | publicacion_huella_agente_lee | PERMISSIVE | SELECT | vs010_agente | USING (cliente_id = ${CLIENTE_ACTUAL})`,
  "publicacion_huella | publicacion_huella_migrador_alta | PERMISSIVE | INSERT | vs010_migrador | CHECK true",
  "publicacion_huella | publicacion_huella_migrador_borra | PERMISSIVE | DELETE | vs010_migrador | USING true",
  "publicacion_huella | publicacion_huella_migrador_cambio | PERMISSIVE | UPDATE | vs010_migrador | USING true | CHECK true",
  "publicacion_huella | publicacion_huella_migrador_lee | PERMISSIVE | SELECT | vs010_migrador | USING true",
  `publicacion_tercero | publicacion_tercero_agente_alta | PERMISSIVE | INSERT | vs010_agente | CHECK ((cliente_id = ${CLIENTE_ACTUAL}) AND (vence_en <= (now() + '30 days'::interval)))`,
  `publicacion_tercero | publicacion_tercero_agente_bloquea | PERMISSIVE | UPDATE | vs010_agente | USING ((cliente_id = ${CLIENTE_ACTUAL}) AND (vence_en <= now())) | CHECK false`,
  `publicacion_tercero | publicacion_tercero_agente_borra | PERMISSIVE | DELETE | vs010_agente | USING ((cliente_id = ${CLIENTE_ACTUAL}) AND (vence_en <= now()))`,
  `publicacion_tercero | publicacion_tercero_agente_lee | PERMISSIVE | SELECT | vs010_agente | USING (cliente_id = ${CLIENTE_ACTUAL})`,
  "publicacion_tercero | publicacion_tercero_migrador_borra | PERMISSIVE | DELETE | vs010_migrador | USING true",
  "publicacion_tercero | publicacion_tercero_migrador_lee | PERMISSIVE | SELECT | vs010_migrador | USING true",
  "reto_gastado | reto_gastado_migrador_alta | PERMISSIVE | INSERT | vs010_migrador | CHECK true",
  "reto_gastado | reto_gastado_migrador_lee | PERMISSIVE | SELECT | vs010_migrador | USING true",
  "reto_gastado | reto_gastado_migrador_purga | PERMISSIVE | DELETE | vs010_migrador | USING (vence_en < (now() - '01:00:00'::interval))",
  "sesion | sesion_migrador_alta | PERMISSIVE | INSERT | vs010_migrador | CHECK true",
  "sesion | sesion_migrador_cambio | PERMISSIVE | UPDATE | vs010_migrador | USING true | CHECK true",
  "sesion | sesion_migrador_lee | PERMISSIVE | SELECT | vs010_migrador | USING true",
  "sesion | sesion_migrador_purga | PERMISSIVE | DELETE | vs010_migrador | USING (vence_en < (now() - '30 days'::interval))",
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
  `x_autorizacion | x_autorizacion_inquilino_cambio | PERMISSIVE | UPDATE | vs010_agente,vs010_app | USING (cliente_id = ${CLIENTE_ACTUAL}) | CHECK (cliente_id = ${CLIENTE_ACTUAL})`,
  `x_autorizacion | x_autorizacion_inquilino_lee | PERMISSIVE | SELECT | vs010_agente,vs010_app | USING (cliente_id = ${CLIENTE_ACTUAL})`,
  "x_autorizacion | x_autorizacion_migrador_borra | PERMISSIVE | DELETE | vs010_migrador | USING true",
  "x_autorizacion | x_autorizacion_migrador_cambio | PERMISSIVE | UPDATE | vs010_migrador | USING true | CHECK true",
  "x_autorizacion | x_autorizacion_migrador_lee | PERMISSIVE | SELECT | vs010_migrador | USING true",
  `x_autorizacion | x_autorizacion_web_alta | PERMISSIVE | INSERT | vs010_app | CHECK ((cliente_id = ${CLIENTE_ACTUAL}) AND (estado = 'canjeando'::text) AND (iniciada_por = ${USUARIO_ACTUAL}))`,
  `x_cuenta | x_cuenta_inquilino_alta | PERMISSIVE | INSERT | vs010_app | CHECK (cliente_id = ${CLIENTE_ACTUAL})`,
  `x_cuenta | x_cuenta_inquilino_lee | PERMISSIVE | SELECT | vs010_agente,vs010_app | USING (cliente_id = ${CLIENTE_ACTUAL})`,
  "x_cuenta | x_cuenta_migrador_alta | PERMISSIVE | INSERT | vs010_migrador | CHECK true",
  "x_cuenta | x_cuenta_migrador_borra | PERMISSIVE | DELETE | vs010_migrador | USING true",
  "x_cuenta | x_cuenta_migrador_cambio | PERMISSIVE | UPDATE | vs010_migrador | USING true | CHECK true",
  "x_cuenta | x_cuenta_migrador_lee | PERMISSIVE | SELECT | vs010_migrador | USING true",
  `x_estado | x_estado_inquilino_alta | PERMISSIVE | INSERT | vs010_agente | CHECK (cliente_id = ${CLIENTE_ACTUAL})`,
  `x_estado | x_estado_inquilino_cambio | PERMISSIVE | UPDATE | vs010_agente | USING (cliente_id = ${CLIENTE_ACTUAL}) | CHECK (cliente_id = ${CLIENTE_ACTUAL})`,
  `x_estado | x_estado_inquilino_lee | PERMISSIVE | SELECT | vs010_agente,vs010_app | USING (cliente_id = ${CLIENTE_ACTUAL})`,
  `x_intento | x_intento_agente_borra | PERMISSIVE | DELETE | vs010_agente | USING (cliente_id = ${CLIENTE_ACTUAL})`,
  `x_intento | x_intento_agente_lee | PERMISSIVE | SELECT | vs010_agente | USING (cliente_id = ${CLIENTE_ACTUAL})`,
  "x_intento | x_intento_migrador_borra | PERMISSIVE | DELETE | vs010_migrador | USING true",
  "x_intento | x_intento_migrador_lee | PERMISSIVE | SELECT | vs010_migrador | USING true",
  `x_intento | x_intento_web_alta | PERMISSIVE | INSERT | vs010_app | CHECK ((cliente_id = ${CLIENTE_ACTUAL}) AND (usuario_id = ${USUARIO_ACTUAL}))`,
  `x_intento | x_intento_web_borra | PERMISSIVE | DELETE | vs010_app | USING (cliente_id = ${CLIENTE_ACTUAL})`,
  `x_intento | x_intento_web_lee | PERMISSIVE | SELECT | vs010_app | USING (cliente_id = ${CLIENTE_ACTUAL})`,
];

/** Firma completa de cada una: un argumento o una columna de salida que cambie se ve aquí. */
const FUNCIONES_DEFINER = [
  "vs010_admin_cierra() -> trigger | vs010_migrador | search_path=pg_catalog, pg_temp",
  "vs010_aviso_aceptacion_texto() -> trigger | vs010_migrador | search_path=pg_catalog, pg_temp",
  "vs010_aviso_apagar() -> void | vs010_migrador | search_path=pg_catalog, pg_temp",
  "vs010_aviso_baja() -> trigger | vs010_migrador | search_path=pg_catalog, pg_temp",
  "vs010_aviso_cola_baja() -> trigger | vs010_migrador | search_path=pg_catalog, pg_temp",
  "vs010_aviso_cola_purgar() -> integer | vs010_migrador | search_path=pg_catalog, pg_temp;lock_timeout=3s",
  "vs010_aviso_corte() -> trigger | vs010_migrador | search_path=pg_catalog, pg_temp",
  "vs010_aviso_despedida_cerrar(p_id uuid) -> void | vs010_migrador | search_path=pg_catalog, pg_temp",
  "vs010_aviso_despedida_no_abre(p_id uuid) -> void | vs010_migrador | search_path=pg_catalog, pg_temp",
  "vs010_aviso_despedida_resultado(p_id uuid, p_intento integer, p_resultado text, p_definitivo boolean) -> boolean | vs010_migrador | search_path=pg_catalog, pg_temp;lock_timeout=3s",
  "vs010_aviso_despedida_tomar(p_id uuid) -> integer | vs010_migrador | search_path=pg_catalog, pg_temp;lock_timeout=3s",
  "vs010_aviso_despedidas() -> TABLE(id uuid, usuario uuid, sobre jsonb, llave_version integer) | vs010_migrador | search_path=pg_catalog, pg_temp",
  "vs010_aviso_destinos() -> TABLE(usuario uuid, sobre jsonb, llave_version integer, desde text, hasta text) | vs010_migrador | search_path=pg_catalog, pg_temp",
  "vs010_aviso_emitir(p_solicitud uuid, p_numero_huella bytea, p_ultimos text, p_codigo_huella bytea) -> boolean | vs010_migrador | search_path=pg_catalog, pg_temp;lock_timeout=3s",
  "vs010_aviso_encender(p_canal text) -> timestamp with time zone | vs010_migrador | search_path=pg_catalog, pg_temp;lock_timeout=3s",
  "vs010_aviso_envio_cerrar(p_envio uuid, p_intento integer, p_resultado text, p_definitivo boolean) -> boolean | vs010_migrador | search_path=pg_catalog, pg_temp;lock_timeout=3s",
  "vs010_aviso_envio_no_abre(p_envio uuid, p_intento integer) -> void | vs010_migrador | search_path=pg_catalog, pg_temp;lock_timeout=3s",
  "vs010_aviso_envio_revisar(p_canal text, p_zona text) -> TABLE(aviso uuid, tipo text, usuario uuid, motivo text) | vs010_migrador | search_path=pg_catalog, pg_temp;lock_timeout=3s",
  "vs010_aviso_envio_sin_llave(p_canal text) -> void | vs010_migrador | search_path=pg_catalog, pg_temp;lock_timeout=3s",
  "vs010_aviso_envio_tomar(p_aviso uuid, p_usuario uuid, p_canal text, p_zona text, p_tope_alerta integer, p_tope_corte integer, p_total_alerta integer, p_total_corte integer, p_reserva integer) -> TABLE(sale boolean, motivo text, cambio boolean, envio uuid, intento integer, tipo text, desde timestamp with time zone, dice_tope text, sobre jsonb, llave_version integer) | vs010_migrador | search_path=pg_catalog, pg_temp;lock_timeout=3s",
  "vs010_aviso_evaluar() -> integer | vs010_migrador | search_path=pg_catalog, pg_temp;lock_timeout=3s",
  "vs010_aviso_horario_audita() -> trigger | vs010_migrador | search_path=pg_catalog, pg_temp",
  "vs010_aviso_intento_tope() -> trigger | vs010_migrador | search_path=pg_catalog, pg_temp",
  "vs010_aviso_pico_anotar(p_nivel text, p_calma_min integer, p_cierre_min integer) -> text | vs010_migrador | search_path=pg_catalog, pg_temp;lock_timeout=3s",
  "vs010_aviso_por_atender() -> TABLE(solicitud uuid, usuario uuid, sobre jsonb, llave_version integer) | vs010_migrador | search_path=pg_catalog, pg_temp",
  "vs010_aviso_purgar() -> integer | vs010_migrador | search_path=pg_catalog, pg_temp",
  "vs010_aviso_solicitud_cuida() -> trigger | vs010_migrador | search_path=pg_catalog, pg_temp",
  "vs010_aviso_turno() -> boolean | vs010_migrador | search_path=pg_catalog, pg_temp;lock_timeout=3s",
  "vs010_baja_borra_lectura() -> trigger | vs010_migrador | search_path=pg_catalog, pg_temp",
  "vs010_baja_borra_persona() -> trigger | vs010_migrador | search_path=pg_catalog, pg_temp",
  "vs010_cliente_actual() -> uuid | vs010_migrador | search_path=pg_catalog, pg_temp",
  "vs010_cliente_admitido(p_usuario uuid, p_cliente uuid) -> boolean | vs010_migrador | search_path=pg_catalog, pg_temp",
  "vs010_clientes_activos() -> SETOF uuid | vs010_migrador | search_path=pg_catalog, pg_temp",
  "vs010_cuenta_purgar() -> integer | vs010_migrador | search_path=pg_catalog, pg_temp",
  "vs010_enlace_crear(p_usuario uuid, p_huella bytea, p_actor uuid) -> timestamp with time zone | vs010_migrador | search_path=pg_catalog, pg_temp",
  "vs010_enlace_mirar(p_enlace bytea, p_rp_id text) -> TABLE(identificador bytea, excluidas bytea[]) | vs010_migrador | search_path=pg_catalog, pg_temp",
  "vs010_entrada_completar(p_credencial bytea, p_rp_id text, p_reto bytea, p_reto_vence timestamp with time zone, p_contador bigint, p_sesion bytea, p_vida_min integer, p_inactividad_min integer) -> timestamp with time zone | vs010_migrador | search_path=pg_catalog, pg_temp",
  "vs010_intento_anotar(p_operacion text, p_motivo text, p_credencial bytea, p_enlace bytea) -> boolean | vs010_migrador | search_path=pg_catalog, pg_temp",
  "vs010_llave_leer(p_credencial bytea, p_rp_id text) -> TABLE(clave_publica bytea, contador bigint, identificador bytea) | vs010_migrador | search_path=pg_catalog, pg_temp",
  "vs010_llaves_revocar(p_usuario uuid, p_llave uuid, p_actor uuid) -> TABLE(llaves integer, enlaces integer, sesiones integer) | vs010_migrador | search_path=pg_catalog, pg_temp",
  "vs010_olvidar_publicacion(p_x_id text, p_huella bytea, p_motivo text) -> void | vs010_migrador | search_path=pg_catalog, pg_temp",
  "vs010_registro_completar(p_enlace bytea, p_reto bytea, p_reto_vence timestamp with time zone, p_credencial bytea, p_clave_publica bytea, p_algoritmo integer, p_contador bigint, p_identificador bytea, p_rp_id text, p_equipo text, p_sincronizable boolean, p_sesion bytea, p_vida_min integer, p_inactividad_min integer) -> timestamp with time zone | vs010_migrador | search_path=pg_catalog, pg_temp",
  "vs010_reto_gastar(p_reto bytea, p_proposito text, p_vence timestamp with time zone) -> void | vs010_migrador | search_path=pg_catalog, pg_temp",
  "vs010_sesion_abrir(p_usuario uuid, p_llave uuid, p_huella bytea, p_vida_min integer, p_inactividad_min integer) -> timestamp with time zone | vs010_migrador | search_path=pg_catalog, pg_temp",
  "vs010_sesion_cerrar(p_huella bytea) -> boolean | vs010_migrador | search_path=pg_catalog, pg_temp",
  "vs010_sesion_clientes(p_huella bytea) -> TABLE(cliente uuid, nombre_cliente text) | vs010_migrador | search_path=pg_catalog, pg_temp",
  "vs010_sesion_del_pase() -> TABLE(usuario uuid, cliente uuid) | vs010_migrador | search_path=pg_catalog, pg_temp",
  "vs010_sesion_fijar_cliente(p_huella bytea, p_huella_nueva bytea, p_cliente uuid) -> boolean | vs010_migrador | search_path=pg_catalog, pg_temp",
  "vs010_sesion_mirar(p_huella bytea) -> TABLE(motivo text, usuario uuid, cliente uuid, vence timestamp with time zone) | vs010_migrador | search_path=pg_catalog, pg_temp",
  "vs010_sesion_sin_alargar() -> trigger | vs010_migrador | search_path=pg_catalog, pg_temp",
  "vs010_sesion_tomar(p_huella bytea) -> TABLE(sesion uuid, de_usuario uuid, en_cliente uuid, vence_el timestamp with time zone, inactiva boolean) | vs010_migrador | search_path=pg_catalog, pg_temp",
  "vs010_sesion_validar(p_huella bytea) -> TABLE(motivo text, usuario uuid, cliente uuid, vence timestamp with time zone) | vs010_migrador | search_path=pg_catalog, pg_temp",
  "vs010_sesion_viva(p_huella bytea) -> TABLE(sesion uuid, de_usuario uuid, en_cliente uuid, vence_el timestamp with time zone, inactiva boolean) | vs010_migrador | search_path=pg_catalog, pg_temp",
  "vs010_usuario_actual() -> uuid | vs010_migrador | search_path=pg_catalog, pg_temp",
  "vs010_usuario_baja_cierra() -> trigger | vs010_migrador | search_path=pg_catalog, pg_temp",
  "vs010_x_audita() -> trigger | vs010_migrador | search_path=pg_catalog, pg_temp",
  "vs010_x_baja() -> trigger | vs010_migrador | search_path=pg_catalog, pg_temp",
  "vs010_x_candado() -> void | vs010_migrador | search_path=pg_catalog, pg_temp",
  "vs010_x_olvidar_intento() -> void | vs010_migrador | search_path=pg_catalog, pg_temp",
  "vs010_x_tomar_intento(p_state bytea, p_sesion bytea, p_ahora timestamp with time zone) -> TABLE(id uuid, verificador_sobre jsonb, llave_version integer) | vs010_migrador | search_path=pg_catalog, pg_temp",
];

const PERMISOS = [
  "vs010_agente DELETE analisis_mencion",
  "vs010_agente DELETE publicacion",
  "vs010_agente DELETE publicacion_huella",
  "vs010_agente DELETE publicacion_tercero",
  "vs010_agente DELETE x_intento",
  "vs010_agente EXECUTE vs010_aviso_cola_purgar",
  "vs010_agente EXECUTE vs010_aviso_despedida_no_abre",
  "vs010_agente EXECUTE vs010_aviso_despedida_resultado",
  "vs010_agente EXECUTE vs010_aviso_despedida_tomar",
  "vs010_agente EXECUTE vs010_aviso_despedidas",
  "vs010_agente EXECUTE vs010_aviso_destinos",
  "vs010_agente EXECUTE vs010_aviso_emitir",
  "vs010_agente EXECUTE vs010_aviso_encender",
  "vs010_agente EXECUTE vs010_aviso_envio_cerrar",
  "vs010_agente EXECUTE vs010_aviso_envio_no_abre",
  "vs010_agente EXECUTE vs010_aviso_envio_revisar",
  "vs010_agente EXECUTE vs010_aviso_envio_sin_llave",
  "vs010_agente EXECUTE vs010_aviso_envio_tomar",
  "vs010_agente EXECUTE vs010_aviso_evaluar",
  "vs010_agente EXECUTE vs010_aviso_pico_anotar",
  "vs010_agente EXECUTE vs010_aviso_por_atender",
  "vs010_agente EXECUTE vs010_aviso_purgar",
  "vs010_agente EXECUTE vs010_aviso_turno",
  "vs010_agente EXECUTE vs010_cliente_actual",
  "vs010_agente EXECUTE vs010_clientes_activos",
  "vs010_agente EXECUTE vs010_x_candado",
  "vs010_agente INSERT cuenta_seguidores",
  "vs010_agente INSERT de columnas analisis_mencion",
  "vs010_agente INSERT de columnas analisis_total_dia",
  "vs010_agente INSERT de columnas gasto_ciclo",
  "vs010_agente INSERT de columnas gasto_reserva",
  "vs010_agente INSERT de columnas lectura_cliente",
  "vs010_agente INSERT de columnas publicacion",
  "vs010_agente INSERT de columnas publicacion_cifras",
  "vs010_agente INSERT lectura_fuente",
  "vs010_agente INSERT publicacion_huella",
  "vs010_agente INSERT publicacion_tercero",
  "vs010_agente INSERT x_estado",
  "vs010_agente SELECT analisis_mencion",
  "vs010_agente SELECT analisis_total_dia",
  "vs010_agente SELECT clave_maestra_comprobacion",
  "vs010_agente SELECT cuenta_seguidores",
  "vs010_agente SELECT de columnas x_intento",
  "vs010_agente SELECT gasto_ciclo",
  "vs010_agente SELECT gasto_reserva",
  "vs010_agente SELECT lectura_cliente",
  "vs010_agente SELECT lectura_fuente",
  "vs010_agente SELECT llave_cliente",
  "vs010_agente SELECT parametro",
  "vs010_agente SELECT persona_vigilada",
  "vs010_agente SELECT publicacion",
  "vs010_agente SELECT publicacion_cifras",
  "vs010_agente SELECT publicacion_huella",
  "vs010_agente SELECT publicacion_tercero",
  "vs010_agente SELECT x_autorizacion",
  "vs010_agente SELECT x_cuenta",
  "vs010_agente SELECT x_estado",
  "vs010_agente UPDATE de columnas analisis_mencion",
  "vs010_agente UPDATE de columnas analisis_total_dia",
  "vs010_agente UPDATE de columnas gasto_ciclo",
  "vs010_agente UPDATE de columnas gasto_reserva",
  "vs010_agente UPDATE de columnas lectura_cliente",
  "vs010_agente UPDATE de columnas lectura_fuente",
  "vs010_agente UPDATE de columnas publicacion",
  "vs010_agente UPDATE de columnas publicacion_huella",
  "vs010_agente UPDATE de columnas publicacion_tercero",
  "vs010_agente UPDATE de columnas x_autorizacion",
  "vs010_agente UPDATE de columnas x_estado",
  "vs010_app EXECUTE vs010_aviso_apagar",
  "vs010_app EXECUTE vs010_cliente_actual",
  "vs010_app EXECUTE vs010_sesion_cerrar",
  "vs010_app EXECUTE vs010_sesion_clientes",
  "vs010_app EXECUTE vs010_sesion_fijar_cliente",
  "vs010_app EXECUTE vs010_sesion_mirar",
  "vs010_app EXECUTE vs010_sesion_validar",
  "vs010_app EXECUTE vs010_usuario_actual",
  "vs010_app EXECUTE vs010_x_candado",
  "vs010_app EXECUTE vs010_x_olvidar_intento",
  "vs010_app EXECUTE vs010_x_tomar_intento",
  "vs010_app INSERT de columnas aviso_aceptacion",
  "vs010_app INSERT de columnas aviso_intento",
  "vs010_app INSERT de columnas aviso_solicitud",
  "vs010_app INSERT de columnas x_autorizacion",
  "vs010_app INSERT de columnas x_cuenta",
  "vs010_app INSERT x_intento",
  "vs010_app SELECT de columnas analisis_mencion",
  "vs010_app SELECT de columnas aviso_destino",
  "vs010_app SELECT de columnas aviso_solicitud",
  "vs010_app SELECT de columnas gasto_ciclo",
  "vs010_app SELECT de columnas gasto_reserva",
  "vs010_app SELECT de columnas lectura_fuente",
  "vs010_app SELECT de columnas llave_cliente",
  "vs010_app SELECT de columnas parametro",
  "vs010_app SELECT de columnas persona_vigilada",
  "vs010_app SELECT de columnas publicacion",
  "vs010_app SELECT de columnas usuario",
  "vs010_app SELECT de columnas usuario_cliente",
  "vs010_app SELECT de columnas x_autorizacion",
  "vs010_app SELECT de columnas x_cuenta",
  "vs010_app SELECT de columnas x_intento",
  "vs010_app SELECT x_estado",
  "vs010_app UPDATE de columnas aviso_destino",
  "vs010_app UPDATE de columnas x_autorizacion",
  "vs010_ingreso EXECUTE vs010_cuenta_purgar",
  "vs010_ingreso EXECUTE vs010_enlace_mirar",
  "vs010_ingreso EXECUTE vs010_entrada_completar",
  "vs010_ingreso EXECUTE vs010_intento_anotar",
  "vs010_ingreso EXECUTE vs010_llave_leer",
  "vs010_ingreso EXECUTE vs010_registro_completar",
];

const PERMISOS_POR_COLUMNA = [
  "vs010_agente INSERT analisis_mencion (cliente_id, creada_en, leida_en, publicacion_id, vence_en)",
  "vs010_agente INSERT analisis_total_dia (cantidad, cliente_id, dia, estado, gravedad, postura, tema)",
  "vs010_agente INSERT gasto_ciclo (cliente_id, fin, inicio, servicio, tope_propio_micro)",
  "vs010_agente INSERT gasto_reserva (abierta_en, ciclo_inicio, cliente_id, dia, peor_micro, propio, servicio)",
  "vs010_agente INSERT lectura_cliente (cliente_id)",
  "vs010_agente INSERT publicacion (autor_x_id, cliente_id, conversacion_x_id, creada_en, id, llave_version, origen, responde_a_x_id, texto_sobre, tipo, vence_en, x_id)",
  "vs010_agente INSERT publicacion_cifras (citas, cliente_id, leida_en, me_gusta, publicacion_id, reposts, respuestas, vistas)",
  "vs010_agente SELECT x_intento (cliente_id, vence_en)",
  "vs010_agente UPDATE analisis_mencion (cerrada_en, contexto, creada_en, duracion_ms, estado, fallos_propios, gravedad, leida_en, modelo, motivo, postura, proximo_en, publicacion_id, tema, turno_id, turno_vence_en, ultimo_intento_en, vence_en, version_instrucciones)",
  "vs010_agente UPDATE analisis_total_dia (cantidad)",
  "vs010_agente UPDATE gasto_ciclo (actualizado_en, tope_propio_micro, total_micro)",
  "vs010_agente UPDATE gasto_reserva (cerrada_en, costo_micro, estado)",
  "vs010_agente UPDATE lectura_cliente (dia_acierto_en, dia_sin_acierto_desde, extras_no_antes_de, hora_acierto_en, hora_dia, hora_sin_acierto_desde, propio_fallas, propio_hasta, propio_motivo, propio_sin_leer_desde, relectura_dia, relectura_hora_hasta, relectura_hora_no_antes_de, seguidores_acierto_en, seguidores_dia, seguidores_sin_acierto_desde, turno_id, turno_vence_en)",
  "vs010_agente UPDATE lectura_fuente (apartadas, candidata, cursor, descartadas, desde_fecha, desde_id, dudoso_hasta, historia_parcial, historia_parcial_en, iniciado_en, marca, marca_en, por_pagina, posible_hueco, posible_hueco_en, recibidas, vueltas)",
  "vs010_agente UPDATE publicacion (cliente_id)",
  "vs010_agente UPDATE publicacion_huella (cliente_id)",
  "vs010_agente UPDATE publicacion_tercero (cliente_id)",
  "vs010_agente UPDATE x_autorizacion (acceso_emitido_en, acceso_vence_en, cuenta_nombre, cuenta_usuario, cuenta_x_id, estado, intentos, llave_version, motivo, permiso_sobrante, permiso_sobre, permisos, proximo_en, renovacion_envios, renovacion_rechazos, retiro_acceso_en, retiro_acceso_error, retiro_acceso_estado, retiro_comprobacion_en, retiro_comprobacion_estado, retiro_renovacion_en, retiro_renovacion_error, retiro_renovacion_estado, retiros_enviados, revisar_en_x, token_version, turno_aplicado, turno_id, turno_vence_en, vence_en)",
  "vs010_agente UPDATE x_estado (fallas, freno_dia, freno_proximo, freno_sondeos, hasta, motivo)",
  "vs010_app INSERT aviso_aceptacion (cliente_id, id, texto_version, usuario_id)",
  "vs010_app INSERT aviso_intento (cliente_id, codigo_huella, id, solicitud_id, usuario_id)",
  "vs010_app INSERT aviso_solicitud (aceptacion_id, cliente_id, id, llave_version, numero_sobre, usuario_id)",
  "vs010_app INSERT x_autorizacion (cliente_id, creada_en, estado, id, iniciada_por, vence_en)",
  "vs010_app INSERT x_cuenta (cliente_id, cuenta_x_id)",
  "vs010_app SELECT analisis_mencion (cerrada_en, cliente_id, creada_en, estado, gravedad, motivo, postura, publicacion_id, tema, ultimo_intento_en, vence_en)",
  "vs010_app SELECT aviso_destino (cliente_id, confirmado_en, horario_desde, horario_hasta, ultimos, usuario_id)",
  "vs010_app SELECT aviso_solicitud (aceptacion_id, cliente_id, estado, id, pedida_en, restantes, ultimos, usuario_id, vence_en)",
  "vs010_app SELECT gasto_ciclo (cliente_id, fin, inicio, previo_micro, servicio, tope_propio_micro, total_micro)",
  "vs010_app SELECT gasto_reserva (ciclo_inicio, cliente_id, costo_micro, dia, estado, peor_micro, propio, servicio)",
  "vs010_app SELECT lectura_fuente (cliente_id, dudoso_hasta, fuente, marca_en, por_pagina, posible_hueco)",
  "vs010_app SELECT llave_cliente (cliente_id, destruida_en, kid_maestra, sobre, version)",
  "vs010_app SELECT parametro (clave, cliente_id, id, valor, version)",
  "vs010_app SELECT persona_vigilada (cliente_id, cuenta_x_id)",
  "vs010_app SELECT publicacion (autor_x_id, cliente_id, creada_en, id, leida_en, origen, vence_en)",
  "vs010_app SELECT usuario (estado, id)",
  "vs010_app SELECT usuario_cliente (cliente_id, usuario_id)",
  "vs010_app SELECT x_autorizacion (cliente_id, confirmada_en, creada_en, cuenta_nombre, cuenta_usuario, cuenta_x_id, estado, id, iniciada_por, motivo, orden, revisar_en_x, vence_en)",
  "vs010_app SELECT x_cuenta (cliente_id, cuenta_x_id, es_duena)",
  "vs010_app SELECT x_intento (vence_en)",
  "vs010_app UPDATE aviso_destino (horario_desde, horario_hasta)",
  "vs010_app UPDATE x_autorizacion (acceso_emitido_en, acceso_vence_en, confirmada_en, estado, llave_version, motivo, permiso_sobre, permisos, revisar_en_x, vence_en)",
  "vs010_migrador UPDATE cliente (baja_en, estado)",
  "vs010_migrador UPDATE llave_cliente (destruida_en, sobre)",
  "vs010_migrador UPDATE usuario (estado)",
];

/** tabla | disparador | estado | definición completa (una condición WHEN o un cambio de columnas se ve aquí) */
const DISPARADORES: string[] = [
  "administrador_idc | administrador_idc_cierra | O | CREATE TRIGGER administrador_idc_cierra AFTER INSERT ON public.administrador_idc FOR EACH ROW EXECUTE FUNCTION vs010_admin_cierra()",
  "auditoria | auditoria_sin_cambios | O | CREATE TRIGGER auditoria_sin_cambios BEFORE DELETE OR UPDATE ON public.auditoria FOR EACH STATEMENT EXECUTE FUNCTION vs010_solo_insercion()",
  "auditoria | auditoria_sin_vaciado | O | CREATE TRIGGER auditoria_sin_vaciado BEFORE TRUNCATE ON public.auditoria FOR EACH STATEMENT EXECUTE FUNCTION vs010_solo_insercion()",
  "auditoria_cuenta | auditoria_cuenta_sin_cambios | O | CREATE TRIGGER auditoria_cuenta_sin_cambios BEFORE DELETE OR UPDATE ON public.auditoria_cuenta FOR EACH STATEMENT EXECUTE FUNCTION vs010_solo_insercion()",
  "auditoria_cuenta | auditoria_cuenta_sin_vaciado | O | CREATE TRIGGER auditoria_cuenta_sin_vaciado BEFORE TRUNCATE ON public.auditoria_cuenta FOR EACH STATEMENT EXECUTE FUNCTION vs010_solo_insercion()",
  "aviso_aceptacion | aviso_aceptacion_sin_borrado | O | CREATE TRIGGER aviso_aceptacion_sin_borrado BEFORE DELETE ON public.aviso_aceptacion FOR EACH ROW EXECUTE FUNCTION vs010_aviso_aceptacion_fija()",
  "aviso_aceptacion | aviso_aceptacion_sin_cambios | O | CREATE TRIGGER aviso_aceptacion_sin_cambios BEFORE UPDATE OR TRUNCATE ON public.aviso_aceptacion FOR EACH STATEMENT EXECUTE FUNCTION vs010_aviso_aceptacion_fija()",
  "aviso_aceptacion | aviso_aceptacion_texto | O | CREATE TRIGGER aviso_aceptacion_texto BEFORE INSERT ON public.aviso_aceptacion FOR EACH ROW EXECUTE FUNCTION vs010_aviso_aceptacion_texto()",
  "aviso_destino | aviso_destino_cuida | O | CREATE TRIGGER aviso_destino_cuida BEFORE UPDATE ON public.aviso_destino FOR EACH ROW EXECUTE FUNCTION vs010_aviso_destino_cuida()",
  "aviso_destino | aviso_destino_horario | O | CREATE TRIGGER aviso_destino_horario AFTER UPDATE OF horario_desde, horario_hasta ON public.aviso_destino FOR EACH ROW WHEN (((old.horario_desde IS DISTINCT FROM new.horario_desde) OR (old.horario_hasta IS DISTINCT FROM new.horario_hasta))) EXECUTE FUNCTION vs010_aviso_horario_audita()",
  "aviso_intento | aviso_intento_tope | O | CREATE TRIGGER aviso_intento_tope AFTER INSERT ON public.aviso_intento FOR EACH ROW EXECUTE FUNCTION vs010_aviso_intento_tope()",
  "aviso_intento | aviso_intento_turno | O | CREATE TRIGGER aviso_intento_turno BEFORE INSERT ON public.aviso_intento FOR EACH ROW EXECUTE FUNCTION vs010_aviso_intento_tope()",
  "aviso_solicitud | aviso_solicitud_cuida | O | CREATE TRIGGER aviso_solicitud_cuida BEFORE INSERT OR UPDATE ON public.aviso_solicitud FOR EACH ROW EXECUTE FUNCTION vs010_aviso_solicitud_cuida()",
  "clave_maestra_comprobacion | clave_maestra_comprobacion_sin_cambios | O | CREATE TRIGGER clave_maestra_comprobacion_sin_cambios BEFORE DELETE OR UPDATE ON public.clave_maestra_comprobacion FOR EACH STATEMENT EXECUTE FUNCTION vs010_solo_insercion()",
  "clave_maestra_comprobacion | clave_maestra_comprobacion_sin_vaciado | O | CREATE TRIGGER clave_maestra_comprobacion_sin_vaciado BEFORE TRUNCATE ON public.clave_maestra_comprobacion FOR EACH STATEMENT EXECUTE FUNCTION vs010_solo_insercion()",
  "cliente | cliente_baja_borra_lectura | O | CREATE TRIGGER cliente_baja_borra_lectura AFTER UPDATE OF estado ON public.cliente FOR EACH ROW WHEN (((new.estado = 'baja'::text) AND (old.estado = 'activo'::text))) EXECUTE FUNCTION vs010_baja_borra_lectura()",
  "cliente | cliente_baja_borra_persona | O | CREATE TRIGGER cliente_baja_borra_persona AFTER UPDATE OF estado ON public.cliente FOR EACH ROW WHEN (((new.estado = 'baja'::text) AND (old.estado = 'activo'::text))) EXECUTE FUNCTION vs010_baja_borra_persona()",
  "cliente | cliente_baja_conexion_x | O | CREATE TRIGGER cliente_baja_conexion_x AFTER UPDATE OF estado ON public.cliente FOR EACH ROW WHEN (((new.estado = 'baja'::text) AND (old.estado = 'activo'::text))) EXECUTE FUNCTION vs010_x_baja()",
  "cliente | cliente_baja_numero_aviso | O | CREATE TRIGGER cliente_baja_numero_aviso AFTER UPDATE OF estado ON public.cliente FOR EACH ROW WHEN (((new.estado = 'baja'::text) AND (old.estado = 'activo'::text))) EXECUTE FUNCTION vs010_aviso_baja()",
  "cliente | cliente_baja_pico_aviso | O | CREATE TRIGGER cliente_baja_pico_aviso AFTER UPDATE OF estado ON public.cliente FOR EACH ROW WHEN (((new.estado = 'baja'::text) AND (old.estado = 'activo'::text))) EXECUTE FUNCTION vs010_aviso_cola_baja()",
  "cliente | cliente_baja_sin_vuelta | O | CREATE TRIGGER cliente_baja_sin_vuelta BEFORE UPDATE ON public.cliente FOR EACH ROW EXECUTE FUNCTION vs010_baja_sin_vuelta()",
  "enlace_acceso | enlace_acceso_no_cambia | O | CREATE TRIGGER enlace_acceso_no_cambia BEFORE UPDATE ON public.enlace_acceso FOR EACH ROW EXECUTE FUNCTION vs010_enlace_no_cambia()",
  "gasto_ciclo | gasto_ciclo_previo | O | CREATE TRIGGER gasto_ciclo_previo BEFORE INSERT OR UPDATE OF previo_micro ON public.gasto_ciclo FOR EACH ROW EXECUTE FUNCTION vs010_gasto_ciclo_previo()",
  "gasto_ciclo | gasto_ciclo_tope_fijo | O | CREATE TRIGGER gasto_ciclo_tope_fijo BEFORE UPDATE OF tope_propio_micro ON public.gasto_ciclo FOR EACH ROW EXECUTE FUNCTION vs010_gasto_ciclo_tope_fijo()",
  "gasto_reserva | gasto_reserva_sin_reabrir | O | CREATE TRIGGER gasto_reserva_sin_reabrir BEFORE UPDATE ON public.gasto_reserva FOR EACH ROW EXECUTE FUNCTION vs010_gasto_reserva_sin_reabrir()",
  "llave_acceso | llave_acceso_no_cambia | O | CREATE TRIGGER llave_acceso_no_cambia BEFORE UPDATE ON public.llave_acceso FOR EACH ROW EXECUTE FUNCTION vs010_llave_no_cambia()",
  "llave_cliente | llave_cliente_sin_revivir | O | CREATE TRIGGER llave_cliente_sin_revivir BEFORE UPDATE ON public.llave_cliente FOR EACH ROW EXECUTE FUNCTION vs010_llave_sin_revivir()",
  "parametro | parametro_sin_cambios | O | CREATE TRIGGER parametro_sin_cambios BEFORE DELETE OR UPDATE ON public.parametro FOR EACH STATEMENT EXECUTE FUNCTION vs010_solo_insercion()",
  "parametro | parametro_sin_vaciado | O | CREATE TRIGGER parametro_sin_vaciado BEFORE TRUNCATE ON public.parametro FOR EACH STATEMENT EXECUTE FUNCTION vs010_solo_insercion()",
  "parametro | parametro_valor_valido | O | CREATE TRIGGER parametro_valor_valido BEFORE INSERT ON public.parametro FOR EACH ROW EXECUTE FUNCTION vs010_parametro_valor()",
  "parametro | parametro_version_consecutiva | O | CREATE TRIGGER parametro_version_consecutiva BEFORE INSERT ON public.parametro FOR EACH ROW EXECUTE FUNCTION vs010_parametro_version()",
  "sesion | sesion_sin_alargar | O | CREATE TRIGGER sesion_sin_alargar BEFORE UPDATE ON public.sesion FOR EACH ROW EXECUTE FUNCTION vs010_sesion_sin_alargar()",
  "usuario | usuario_baja_cierra | O | CREATE TRIGGER usuario_baja_cierra AFTER UPDATE OF estado ON public.usuario FOR EACH ROW WHEN (((new.estado = 'baja'::text) AND (old.estado <> 'baja'::text))) EXECUTE FUNCTION vs010_usuario_baja_cierra()",
  "usuario | usuario_baja_numero_aviso | O | CREATE TRIGGER usuario_baja_numero_aviso AFTER UPDATE OF estado ON public.usuario FOR EACH ROW WHEN (((new.estado = 'baja'::text) AND (old.estado <> 'baja'::text))) EXECUTE FUNCTION vs010_aviso_baja()",
  "x_autorizacion | x_autorizacion_audita | O | CREATE TRIGGER x_autorizacion_audita AFTER UPDATE ON public.x_autorizacion FOR EACH ROW EXECUTE FUNCTION vs010_x_audita()",
  "x_autorizacion | x_autorizacion_corte_aviso | O | CREATE TRIGGER x_autorizacion_corte_aviso AFTER UPDATE ON public.x_autorizacion FOR EACH ROW WHEN (((old.estado = 'vigente'::text) AND (new.estado = ANY (ARRAY['por_retirar'::text, 'cerrada'::text])) AND (new.motivo IS DISTINCT FROM 'baja'::text))) EXECUTE FUNCTION vs010_aviso_corte()",
  "x_autorizacion | x_autorizacion_paso | O | CREATE TRIGGER x_autorizacion_paso BEFORE INSERT OR UPDATE ON public.x_autorizacion FOR EACH ROW EXECUTE FUNCTION vs010_x_autorizacion_paso()",
  "x_autorizacion | x_autorizacion_retiro | O | CREATE TRIGGER x_autorizacion_retiro BEFORE UPDATE ON public.x_autorizacion FOR EACH ROW EXECUTE FUNCTION vs010_x_autorizacion_retiro()",
  "x_autorizacion | x_autorizacion_sella | O | CREATE TRIGGER x_autorizacion_sella BEFORE UPDATE ON public.x_autorizacion FOR EACH ROW WHEN ((new.confirmada_en IS DISTINCT FROM old.confirmada_en)) EXECUTE FUNCTION vs010_x_confirmada_sella()",
  "x_cuenta | x_cuenta_fija | O | CREATE TRIGGER x_cuenta_fija BEFORE UPDATE ON public.x_cuenta FOR EACH ROW EXECUTE FUNCTION vs010_x_cuenta_fija()",
];

/**
 * función | md5 de su cuerpo, para las de disparador, las SECURITY DEFINER y las dos que leen quién está activo. Si un
 * cambio de cuerpo es a propósito (migración nueva), se actualiza aquí. El md5 va en grupos de tres para que no parezca
 * un número largo.
 */
const HUELLAS: string[] = [
  "vs010_admin_cierra | b7f-6d2-547-bac-1cd-16f-ecd-48a-208-03d-19",
  "vs010_analisis_borrar | 91a-c29-694-bc7-d87-2ab-366-3af-abc-fd9-a3",
  "vs010_aviso_aceptacion_fija | c8e-2d0-75a-af1-c5c-1aa-357-1a6-be1-442-ab",
  "vs010_aviso_aceptacion_texto | 491-a9a-78e-b77-315-ba4-210-a00-07a-283-26",
  "vs010_aviso_apagar | 695-a4f-8d8-bff-340-734-873-71c-ddb-47e-61",
  "vs010_aviso_baja | 18a-4e2-e78-5e8-88b-273-9e1-411-e82-9fa-5c",
  "vs010_aviso_candado | bc3-cbc-3e8-81d-423-eb1-85a-5fb-050-9e3-cf",
  "vs010_aviso_cola_baja | eae-31d-a3b-6b1-209-1ba-ecd-77d-1b1-6c6-39",
  "vs010_aviso_cola_purgar | 5f3-d3c-214-6e5-78c-09d-df0-ed0-1a1-e26-5c",
  "vs010_aviso_corte | 74a-2dd-b41-068-cc1-653-deb-81a-08f-a01-58",
  "vs010_aviso_despedida_cerrar | f93-171-b9d-c37-ac8-b5f-b81-e44-20d-930-ed",
  "vs010_aviso_despedida_no_abre | 9fe-53d-a4d-2d7-da8-5a5-1fa-f70-b42-8ae-3b",
  "vs010_aviso_despedida_resultado | e6b-1e3-95c-b78-05a-f3f-377-c04-c3b-579-4e",
  "vs010_aviso_despedida_tomar | 4f9-397-ccb-ff1-63d-740-6c6-307-d35-4a3-9d",
  "vs010_aviso_despedidas | 880-9be-9bd-048-f9c-9e1-c9b-33b-fe7-ef9-b3",
  "vs010_aviso_destino_cuida | fde-7ea-a7e-fa4-c15-11f-543-02e-722-7ee-dd",
  "vs010_aviso_destinos | 5ef-fa7-8cb-6d7-d5e-274-419-bdb-985-ccb-a5",
  "vs010_aviso_emitir | 0f4-c2d-eb0-4d6-55e-d64-a18-c78-232-9df-88",
  "vs010_aviso_encender | 82b-d88-4ab-148-000-a0d-20b-fb5-688-be8-97",
  "vs010_aviso_envio_aplicar | cc5-6de-1d9-9f2-6be-a2f-4bf-c12-d5f-b4d-c8",
  "vs010_aviso_envio_caducado | 090-916-c19-fbd-15e-80b-4a0-964-63c-56a-f1",
  "vs010_aviso_envio_cerrar | 2dd-20a-940-465-1ca-6a1-28e-57a-aab-362-70",
  "vs010_aviso_envio_cupo | 390-d15-181-e95-596-201-5bf-b70-be9-f26-63",
  "vs010_aviso_envio_frase | 85e-771-cf5-b22-7d3-275-ba6-ac5-905-c89-4b",
  "vs010_aviso_envio_no_abre | 586-ef7-1ca-caa-ee0-f71-3ab-9fc-e79-968-74",
  "vs010_aviso_envio_reinicia | 8fe-79c-8f6-2e0-530-e0a-c0b-663-89b-7db-79",
  "vs010_aviso_envio_revisar | cf0-492-a97-d49-12c-aa2-af0-1f1-19d-a90-b5",
  "vs010_aviso_envio_sin_llave | 0dc-627-8ee-e0a-af0-dae-eeb-931-744-051-23",
  "vs010_aviso_envio_sin_persona | 374-769-c41-a86-9a4-e19-c52-223-7df-e08-fd",
  "vs010_aviso_envio_tomar | 4d1-9a2-eea-95d-420-530-3ab-10c-ccc-d3c-78",
  "vs010_aviso_espera_falla | a70-44f-add-350-8e8-4d1-b65-0b4-3c1-880-a6",
  "vs010_aviso_evaluar | 4c4-084-57a-a2d-da7-e6b-62b-393-008-160-d9",
  "vs010_aviso_horario_audita | 5b2-ef9-986-9c9-658-1d0-9b6-5da-260-4e0-70",
  "vs010_aviso_intento_tope | 572-bb0-6a5-310-8b8-bdc-98b-2d6-feb-b4a-4c",
  "vs010_aviso_pico_anotar | 2b6-61c-fcd-d8e-0dc-c3f-fdb-8cc-286-ead-9d",
  "vs010_aviso_por_atender | 544-25b-28b-3b1-06f-6ec-d4e-146-830-ff1-76",
  "vs010_aviso_purgar | 13f-fc5-29a-3e1-8bf-52a-e69-26a-994-45b-17",
  "vs010_aviso_solicitud_cuida | a26-025-648-f59-4e3-247-c57-bfb-15d-41f-5a",
  "vs010_aviso_texto | 473-b04-001-e22-771-656-39e-c8a-a2b-f22-19",
  "vs010_aviso_turno | 4ac-8fb-47e-92b-f3d-44e-cea-f0b-217-3e8-08",
  "vs010_baja_borra_lectura | 1d9-c3c-ac6-8d4-558-7a5-5fe-874-ca4-70d-77",
  "vs010_baja_borra_persona | 504-521-e2f-812-fcf-7e2-cb3-7f5-907-c4e-8a",
  "vs010_baja_sin_vuelta | 33a-504-c6f-728-b67-a5d-327-a7b-45e-222-1e",
  "vs010_borrar_lo_leido | 476-5b4-c04-a10-a37-86f-62d-d51-2df-cbd-e4",
  "vs010_cliente_actual | 92e-988-afb-a9f-a24-816-8a9-d91-111-8e2-60",
  "vs010_cliente_admitido | 2ad-95f-c8b-5ae-cce-58a-134-965-696-067-3f",
  "vs010_clientes_activos | d46-569-511-d2c-a2b-023-4c9-be5-32a-9dc-5a",
  "vs010_cuenta_purgar | 5cf-f19-290-f31-be3-802-ab0-3dd-ab4-068-04",
  "vs010_enlace_crear | ba0-c44-4cf-04c-5eb-dcd-bf0-cfe-816-243-51",
  "vs010_enlace_mirar | e49-e5c-46a-717-411-5fc-fd2-eb4-8ca-395-96",
  "vs010_enlace_no_cambia | cfe-02f-8d1-5ae-395-398-9b3-8bd-ae2-7dc-02",
  "vs010_entrada_completar | 3a9-950-4ce-10f-e1f-f09-4ee-4a4-12b-df1-f9",
  "vs010_gasto_ciclo_previo | bd2-7f1-e2a-548-e7b-25d-07b-858-468-cd2-0b",
  "vs010_gasto_ciclo_tope_fijo | 7a0-ae0-b75-212-c7c-d0d-9fd-68b-841-e5e-3e",
  "vs010_gasto_reserva_sin_reabrir | a6a-2af-ffe-dc7-79c-4f3-5fd-2e2-c61-a1b-f5",
  "vs010_intento_anotar | 380-57a-41c-a40-a73-d0d-1f7-3e3-874-86a-30",
  "vs010_llave_leer | 68f-588-173-ef9-4c6-fd5-5c1-81c-48c-dc8-90",
  "vs010_llave_no_cambia | a20-f95-8ec-8e0-62f-860-85a-203-025-55b-d8",
  "vs010_llave_sin_revivir | f50-769-bb8-f72-f8d-f95-da0-d23-63b-3e7-5d",
  "vs010_llaves_revocar | 353-af8-d04-523-9f7-93d-4e3-955-308-6bc-4c",
  "vs010_olvidar_publicacion | 1a8-5c7-57b-b66-241-061-18a-995-847-cf7-6a",
  "vs010_parametro_valor | a0b-8e1-ed1-70b-e34-d5a-f54-0c6-bb9-4f0-d0",
  "vs010_parametro_version | 688-e3b-5ef-810-3d1-5bf-c12-af6-b8a-775-c7",
  "vs010_registro_completar | c91-744-11d-a71-7f4-0c5-8c0-52f-ef6-c32-fc",
  "vs010_reto_gastar | 445-ca7-073-6a8-80d-d0c-446-329-e0f-79f-7e",
  "vs010_sesion_abrir | 951-e1b-b13-9ba-ed0-f6f-5d7-b3b-955-cbb-1b",
  "vs010_sesion_cerrar | 7dc-041-adb-c5b-f50-ec1-8e9-d9b-8af-899-c8",
  "vs010_sesion_clientes | 7b2-da3-fea-d55-a69-233-bbd-d1d-ab4-bf7-fb",
  "vs010_sesion_del_pase | b0a-3a0-03d-e40-a3b-2f2-840-dd8-6fe-97a-ec",
  "vs010_sesion_fijar_cliente | 83a-41c-d0e-793-e22-ff1-dd2-6ef-918-b9a-5a",
  "vs010_sesion_mirar | a3c-70c-46c-7f7-7c6-36a-364-7b6-32f-75d-ca",
  "vs010_sesion_sin_alargar | 78b-175-ee9-124-8ea-5d5-044-8a5-64d-670-ec",
  "vs010_sesion_tomar | fe6-8d7-76e-f77-58d-94d-cfa-fd8-f2f-dd4-b1",
  "vs010_sesion_validar | 70d-0cf-9dc-a74-151-058-4df-5ed-b9b-722-9d",
  "vs010_sesion_viva | dc6-f28-f57-b6b-e36-e8b-c81-06c-bd4-09f-62",
  "vs010_solo_insercion | c5f-abf-9a1-baf-69f-53b-be6-92f-069-6ae-ab",
  "vs010_usuario_actual | 649-93f-cd5-7c6-3e1-30c-99f-916-ca4-79d-43",
  "vs010_usuario_baja_cierra | b09-9ee-a79-9ad-abf-2d5-e41-2ec-e28-b07-8a",
  "vs010_x_audita | 7cf-f90-c91-d84-cfc-934-46b-73d-9ba-473-95",
  "vs010_x_autorizacion_paso | 151-e8c-b50-212-be7-b49-71f-e11-3bb-4e3-70",
  "vs010_x_autorizacion_retiro | a1b-347-beb-48f-969-c61-a08-f63-86c-e7a-b1",
  "vs010_x_baja | 28c-913-f3f-133-cde-b19-627-ba0-1c8-6a5-48",
  "vs010_x_candado | ddb-162-a8d-6f9-e16-6e5-6bf-1ae-8ab-15d-bc",
  "vs010_x_confirmada_sella | c3f-712-c97-aaa-3be-474-a27-37c-ce9-7fc-3c",
  "vs010_x_cuenta_fija | ac9-2b3-1ad-4de-672-972-998-f2c-de9-f85-9a",
  "vs010_x_olvidar_intento | 65b-a99-384-1f0-d99-815-f2f-628-0b4-c97-f6",
  "vs010_x_tomar_intento | 6f6-9b1-07a-e56-51c-e9c-6d1-b2a-31a-343-88",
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

  test("los candados por nombre los toman exactamente estos roles, con estas firmas", async () => {
    expect(await candadosPorNombre(arranque)).toEqual([
      "vs010_agente pg_advisory_xact_lock(bigint)",
      "vs010_migrador pg_advisory_lock(bigint)",
      "vs010_migrador pg_advisory_xact_lock(bigint)",
    ]);
  });

  test("la app, el agente y el ingreso tienen exactamente estos permisos (el ingreso, solo las del acceso)", async () => {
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
