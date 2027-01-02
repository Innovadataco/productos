-- 010 · privilegios de vs010_app, vs010_agente y vs010_ingreso. Lo corre vs010_migrador después de cada `migrate deploy`.
-- Idempotente y en una sola transacción: quita todo y concede solo lo que hoy se usa.
BEGIN;

-- Funciones: nadie las ejecuta por omisión, ni las de ahora ni las que cree el migrador después.
-- (Sin `IN SCHEMA`: el permiso de PUBLIC por omisión es global y por esquema no se puede quitar.)
ALTER DEFAULT PRIVILEGES FOR ROLE vs010_migrador REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA public FROM PUBLIC;

-- Sin tablas temporales ni objetos propios.
DO $$ BEGIN EXECUTE pg_catalog.format('REVOKE TEMPORARY ON DATABASE %I FROM PUBLIC', current_database()); END $$;
REVOKE CREATE ON SCHEMA public FROM PUBLIC;

REVOKE ALL ON ALL TABLES IN SCHEMA public FROM PUBLIC, vs010_app, vs010_agente, vs010_ingreso;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM PUBLIC, vs010_app, vs010_agente, vs010_ingreso;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM vs010_app, vs010_agente, vs010_ingreso;
REVOKE ALL ON SCHEMA public FROM vs010_app, vs010_agente, vs010_ingreso;

-- El ingreso: USAGE, ninguna tabla y las seis funciones del acceso con llave.
GRANT USAGE ON SCHEMA public TO vs010_app, vs010_agente, vs010_ingreso;
-- Las evalúan las políticas de fila con los permisos de quien consulta.
GRANT EXECUTE ON FUNCTION vs010_cliente_actual() TO vs010_app, vs010_agente;
GRANT EXECUTE ON FUNCTION vs010_usuario_actual() TO vs010_app;

-- La app lee solo las columnas que usa y algunas de lo propio (la lista, en `web-lee-lo-justo.test.ts`): una de más la
-- vería un SQL metido. De `usuario` y `usuario_cliente`, las que miran las políticas (sin el correo ni el rol); de
-- `cliente`, nada: la lista para elegir sale de una función. Altas y bajas van por comando, con el migrador. Nada en
-- administrador_idc.
GRANT SELECT (id, estado) ON TABLE usuario TO vs010_app;
GRANT SELECT (cliente_id, usuario_id) ON TABLE usuario_cliente TO vs010_app;

-- El agente, menos que la app: ninguna tabla. Solo los ids de los clientes activos.
GRANT EXECUTE ON FUNCTION vs010_clientes_activos() TO vs010_agente;

-- Auditoría: ningún rol de servicio la lee ni la escribe. La escriben los comandos, con el migrador, y las funciones y
-- los disparadores de la base: así una web comprometida no inventa registros.

-- Sesiones: nadie toca `sesion` ni `auditoria_cuenta`; todo pasa por funciones. Ningún rol de servicio abre una
-- sesión con solo decir quién es: el ingreso presenta un enlace vivo o una llave viva. La app, con la huella que le
-- presentan, valida (o mira, sin renovar), lista los clientes, elige y cierra. `vs010_sesion_abrir`, `vs010_sesion_viva`,
-- `vs010_sesion_tomar`, `vs010_sesion_del_pase`, `vs010_reto_gastar` y `vs010_cliente_admitido` son internas. `vs010_enlace_crear` y
-- `vs010_llaves_revocar` son del migrador (los comandos).
GRANT EXECUTE ON FUNCTION vs010_sesion_validar(bytea) TO vs010_app;
GRANT EXECUTE ON FUNCTION vs010_sesion_mirar(bytea) TO vs010_app;
GRANT EXECUTE ON FUNCTION vs010_sesion_cerrar(bytea) TO vs010_app;
GRANT EXECUTE ON FUNCTION vs010_sesion_fijar_cliente(bytea, bytea, uuid) TO vs010_app;
GRANT EXECUTE ON FUNCTION vs010_sesion_clientes(bytea) TO vs010_app;

-- Acceso con llave: ninguna tabla. Las llaves, los enlaces, los retos y los intentos solo se alcanzan por aquí.
GRANT EXECUTE ON FUNCTION vs010_enlace_mirar(bytea, text) TO vs010_ingreso;
GRANT EXECUTE ON FUNCTION vs010_registro_completar(bytea, bytea, timestamptz, bytea, bytea, integer, bigint, bytea, text,
  text, boolean, bytea, integer, integer) TO vs010_ingreso;
GRANT EXECUTE ON FUNCTION vs010_llave_leer(bytea, text) TO vs010_ingreso;
GRANT EXECUTE ON FUNCTION vs010_entrada_completar(bytea, text, bytea, timestamptz, bigint, bytea, integer, integer)
  TO vs010_ingreso;
GRANT EXECUTE ON FUNCTION vs010_intento_anotar(text, text, bytea, bytea) TO vs010_ingreso;
GRANT EXECUTE ON FUNCTION vs010_cuenta_purgar() TO vs010_ingreso;

-- Parámetros: la web y el agente solo los leen. Ningún rol de servicio los escribe.
-- El `id` lo pide Prisma por su cuenta al leer la última versión.
GRANT SELECT (id, cliente_id, clave, valor, version) ON TABLE parametro TO vs010_app;
GRANT SELECT ON TABLE parametro TO vs010_agente;

-- Llaves: la app y el agente solo leen la de su cliente.
GRANT SELECT (cliente_id, version, sobre, kid_maestra, destruida_en) ON TABLE llave_cliente TO vs010_app;
GRANT SELECT ON TABLE llave_cliente TO vs010_agente;
-- La baja: el dueño se limita a las columnas que cambia. Puede volver a concedérselo, así que frena un error, no a
-- quien tenga su clave. Una migración que rellene otras columnas de estas tablas tendrá que concederlo y quitarlo.
REVOKE UPDATE ON TABLE cliente, llave_cliente, usuario FROM vs010_migrador;
GRANT UPDATE (estado, baja_en) ON TABLE cliente TO vs010_migrador;
GRANT UPDATE (sobre, destruida_en) ON TABLE llave_cliente TO vs010_migrador;
-- De un usuario, solo su estado. Las llaves foráneas que apuntan a usuario se comprueban como su dueño y necesitan
-- UPDATE en alguna columna: esta basta.
GRANT UPDATE (estado) ON TABLE usuario TO vs010_migrador;

-- Comprobación de la clave maestra: el agente solo la lee; la web y el ingreso, nada. Al migrador, que la crea, se le
-- quita además cambiarla o borrarla (y los disparadores lo frenan aunque se lo vuelva a conceder).
GRANT SELECT ON TABLE clave_maestra_comprobacion TO vs010_agente;
REVOKE UPDATE, DELETE, TRUNCATE ON TABLE clave_maestra_comprobacion FROM vs010_migrador;

-- Gasto de X: nadie borra. El agente no escribe `previo_micro` (lo pone la base) ni cambia lo inmutable; la web solo
-- lee, y de las reservas solo lo que dice si el freno está puesto y cuánto lleva lo propio.
GRANT SELECT ON TABLE x_estado TO vs010_app, vs010_agente;
GRANT SELECT (cliente_id, servicio, inicio, fin, total_micro, previo_micro, tope_propio_micro)
  ON TABLE gasto_ciclo TO vs010_app;
GRANT SELECT ON TABLE gasto_ciclo TO vs010_agente;
GRANT INSERT (cliente_id, servicio, inicio, fin, tope_propio_micro) ON TABLE gasto_ciclo TO vs010_agente;
GRANT UPDATE (total_micro, tope_propio_micro, actualizado_en) ON TABLE gasto_ciclo TO vs010_agente;
GRANT SELECT ON TABLE gasto_reserva TO vs010_agente;
GRANT SELECT (cliente_id, servicio, ciclo_inicio, dia, estado, peor_micro, costo_micro, propio)
  ON TABLE gasto_reserva TO vs010_app;
GRANT INSERT (cliente_id, servicio, ciclo_inicio, dia, abierta_en, peor_micro, propio)
  ON TABLE gasto_reserva TO vs010_agente;
GRANT UPDATE (estado, costo_micro, cerrada_en) ON TABLE gasto_reserva TO vs010_agente;
GRANT INSERT ON TABLE x_estado TO vs010_agente;
GRANT UPDATE (fallas, hasta, motivo, freno_dia, freno_sondeos, freno_proximo) ON TABLE x_estado TO vs010_agente;

-- Lectura de X. De `publicacion` la web solo lee estas columnas: ni el texto cifrado, ni el id de X, ni el hilo; de las
-- fuentes, la marca de tiempo y los huecos, sin cursor ni ids. Las cifras, los seguidores, el ritmo de lectura, los ids
-- de terceros y las huellas, nada. El agente no cambia publicaciones ni huellas: UPDATE (cliente_id) solo permite el FOR
-- UPDATE SKIP LOCKED del borrado por lotes (la política lleva CHECK false).
GRANT SELECT (id, cliente_id, origen, autor_x_id, creada_en, leida_en, vence_en) ON TABLE publicacion TO vs010_app;
GRANT SELECT ON TABLE publicacion TO vs010_agente;
GRANT SELECT ON TABLE publicacion_cifras, cuenta_seguidores, publicacion_tercero, publicacion_huella,
  lectura_cliente, lectura_fuente TO vs010_agente;
GRANT SELECT (cliente_id, fuente, marca_en, por_pagina, posible_hueco, dudoso_hasta) ON TABLE lectura_fuente TO vs010_app;
GRANT INSERT (id, cliente_id, x_id, origen, autor_x_id, tipo, conversacion_x_id, responde_a_x_id, creada_en, vence_en,
  texto_sobre, llave_version) ON TABLE publicacion TO vs010_agente;
GRANT INSERT ON TABLE publicacion_tercero, publicacion_huella, cuenta_seguidores TO vs010_agente;
GRANT INSERT (cliente_id, publicacion_id, leida_en, vistas, me_gusta, reposts, citas, respuestas)
  ON TABLE publicacion_cifras TO vs010_agente;
GRANT DELETE ON TABLE publicacion, publicacion_tercero, publicacion_huella TO vs010_agente;
GRANT UPDATE (cliente_id) ON TABLE publicacion, publicacion_tercero, publicacion_huella TO vs010_agente;
GRANT INSERT (cliente_id) ON TABLE lectura_cliente TO vs010_agente;
GRANT UPDATE (turno_id, turno_vence_en, relectura_hora_hasta, relectura_hora_no_antes_de, hora_dia, hora_acierto_en,
  hora_sin_acierto_desde, relectura_dia, dia_acierto_en, dia_sin_acierto_desde, seguidores_dia, seguidores_acierto_en,
  seguidores_sin_acierto_desde, propio_fallas, propio_hasta, propio_motivo, propio_sin_leer_desde,
  extras_no_antes_de) ON TABLE lectura_cliente TO vs010_agente;
GRANT INSERT ON TABLE lectura_fuente TO vs010_agente;
GRANT UPDATE (marca, marca_en, desde_id, desde_fecha, por_pagina, cursor, candidata, recibidas, iniciado_en, vueltas,
  descartadas, apartadas, posible_hueco, posible_hueco_en, dudoso_hasta, historia_parcial, historia_parcial_en)
  ON TABLE lectura_fuente TO vs010_agente;
-- `vs010_olvidar_publicacion` no la ejecuta nadie: ningún código la llama. El permiso llega con el PR que la use.

-- Conexión con X. La web escribe el canje, confirma y pide retirar; NUNCA lee `permiso_sobre` ni el turno, y no marca
-- dueña. El agente no crea ni borra autorizaciones.
GRANT SELECT (cliente_id, cuenta_x_id, es_duena) ON TABLE x_cuenta TO vs010_app;
GRANT SELECT ON TABLE x_cuenta TO vs010_agente;
GRANT INSERT (cliente_id, cuenta_x_id) ON TABLE x_cuenta TO vs010_app;
-- El candado de la conexión. Los demás, por nombre, los quita scripts/preparar-base.mjs: son funciones de PostgreSQL.
GRANT EXECUTE ON FUNCTION vs010_x_candado() TO vs010_app, vs010_agente;
-- Sin `DELETE`: con él podría bloquear la tabla entera y frenar la baja de cualquier cliente. Gasta los suyos con las dos
-- funciones; solo lee cuándo vencen, para el tope.
GRANT SELECT (vence_en), INSERT ON TABLE x_intento TO vs010_app;
GRANT EXECUTE ON FUNCTION vs010_x_olvidar_intento(), vs010_x_tomar_intento(bytea, bytea, timestamptz) TO vs010_app;
GRANT SELECT (cliente_id, vence_en) ON TABLE x_intento TO vs010_agente;
GRANT DELETE ON TABLE x_intento TO vs010_agente;
GRANT SELECT (id, cliente_id, iniciada_por, creada_en, orden, estado, motivo, vence_en, confirmada_en, cuenta_x_id,
  cuenta_usuario, cuenta_nombre, revisar_en_x) ON TABLE x_autorizacion TO vs010_app;
GRANT INSERT (id, cliente_id, iniciada_por, creada_en, estado, vence_en) ON TABLE x_autorizacion TO vs010_app;
GRANT UPDATE (estado, motivo, permiso_sobre, llave_version, permisos, acceso_vence_en, acceso_emitido_en, vence_en,
  confirmada_en, revisar_en_x) ON TABLE x_autorizacion TO vs010_app;
GRANT SELECT ON TABLE x_autorizacion TO vs010_agente;
GRANT UPDATE (estado, motivo, permiso_sobre, llave_version, permisos, acceso_vence_en, acceso_emitido_en,
  token_version, cuenta_x_id, cuenta_usuario, cuenta_nombre, vence_en, turno_id, turno_vence_en, turno_aplicado,
  renovacion_envios, renovacion_rechazos, intentos, proximo_en, retiros_enviados, permiso_sobrante,
  revisar_en_x, retiro_renovacion_en, retiro_renovacion_estado, retiro_renovacion_error, retiro_acceso_en,
  retiro_acceso_estado, retiro_acceso_error, retiro_comprobacion_en, retiro_comprobacion_estado)
  ON TABLE x_autorizacion TO vs010_agente;
-- Análisis: la web lee el resultado, sin turnos ni conteo de fallos, y de la persona solo si está cargada y para qué
-- cuenta. El agente no toca la persona ni borra totales.
GRANT SELECT, DELETE ON TABLE analisis_mencion TO vs010_agente;
GRANT INSERT (cliente_id, publicacion_id, creada_en, leida_en, vence_en) ON TABLE analisis_mencion TO vs010_agente;
GRANT UPDATE (publicacion_id, creada_en, leida_en, vence_en, estado, fallos_propios, ultimo_intento_en, proximo_en,
  turno_id, turno_vence_en, motivo, postura, tema, gravedad, contexto, modelo, version_instrucciones, duracion_ms,
  cerrada_en) ON TABLE analisis_mencion TO vs010_agente;
GRANT SELECT (cliente_id, publicacion_id, creada_en, estado, motivo, ultimo_intento_en, postura, tema, gravedad,
  cerrada_en, vence_en) ON TABLE analisis_mencion TO vs010_app;
GRANT SELECT ON TABLE analisis_total_dia TO vs010_agente;
GRANT INSERT (cliente_id, dia, estado, postura, tema, gravedad, cantidad) ON TABLE analisis_total_dia TO vs010_agente;
GRANT UPDATE (cantidad) ON TABLE analisis_total_dia TO vs010_agente;
GRANT SELECT ON TABLE persona_vigilada TO vs010_agente;
GRANT SELECT (cliente_id, cuenta_x_id) ON TABLE persona_vigilada TO vs010_app;

-- Avisos. La web escribe lo suyo y NUNCA lee de vuelta el número ni las huellas; de los códigos
-- escritos, de la despedida y de los topes, nada. El texto que se acepta lo pone un disparador.
GRANT INSERT (id, cliente_id, usuario_id, texto_version) ON TABLE aviso_aceptacion TO vs010_app;
GRANT INSERT (id, cliente_id, usuario_id, aceptacion_id, numero_sobre, llave_version) ON TABLE aviso_solicitud TO vs010_app;
GRANT SELECT (id, cliente_id, usuario_id, aceptacion_id, estado, ultimos, restantes, pedida_en, vence_en)
  ON TABLE aviso_solicitud TO vs010_app;
GRANT INSERT (id, cliente_id, usuario_id, solicitud_id, codigo_huella) ON TABLE aviso_intento TO vs010_app;
GRANT SELECT (cliente_id, usuario_id, ultimos, confirmado_en, horario_desde, horario_hasta)
  ON TABLE aviso_destino TO vs010_app;
GRANT UPDATE (horario_desde, horario_hasta) ON TABLE aviso_destino TO vs010_app;
GRANT EXECUTE ON FUNCTION vs010_aviso_apagar() TO vs010_app;
-- El agente, ninguna tabla de avisos: solo estas funciones, y cada una sobre el cliente que tiene activo.
-- La cola y los picos: la web no los lee ni los escribe.
GRANT EXECUTE ON FUNCTION vs010_aviso_pico_anotar(text, integer, integer), vs010_aviso_cola_purgar(),
  vs010_aviso_turno() TO vs010_agente;
GRANT EXECUTE ON FUNCTION vs010_aviso_por_atender(), vs010_aviso_emitir(uuid, bytea, text, bytea),
  vs010_aviso_evaluar(), vs010_aviso_destinos(), vs010_aviso_despedidas(), vs010_aviso_despedida_no_abre(uuid)
  TO vs010_agente;
-- La purga es la única sin cliente activo. El candado de los topes no lo ejecuta ni lo lee ningún rol de servicio.
GRANT EXECUTE ON FUNCTION vs010_aviso_purgar() TO vs010_agente;
-- Enviar (0060). Las internas (topes, caducidad, resultado) no las ejecuta ningún rol de servicio.
GRANT EXECUTE ON FUNCTION vs010_aviso_encender(text), vs010_aviso_envio_revisar(text, text),
  vs010_aviso_envio_tomar(uuid, uuid, text, text, integer, integer, integer, integer, integer),
  vs010_aviso_envio_cerrar(uuid, integer, text, boolean), vs010_aviso_envio_no_abre(uuid, integer),
  vs010_aviso_envio_sin_llave(text), vs010_aviso_despedida_tomar(uuid),
  vs010_aviso_despedida_resultado(uuid, integer, text, boolean)
  TO vs010_agente;

COMMIT;
