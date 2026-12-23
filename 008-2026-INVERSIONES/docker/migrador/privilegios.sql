-- Inversiones · privilegios de inv_app, de inv_precios, de inv_ia, de inv_alertas y de inv_lectura. Lo corre el migrador como inv_dueno (dueño de las tablas)
-- después de cada `migrate deploy`. Idempotente y en una sola transacción.
--
-- Mínimo privilegio: la app LEE, salvo lo que escriben el login (contrato del frente login, migración
-- 20261121050319_login) y el TOTP (migración 20261121060000_totp), por COLUMNA, y el área de edición del plan:
--   usuario             UPDATE ("claveHash", "sesionVersion", "bloqueadoHasta") y, del TOTP, ("totpSecreto",
--                       "totpActivadoEn", "totpUltimoPaso", "presesionHash"); también SELECT … FOR UPDATE
--   token_acceso        UPDATE ("usadoEn"); también SELECT … FOR UPDATE OF t
--   intento_ingreso     INSERT
--   codigo_recuperacion INSERT y UPDATE ("usadoEn", "anuladoEn") (un disparador admite una sola marca)
--   plan_version, regla_plan, decision y enlace_decision_orden: solo INSERT, por COLUMNA y con todas las columnas de
--                       cada tabla MENOS sus instantes (fase B, el dueño edita el plan y el diario desde la web; migración
--                       20261121024044_plan_decisiones). Por columna, así una columna nueva no le llega hasta que se
--                       agregue aquí (falla cerrada). Son de solo inserción por sus disparadores: una versión nueva
--                       reemplaza entera a la anterior y una decisión se corrige con otra que la reemplaza. El candado
--                       de una decisión es consultivo (src/plan/bloqueos.ts): sin UPDATE, `SELECT … FOR UPDATE` no le
--                       está permitido. Quién escribe lo decide el guardián del dueño en cada ruta (exigirDuenoApi); la
--                       familia no. Los instantes ("creadaEn", "registradaEn", "creadoEn") los pone la base (migración
--                       20261122152704_instantes_base: DEFAULT clock_timestamp(), que Prisma ya no pisa porque el esquema
--                       los declara `dbgenerated`, y un disparador que los fija para todo rol que no sea el dueño): inv_app
--                       no los puede nombrar (42501), así que no puede antedatar nada. Riesgo residual: con la clave de
--                       inv_app se pueden insertar versiones, reglas, decisiones y enlaces falsos (con un autor que
--                       exista), con el id, el número de versión, la fecha de la decisión y la vigencia que quiera (una
--                       versión con un número mayor y una vigencia pasada pasa a ser la vigente de esos días: la app lo
--                       impide, VIGENCIA_RETROCEDE, la base no); lo que no puede es mentir sobre cuándo se registraron, y
--                       ese instante lo delata. Nada de lo que ya está se edita ni se borra.
--   config_ia           solo INSERT, por COLUMNA, con todas sus columnas MENOS "creadaEn" (fase E, E8: el dueño configura la
--                       IA desde /edicion/ia; migración 20261122210000_config_ia). Es de solo inserción por su disparador: un
--                       cambio es una versión nueva; la hora la pone la base (como en el plan). Riesgo residual: con la clave
--                       de inv_app se pueden insertar versiones falsas (con un autor que exista y el número que quiera): la
--                       de mayor número manda, y podría encender la nube con un tope de hasta USD 50 si además existen la
--                       llave y el servicio; lo que no puede es fecharla, editarla ni borrarla, y la historia la delata.
--   tarifa_comision     solo INSERT, por COLUMNA, con todas sus columnas MENOS "creadaEn" (fase E, O5: el dueño carga la
--                       tarifa real de cada casa de bolsa desde /edicion/tarifas; migración 20261122230000_tarifa_comision).
--                       Es de solo inserción por su disparador; la hora la pone la base. Riesgo residual: con la clave de
--                       inv_app se pueden insertar tarifas falsas (con un autor que exista): solo cambian la comisión que
--                       muestra el simulador, que no escribe nada; no se pueden fechar, editar ni borrar. Ni inv_ia ni
--                       inv_precios la leen.
--   carga_archivo, fila_fuente, fila_de_carga y dividendo_decretado: INSERT por COLUMNA en las cuatro y UPDATE solo de
--                       "reemplazadoEn" en dividendo_decretado (D1: el dueño registra decretos de dividendo desde
--                       /edicion/decretos; migración 20261127210000_decreto_registrado_por). Es el mismo patrón que plan_version:
--                       la web entra por el camino único (src/datos-oficiales/decretos/guardar.ts), que en una transacción
--                       toma el candado consultivo, retira la versión vigente (UPDATE de "reemplazadoEn"), guarda la fila
--                       cruda CIFRADA con la clave de la app y inserta la versión siguiente con su autor ("registradoPorId",
--                       que sale de la sesión del dueño). Sin los instantes: "cargadoEn" (DEFAULT clock_timestamp()) y
--                       "registradoEn" (lo fija inv_solo_retiro en cada INSERT, para todo rol) los pone la base; sin lo
--                       de la reversión de una carga ni sus errores; "reemplazadoEn" nace nulo (lo que se inserta nace vigente)
--                       y al retirar el disparador lo fecha y exige que nada más cambie. fila_fuente y fila_de_carga son de
--                       solo inserción por sus disparadores; carga_archivo solo admite el UPDATE de la reversión, que inv_app
--                       no tiene. Riesgo residual: con la clave de inv_app se pueden insertar decretos falsos (con un autor
--                       que exista, el autor NO delata: puede ser cualquiera; la referencia oficial con la forma que exige
--                       la base, el número de versión y la vigencia que quiera, y una carga y una fila cruda de
--                       REGISTRO_DECRETOS que los respalden). La migración 20261127220000_decretos_integridad le cierra
--                       cualquier otra fuente y estado en esas tres tablas y el retiro de una versión sin crear su sucesora.
--                       También puede «anular» una cuota ajena con una versión siguiente anulada=true y una nota cualquiera (el retiro y
--                       la anulación son una escritura legítima del camino único). Cierre de M-1: una fila cruda solo entra de una carga de
--                       esta misma transacción y con un decreto que la use con su llave natural, así que no puede sembrar por adelantado la
--                       llave de una versión futura.
--                       Lo que no puede es fecharlos, editarlos ni borrarlos: lo único que lo delata es la hora que pone la
--                       base. inv_ia e inv_alertas no cambian: su SELECT es por columna y "registradoPorId" no les llega
--                       (falla cerrada).
--                       D-042 (migración 20261221150000_decretos_referencia_emisor; la referencia oficial puede ser la página del emisor de la
--                       especie): la columna instrumento."dominioEmisor" la escribe SOLO inv_dueno (un UPDATE puntual del Líder de Fábrica, con
--                       autorización de Jelk); inv_app la LEE (el SELECT general de arriba) y no tiene UPDATE ni INSERT sobre instrumento; inv_ia,
--                       inv_alertas e inv_precios leen instrumento por columna y ninguna es esta (falla cerrada). SIN GRANT nuevos. Riesgo residual:
--                       no hay historial del dominio ni disparador que compare la referencia con él: la base acepta un decreto con un https de
--                       formato válido de OTRO dominio (p. ej. otro-emisor-ficticio.test); lo rechaza la app al escribir (guardar.ts) y, si se
--                       insertara con la clave de inv_app, sale como texto, sin enlace, al pintar.
-- Nunca TRUNCATE, REFERENCES, TRIGGER ni DDL. Sin UPDATE ni DELETE en las tablas de solo inserción,
-- `SET LOCAL inv.reversion = 'on'` no le sirve a inv_app para saltarse sus disparadores.
-- El UPDATE por columna de usuario lo acota el disparador usuario_transiciones (migración
-- 20261121100100_usuario_transiciones_checks): sesionVersion nunca baja, cambiar o quitar la clave y apagar
-- el TOTP exigen subirla, y el último paso del TOTP nunca baja.
-- inv_dueno, el dueño, crea usuarios y tokens (crear-acceso-inicial.ts) y corre las cargas (Trii, precios,
-- fondo, plan), todo en el migrador.
-- Sin condiciones: si faltan las tablas o las columnas del login o del TOTP, el GRANT falla y el despliegue
-- se detiene.
--
-- inv_precios (el servicio de precios): solo si el rol existe. Existe desde que Jelk corre crear-roles-prod.sh una vez
-- (lo crea siempre, NOLOGIN y sin clave mientras el archivo de producción no traiga INV_PRECIOS_DATABASE_URL); antes,
-- se omite en silencio (sin aviso) y el despliegue sigue igual (decisión del CEO: el migrador no depende de ese script). Parte
-- de cero en cada corrida y vuelve a dar solo esto, todo POR COLUMNA (lista única: tests/unit/produccion/permisos-precios.ts):
--   SELECT de las columnas que leen precios:actualizar (src/precios/actualizar.ts y guardar.ts) y actualizar-fondo
--          (src/fondo/actualizar.ts y clase.ts), medidas con el SQL que genera Prisma: de lote, solo "instrumentoId"
--          (el filtro de especies con lote); de la certificación, solo la fecha de corte, si está retirada (la referencia
--          es solo la vigente) y el precio de valoración (las lee también el disparador precio_cierre_insercion, que es
--          SECURITY INVOKER: sin ellas, falla cerrado);
--          de precio_cierre, todas (create() hace RETURNING de todas);
--   INSERT en precio_cierre y valor_unidad_fondo, sin "reemplazadoEn" (lo que inserta nace vigente);
--   UPDATE solo de "reemplazadoEn" en esas dos tablas (versionado y retiro);
--   SELECT de plan_version (id, version, "vigenteDesde") y de regla_plan (id, "planVersionId", "instrumentoId"; Prisma
--          siempre lee la llave): solo para saber qué especies tienen regla en el plan vigente (precios cada minuto), medidas con
--          el SQL que genera Prisma: ni la acción, ni la cantidad, ni el nivel, ni el detalle;
--   precio_intradia (precios cada minuto, src/precios/intradia/): SELECT de todas las columnas (el INSERT … ON CONFLICT DO
--          NOTHING de createMany con skipDuplicates las lee), INSERT de todas menos "traidoEn" (la pone la base) y DELETE de
--          tabla para la retención, que no existe por columna: el disparador precio_intradia_retiro (migración
--          20261126120000_precio_intradia) solo deja borrar filas de más de 60 días y nunca editar. Es una de las TRES tablas donde
--          inv_precios tiene un privilegio de tabla completa. inv_app solo la lee (el SELECT general de arriba) e inv_ia, por
--          columna, también.
--   precio_negocio (el último negocio de la meta de Yahoo, migración 20261127170000_precio_negocio): igual que precio_intradia sin
--          "conRetraso": SELECT de todas las columnas, INSERT de todas menos "traidoEn" y DELETE de tabla para la retención (su
--          disparador precio_negocio_retiro solo deja borrar filas de más de 60 días y nunca editar). Es la segunda y última tabla
--          donde inv_precios tiene un privilegio de tabla completa (junto con la tercera, abajo). inv_app solo la lee; inv_ia no la lee.
--   correccion_precio_intradia (las correcciones registradas del pedido final de las 17:10 COT, migración 20261127190000_correccion_precio_intradia):
--          SELECT de todas las columnas (el INSERT lee la cadena), INSERT de todas menos "observadaEn" (la pone la base) y DELETE de tabla
--          para la retención (su disparador correccion_precio_intradia_retiro solo deja borrar filas de más de 60 días y nunca editar). Es
--          la tercera y última tabla donde inv_precios tiene un privilegio de tabla completa. inv_app solo la lee; inv_ia no la lee;
--          inv_alertas lee tres columnas (la barra, la secuencia y el precio) para el precio vigente.
--   dividendo_yahoo (el historial de dividendos de Yahoo, migración 20261128120000_dividendo_yahoo): SELECT de todas las columnas (el INSERT … ON
--          CONFLICT DO NOTHING de createMany con skipDuplicates las lee) e INSERT de todas menos "traidoEn" (la pone la base). Sin DELETE ni UPDATE:
--          el historial es permanente (su disparador dividendo_yahoo_retiro rechaza todo UPDATE y todo DELETE salvo la corrección del dueño). No
--          suma ninguna excepción de tabla completa. inv_app solo la lee; inv_ia e inv_alertas no la nombran. Riesgo residual: con la clave de
--          inv_precios se pueden insertar dividendos falsos de cualquier especie, dentro de los topes del valor y de la antigüedad, y no se
--          corrigen sin el dueño (no caducan); la base no puede comparar contra Yahoo y el guardián no lo detecta.
--   valor_serie_oficial (la TRM de la SFC, tarea `trm` del servicio por el camino único src/datos-oficiales/series/guardar.ts; migración
--          20261221030000_series_trm_precios): SELECT de todas las columnas (el filtro de los vigentes, el último "hasta" y la huella de frescura
--          que lee estadoSerie), INSERT de todas menos "reemplazadoEn" (lo que inserta nace vigente; "traidoEn" sí: createMany de Prisma 5.22 la
--          manda, medido con su registro de consultas, y la base la reemplaza por su hora) y UPDATE solo de "reemplazadoEn" (el retiro). Sin
--          DELETE ni TRUNCATE (la historia no se borra) y sin ninguna excepción de tabla completa. Lo acota el disparador
--          valor_serie_oficial_rol (para todo rol que no sea dueño): solo la serie TRM, de la fuente sfc:32sa-8pi3, con valor entre 100 y
--          50000, vigencia de a lo sumo 7 días y que empiece a lo sumo un día después de hoy, y nada con hasta anterior a hoy − 40 días (la
--          tarea `trm` solo vuelve a pedir los últimos 35); el retiro, solo de filas de la TRM con hasta de los últimos 40 días (inv_solo_retiro
--          ya limita todo UPDATE a marcar el retiro, una vez). El retiro NO mira la fuente a propósito: el planificador retira los vigentes
--          solapados de cualquier fuente (p. ej. una TRM de BanRep cargada por la vía B) y sin eso la exclusión impediría reemplazarla.
--          El disparador valor_serie_oficial_retiro corre antes que valor_serie_oficial_rol (PostgreSQL los ordena por nombre). La reversa
--          por código (quitar el disparador y su función) está en el encabezado de la migración 20261221030000_series_trm_precios.
--          La leen inv_app (el SELECT general de arriba) e inv_ia (por columna); inv_alertas e inv_lectura no la tocan.
--          Riesgo residual: con la clave de inv_precios se puede insertar una TRM falsa dentro de la banda, o retirar TRM vigentes y dejar días
--          sin vigencia (la historia queda, y la lectura los marca como atrasados o sin cubrir); la base no puede cotejar con la SFC. Alcance
--          real: se puede retirar y reemplazar por valores falsos dentro de la banda 100–50000 cualquier TRM de los últimos 40 días (la tarea
--          corrige lo de los últimos 35 en su corrida siguiente, no lo más antiguo); la banda es un filtro de cordura, no una prueba de
--          verdad; y una `hasta` falsa de hasta hoy + 7 puede esconder la TRM atrasada hasta unos 10 días.
-- Nada de usuario, órdenes, filas crudas, cantidades ni costos; sin TRUNCATE, REFERENCES, TRIGGER ni DDL, y
-- sin privilegios por defecto: una tabla o columna nueva no le llega hasta que se agregue aquí.
-- Lo acotan los disparadores de la migración 20261121231049_precios_integridad (para todo rol que no sea dueño): un
-- VERIFICADO solo si cuadra con la certificación de A&V de ese día (y referencias y desviación exactas), solo la fuente
-- del servicio, sin precios sobre el tope ni días futuros; traidoEn y reemplazadoEn los pone la base; solo se retira un
-- vigente, nunca se reabre, se vuelve a fechar ni se borra, y al retirar no cambia otra columna.
-- Riesgo residual: con su clave, un precio falso dentro del ±1 % de la valoración de A&V entra como VERIFICADO (la base
-- lo recalcula con el precio que recibe); se pueden insertar precios falsos NO_VERIFICADO, también en días con
-- certificación, de cualquier instrumento; retirar vigentes de cualquier fuente, también en masa y sin sucesor (la
-- historia queda, pero la valoración se queda sin cierre), e insertar valores de unidad falsos dentro del rango de la
-- SFC: la base no puede comparar contra Yahoo ni contra la SFC.
--
-- inv_ia (el servicio de los resúmenes con IA, fase E): solo si el rol existe, como inv_precios (existe desde que Jelk
-- corre crear-roles-prod.sh, NOLOGIN y sin clave mientras el archivo de producción no traiga INV_IA_DATABASE_URL; antes,
-- se omite en silencio, sin aviso). Parte de cero en cada corrida y vuelve a dar solo esto, todo POR COLUMNA (lista única:
-- tests/unit/ia/registro/permisos-ia.ts):
--   SELECT de las columnas que leen los lectores de las entradas de los armadores de hechos (el tablero y su evolución,
--          la última conciliación, las series oficiales, los cierres, el calendario, los decretos, las proyecciones y la
--          historia del fondo), medidas con el SQL que genera Prisma, y de la versión vigente del plan y sus reglas SIN la
--          acción, la cantidad, el detalle ni el motivo (los lectores de la página del plan sí los leen: con inv_ia dan
--          42501; el export de hechos lee con los suyos, src/ia/evaluacion/exportar/plan.ts, y lo prueba
--          tests/integracion/ia/evaluacion/exportar-permisos-ia.test.ts); de resumen_ia, solo lo de yaPublicado (la clave),
--          gastoDelMes (la puerta, la hora y los tokens) y el RETURNING (id y hora): ni el texto, ni la salida, ni los
--          hechos guardados (los lee la pantalla, inv_app, con ultimoPublicado);
--   INSERT en resumen_ia de todas sus columnas menos "generadoEn" (la pone la base: migración 20261122175656_resumen_ia).
--   SELECT de config_ia (E8, migración 20261122210000_config_ia) de lo que usa leerConfigIa (src/ia/config/leer.ts): la
--          versión, el modo, el destino, la temperatura, las tareas, el modelo de la nube, el tope, la hora, el límite, el
--          interruptor del análisis a demanda (analisisDemanda, migración 20261126100000) y el esfuerzo; ni el motivo
--          (texto libre) ni el autor.
--   SELECT de precio_intradia (precios cada minuto, migración 20261126120000_precio_intradia): la especie, la hora de la
--          barra, el precio, la fuente, si trae retraso y la hora de traída; para que las alertas lean el último precio.
-- Nada de usuario, filas crudas (crudo), el encargo, la certificación por especie, la caja, los símbolos ni el diario;
-- sin UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ni DDL, y sin privilegios por defecto: una tabla o columna nueva no le
-- llega hasta que se agregue aquí. resumen_ia es de solo inserción por su disparador.
-- Riesgo residual de inv_ia: con su clave se leen las cifras del portafolio (cantidades, costos, dividendos, cierres) y se
-- pueden insertar resúmenes falsos (un PUBLICADO con un texto cualquiera y un paquete que cuadre consigo mismo, o tokens
-- de más o de menos para el tope de la nube); no se puede editar, borrar ni fechar ninguno.
-- inv_alertas (el servicio de las alertas, contenedor propio): solo si el rol existe, como inv_precios e inv_ia (existe desde que
-- Jelk corre crear-roles-prod.sh una vez; NOLOGIN hasta su secreto). Todo por COLUMNA, partiendo de cero en cada corrida. Lee lo
-- que necesita el motor (src/alertas/leer-entrada.ts): las especies, la tenencia por operación (orden y lote, sin montos), los
-- cierres y las barras intradía con su hora de traída y su fuente, la versión vigente del plan y sus reglas SIN la acción, la
-- cantidad, el plazo ni el detalle, los decretos y el calendario, los umbrales SIN el motivo ni el autor, y solo el id de las alertas. Escribe
-- solo en alerta, con INSERT y sin "detectadaEn" (la pone la base); nunca UPDATE ni DELETE (alerta es de solo inserción).
-- Riesgo residual de inv_alertas: con su clave se leen las cantidades de la tenencia y los precios, y se pueden insertar alertas
-- falsas (de hoy o de días pasados, dentro de la CHECK de coherencia y sin fecharlas); no se puede editar, borrar ni fechar ninguna.
-- inv_app, por su parte, inserta umbral_version (sin "creadaEn") y alerta_vista (sin "vistaEn"), por columna; nunca en alerta.
-- Simulaciones guardadas (D-038, tabla simulacion_guardada; migración 20261204160000_simulacion_guardada): inv_app INSERTa POR COLUMNA con todas las
-- columnas MENOS "numero" y "creadaEn" (los pone la base: la secuencia y clock_timestamp(); nombrarlas da 42501) y la lee con el SELECT general; usa
-- la secuencia del número por el USAGE general de las secuencias. Nunca UPDATE, DELETE, TRUNCATE ni REFERENCES (la tabla es de solo inserción por sus
-- disparadores, y además nadie tiene el privilegio). La tabla ENTERA queda fuera de inv_ia, inv_precios e inv_alertas (un jsonb no admite permisos por
-- columna): su REVOKE ALL ON ALL TABLES, más abajo, ya la deja fuera y ninguna lista les da nada de ella.
-- Riesgo residual de inv_app con esta tabla: con su clave se pueden insertar simulaciones falsas a nombre del DUENO y gastar números (nextval de la secuencia);
-- no se puede fijar la fecha, ni editar, ni borrar. La familia también entra como inv_app, así que la lectura de simulaciones solo la protege la app
-- (importa para el anexo «Mis simulaciones»).
-- Umbrales de las señales (D-039, tabla umbral_senal_version; migración 20261207120000_umbrales_senales; la tolerancia, 20261209140000_umbrales_senales_banda_tolerancia): F6, la pantalla /edicion/senales y su ruta. inv_app la LEE con el SELECT general
-- e INSERTa POR COLUMNA, sin "creadaEn" (la pone la base: clock_timestamp(); nombrarla da 42501), con "puntasBandaToleranciaPct" incluida (de la v2 en adelante la da quien edita, sin valor por omisión). La tabla no tiene número ni secuencia propia: la versión
-- debe ser la siguiente a la mayor (lo exige el disparador inv_umbral_senal_version_secuencia). Nunca UPDATE, DELETE, TRUNCATE ni REFERENCES (solo inserción por su disparador, y además nadie tiene el privilegio).
-- inv_ia, inv_precios, inv_alertas e inv_lectura NO reciben NADA de ella: su REVOKE ALL ON ALL TABLES, más abajo, ya la deja fuera y ninguna
-- lista les da nada (el valor del umbral queda copiado en cada señal guardada: la auditoría no necesita leerla; el barrido de D-038 §4.8 pide que inv_lectura solo lea simulacion_guardada).
-- inv_lectura no tiene nada de umbral_senal_version (ni SELECT, ni columnas): el Líder solo lee simulacion_guardada.
-- Riesgo residual de inv_app con esta tabla: con su clave se pueden insertar versiones falsas firmadas como el DUENO (los disparadores del autor y de la versión lo limitan, no lo impiden) y ocupar los números de versión;
-- no se puede fijar la fecha, ni editar, ni borrar. La versión falsa pasa a ser la vigente (la de mayor número).
-- Movimientos esperados (INV-SPEC-18, tablas movimiento_esperado y parametro_esperados_version; migración 20261222030000_movimientos_esperados): una ESTIMACIÓN que no es caja ni entra a
-- ningún total. inv_app LEE las dos con el SELECT general, INSERTa movimiento_esperado POR COLUMNA, 29 de las 33 (sin "calculadoEn", "reemplazadoEn", "movimientoRealId" ni "retencionDividendoId": nombrarlas da 42501) y
-- actualiza solo "reemplazadoEn" (el retiro; el disparador inv_solo_retiro limita el UPDATE a esa marca, una vez, y un CONSTRAINT TRIGGER exige la versión siguiente al cerrar la
-- transacción). De parametro_esperados_version, solo lee. Nunca DELETE, TRUNCATE ni REFERENCES, para ningún rol. inv_ia, inv_precios, inv_alertas e inv_lectura NO reciben NADA de las dos
-- (su REVOKE ALL ON ALL TABLES, más abajo, ya las deja fuera y ninguna lista les da nada); si el ciclo diario de precios llega a escribir esperados, será otra migración y otra decisión.
-- Riesgo residual de inv_app con movimiento_esperado: con su clave se pueden insertar esperados falsos (montos coherentes pero inventados, con una versión siguiente a la vigente y retirándola; la versión la exige el disparador de la secuencia y la clave, el de la clave natural) y
-- retirar los vigentes con sucesora falsa; no se puede editar, borrar ni fechar (la hora la pone la base). Un esperado no es caja: ninguna cifra del sistema lo suma hasta la SPEC 20.
-- inv_lectura (el rol de lectura del Líder, VB 04-12; lo crea crear-roles-prod.sh: NOLOGIN, sin clave, NOINHERIT, miembro de ningún rol): solo si el rol
-- existe, como los demás. SELECT SOLO de simulacion_guardada: nada de otras tablas ni de la secuencia; del esquema, solo USAGE (lo dan el script de roles y este archivo, que lo vuelve a dar y lo comprueba).
-- El Líder lo usa con SET ROLE desde psql, como cinturón contra un error suyo y no como frontera. Riesgo residual: con SET ROLE inv_lectura se leen todas
-- las simulaciones (cifras del portafolio en claro dentro del jsonb); no se escribe nada.
DO $$
BEGIN
  -- inv_app, sin IF (si el rol falta, el primer GRANT da 42704, el DO entero se revierte y migrar.sh aborta con set -eu).
  -- Se parte de cero en cada tabla, vista y secuencia del esquema y se vuelve a dar solo lo permitido. ON ALL TABLES incluiría
  -- también una tabla foránea: el guardián (scripts/verificar-esquema.sql) aborta antes si hay una en public.
  REVOKE ALL ON ALL TABLES IN SCHEMA public FROM inv_app;
  GRANT SELECT ON ALL TABLES IN SCHEMA public TO inv_app;
  REVOKE SELECT ON TABLE public._prisma_migrations FROM inv_app;
  REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM inv_app;
  GRANT USAGE ON ALL SEQUENCES IN SCHEMA public TO inv_app;

  -- Escrituras del login (contrato con el frente login), por columna.
  GRANT UPDATE ("claveHash", "sesionVersion", "bloqueadoHasta") ON TABLE public.usuario TO inv_app;
  GRANT UPDATE ("usadoEn") ON TABLE public.token_acceso TO inv_app;
  GRANT INSERT ON TABLE public.intento_ingreso TO inv_app;

  -- Escrituras del TOTP (contrato del frente TOTP, migración 20261121060000_totp), por columna. Sin DELETE:
  -- los códigos de recuperación no se borran, se marcan. (SELECT de codigo_recuperacion lo da el SELECT general de
  -- arriba; `--reiniciar-totp` corre como inv_dueno, el dueño, en el migrador.)
  GRANT INSERT ON TABLE public.codigo_recuperacion TO inv_app;
  GRANT UPDATE ("usadoEn", "anuladoEn") ON TABLE public.codigo_recuperacion TO inv_app;
  GRANT UPDATE ("totpSecreto", "totpActivadoEn", "totpUltimoPaso", "presesionHash") ON TABLE public.usuario TO inv_app;

  -- Escrituras del plan y del diario (área de edición, fase B): solo INSERT, por columna (todas las de cada tabla menos los
  -- instantes, que pone la base; Prisma ya no los manda). Nada se edita ni se borra. (El RETURNING, también el de los
  -- instantes, lo cubre el SELECT de arriba.) El REVOKE ALL ON ALL TABLES del inicio quita también los permisos de columna viejos.
  GRANT INSERT (id, version, "vigenteDesde", motivo, "aprobadaPorId") ON TABLE public.plan_version TO inv_app;
  GRANT INSERT (id, "planVersionId", "instrumentoId", condicion, nivel, accion, cantidad, "plazoHasta", detalle) ON TABLE public.regla_plan TO inv_app;
  GRANT INSERT (id, "planVersionId", "reglaId", "instrumentoId", accion, cantidad, excepcion, motivo, "decididaPorId", "fechaDecision", "reemplazaId") ON TABLE public.decision TO inv_app;
  GRANT INSERT (id, "ordenId", "decisionId", "reemplazaId", motivo, "creadoPorId") ON TABLE public.enlace_decision_orden TO inv_app;

  -- La configuración de la IA (fase E, E8): solo INSERT, por columna y sin "creadaEn" (la pone la base). Nada se edita.
  GRANT INSERT (id, version, modo, "ollamaHost", "ollamaPuerto", "temperaturaLocal", tareas, "modeloNube", "topeMensualUsd", "horaResumen", "limiteSegundos", "analisisDemanda", "esfuerzoNube", motivo, "autorId") ON TABLE public.config_ia TO inv_app;

  -- La tarifa de comisión (fase E, O5): solo INSERT, por columna y sin "creadaEn" (la pone la base). Nada se edita.
  GRANT INSERT (id, version, comisionista, lado, porcentaje, "minimoPorOrden", "fijoPorOrden", "ivaPct", "otrosCargos", "vigenteDesde", motivo, "autorId") ON TABLE public.tarifa_comision TO inv_app;

  -- Alertas: el dueño edita los umbrales (/edicion/alertas) y marca las alertas como vistas (/alertas); solo INSERT, por columna y sin
  -- los instantes (los pone la base). Nada se edita ni se borra; NUNCA INSERT en alerta (la escribe solo inv_alertas).
  GRANT INSERT (id, version, "alertaCercaPct", "alertaCercaActiva", "alertaNivelCruzadoActiva", "alertaMovimientoPct", "alertaMovimientoActiva", "alertaCaidaPct", "alertaCaidaActiva", "alertaDatoViejoMin", "alertaDatoViejoActiva", "alertaExDiasHabiles", "alertaExActiva", motivo, "autorId") ON TABLE public.umbral_version TO inv_app;
  GRANT INSERT (id, "alertaId", "usuarioId") ON TABLE public.alerta_vista TO inv_app;

  -- Los umbrales de las señales del simulador (D-039 F6, /edicion/senales): solo INSERT, por columna y sin "creadaEn" (la pone la base). Nada se edita ni se borra.
  GRANT INSERT (id, version, "dividendoDiasAviso", "comisionPctAviso", "historiaDistanciaPctAviso", "puntasDiferenciaPctAviso", "puntasBandaPct", "puntasBandaToleranciaPct", motivo, "autorId") ON TABLE public.umbral_senal_version TO inv_app;

  -- Decretos de dividendo (D1, /edicion/decretos): lo que escribe el camino único (guardar.ts), por columna. Sin los instantes
  -- ("cargadoEn", "registradoEn": los pone la base), sin lo de la reversión de una carga ni sus errores, y "reemplazadoEn" solo
  -- se actualiza (el retiro de la versión anterior), nunca se inserta. Nada se edita ni se borra.
  GRANT INSERT (id, "tipoFuente", "nombreArchivo", sha256, estado, "filasTotal", "filasNuevas", "filasRepetidas", "cargadoPorId") ON TABLE public.carga_archivo TO inv_app;
  GRANT INSERT (id, "tipoFuente", "claveNatural", ocurrencia, "primeraCargaId", "primeraFilaNo", crudo) ON TABLE public.fila_fuente TO inv_app;
  GRANT INSERT ("cargaId", "filaNo", "filaFuenteId") ON TABLE public.fila_de_carga TO inv_app;
  GRANT INSERT (id, "filaFuenteId", "instrumentoId", tipo, "valorPorAccion", "fechaAnuncio", cuota, "fechaEx", "fechaPago", moneda, "referenciaOficial", nota, version, anulada, "registradoPorId") ON TABLE public.dividendo_decretado TO inv_app;
  GRANT UPDATE ("reemplazadoEn") ON TABLE public.dividendo_decretado TO inv_app;

  -- Simulaciones guardadas (D-038): solo INSERT, por columna y sin "numero" ni "creadaEn" (los pone la base). Nada se edita ni se borra.
  GRANT INSERT (id, "usuarioId", "instrumentoId", nemotecnico, lado, cantidad, "precioLimite", comisionista, saldo, "fuentePrecio", "precioUsado", semilla, trayectorias, huella, formato, entradas, precio, versiones, resultado) ON TABLE public.simulacion_guardada TO inv_app;

  -- Movimientos esperados (INV-SPEC-18; migración 20261222030000_movimientos_esperados): solo INSERT, por columna y sin "calculadoEn" (la pone la base: inv_solo_retiro), sin
  -- "reemplazadoEn" (solo se actualiza: el retiro de la versión anterior), sin "movimientoRealId" (la SPEC 20; hoy CHECK IS NULL) y sin "retencionDividendoId" (nada la escribe hasta la SPEC 20, que la concederá). UPDATE solo de "reemplazadoEn". Nada se edita
  -- ni se borra. parametro_esperados_version: inv_app solo la LEE (el SELECT general de arriba); una versión nueva la inserta el dueño de la base.
  GRANT INSERT (id, tipo, clave, version, "instrumentoId", "tipoDividendo", "fechaAnuncio", cuota, "decretoId", "decretoVersion", estado, motivo, "fechaDerecho", "fechaPago", cantidad, "cantidadFija", "monedaDecreto", "valorPorAccion", bruto, "brutoCop", "retencionCop", "netoCop", "retencionOrigen", "retencionTasa", "trmValor", "trmDesde", provisional, "parametrosVersionId", "calculoVersion") ON TABLE public.movimiento_esperado TO inv_app;
  GRANT UPDATE ("reemplazadoEn") ON TABLE public.movimiento_esperado TO inv_app;


  -- inv_precios: solo si el rol existe (desde la primera corrida de crear-roles-prod.sh). Sin él, el despliegue sigue igual.
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'inv_precios') THEN
    REVOKE ALL ON ALL TABLES IN SCHEMA public FROM inv_precios;
    REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM inv_precios;

    -- Lecturas: las especies y los fondos, sus símbolos y clases, el calendario y el precio de valoración del corte.
    GRANT SELECT (id, tipo, nemotecnico, activo, "codigoFic") ON TABLE public.instrumento TO inv_precios;
    GRANT SELECT ("instrumentoId") ON TABLE public.lote TO inv_precios;
    GRANT SELECT (id, "instrumentoId", proveedor, simbolo, "vigenteDesde", "vigenteHasta") ON TABLE public.simbolo_precio TO inv_precios;
    GRANT SELECT (dia, "esHabil") ON TABLE public.calendario_bvc TO inv_precios;
    GRANT SELECT (id, "fechaCorte", "retiradaEn") ON TABLE public.certificacion TO inv_precios;
    GRANT SELECT ("certificacionId", "instrumentoId", "precioValoracion") ON TABLE public.certificacion_posicion TO inv_precios;

    -- Cierres diarios (camino único de escritura, src/precios/guardar.ts).
    GRANT SELECT (id, "instrumentoId", fecha, precio, fuente, estado, "fuenteReferencia", "precioReferencia", "desviacionPct", "traidoEn", "reemplazadoEn", moneda) ON TABLE public.precio_cierre TO inv_precios;
    GRANT INSERT (id, "instrumentoId", fecha, precio, fuente, estado, "fuenteReferencia", "precioReferencia", "desviacionPct", "traidoEn", moneda) ON TABLE public.precio_cierre TO inv_precios;
    GRANT UPDATE ("reemplazadoEn") ON TABLE public.precio_cierre TO inv_precios;

    -- Valor de unidad del fondo (src/fondo/actualizar.ts).
    GRANT SELECT (id, "fondoId", "fechaValor", "valorUnidad", "valorFondo", "reemplazadoEn") ON TABLE public.valor_unidad_fondo TO inv_precios;
    GRANT INSERT (id, "fondoId", "fechaValor", "valorUnidad", "valorFondo", fuente, "traidoEn") ON TABLE public.valor_unidad_fondo TO inv_precios;
    GRANT UPDATE ("reemplazadoEn") ON TABLE public.valor_unidad_fondo TO inv_precios;

    -- Precios cada minuto (src/precios/intradia/): las especies con regla en el plan vigente (solo la versión y la especie),
    -- las barras (camino único de escritura: guardar.ts; la retención: depurar.ts) y su depuración.
    GRANT SELECT (id, version, "vigenteDesde") ON TABLE public.plan_version TO inv_precios;
    GRANT SELECT (id, "planVersionId", "instrumentoId") ON TABLE public.regla_plan TO inv_precios;
    GRANT SELECT (id, "instrumentoId", instante, precio, fuente, "conRetraso", "traidoEn") ON TABLE public.precio_intradia TO inv_precios;
    GRANT INSERT (id, "instrumentoId", instante, precio, fuente, "conRetraso") ON TABLE public.precio_intradia TO inv_precios;
    GRANT DELETE ON TABLE public.precio_intradia TO inv_precios;
    -- El último negocio de la meta de Yahoo (mismo camino de escritura y misma retención; migración 20261127170000_precio_negocio).
    GRANT SELECT (id, "instrumentoId", instante, precio, fuente, "traidoEn") ON TABLE public.precio_negocio TO inv_precios;
    GRANT INSERT (id, "instrumentoId", instante, precio, fuente) ON TABLE public.precio_negocio TO inv_precios;
    GRANT DELETE ON TABLE public.precio_negocio TO inv_precios;
    -- Las correcciones registradas del pedido final (misma retención; migración 20261127190000_correccion_precio_intradia).
    GRANT SELECT (id, "precioIntradiaId", instante, secuencia, "precioAnterior", precio, fuente, "observadaEn") ON TABLE public.correccion_precio_intradia TO inv_precios;
    GRANT INSERT (id, "precioIntradiaId", instante, secuencia, "precioAnterior", precio, fuente) ON TABLE public.correccion_precio_intradia TO inv_precios;
    GRANT DELETE ON TABLE public.correccion_precio_intradia TO inv_precios;
    -- El historial de dividendos de Yahoo (src/dividendos/captura/guardar.ts; migración 20261128120000_dividendo_yahoo): permanente, sin DELETE ni UPDATE.
    GRANT SELECT (id, "instrumentoId", instante, valor, fuente, "traidoEn") ON TABLE public.dividendo_yahoo TO inv_precios;
    GRANT INSERT (id, "instrumentoId", instante, valor, fuente) ON TABLE public.dividendo_yahoo TO inv_precios;
    -- La TRM de la SFC (src/datos-oficiales/series/guardar.ts, camino único; migración 20261221030000_series_trm_precios): por columna, sin DELETE ni TRUNCATE.
    GRANT SELECT (id, serie, desde, hasta, valor, fuente, "traidoEn", "reemplazadoEn") ON TABLE public.valor_serie_oficial TO inv_precios;
    GRANT INSERT (id, serie, desde, hasta, valor, fuente, "traidoEn") ON TABLE public.valor_serie_oficial TO inv_precios;
    GRANT UPDATE ("reemplazadoEn") ON TABLE public.valor_serie_oficial TO inv_precios;
  END IF;

  -- inv_ia: solo si el rol existe (desde la primera corrida de crear-roles-prod.sh). Sin él, el despliegue sigue igual.
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'inv_ia') THEN
    REVOKE ALL ON ALL TABLES IN SCHEMA public FROM inv_ia;
    REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM inv_ia;

    -- Lecturas de los armadores de hechos y del registro, y la única escritura: INSERT en resumen_ia sin "generadoEn".
    GRANT SELECT (id, "ordenVentaId", "loteId", cantidad, "costoBase") ON TABLE public.asignacion_venta TO inv_ia;
    GRANT SELECT (dia, "esHabil") ON TABLE public.calendario_bvc TO inv_ia;
    GRANT SELECT ("tipoFuente", estado, "cargadoEn", "revertidaEn") ON TABLE public.carga_archivo TO inv_ia;
    GRANT SELECT (id, "fechaCorte", "retiradaEn") ON TABLE public.certificacion TO inv_ia;
    GRANT SELECT (id, "certificacionId", "fechaCorte", "calculadaEn", resultado) ON TABLE public.conciliacion TO inv_ia;
    GRANT SELECT (id, version, modo, "ollamaHost", "ollamaPuerto", "temperaturaLocal", tareas, "modeloNube", "topeMensualUsd", "horaResumen", "limiteSegundos", "analisisDemanda", "esfuerzoNube", "creadaEn") ON TABLE public.config_ia TO inv_ia;
    GRANT SELECT (id, "instrumentoId", tipo, "fechaPago", "montoNeto", "decretadoId") ON TABLE public.dividendo TO inv_ia;
    GRANT SELECT (id, "instrumentoId", tipo, cuota, "valorPorAccion", moneda, "fechaAnuncio", "fechaEx", "fechaPago", "referenciaOficial", version, anulada, "reemplazadoEn") ON TABLE public.dividendo_decretado TO inv_ia;
    GRANT SELECT (id, tipo, fecha, "origenId", "destinoId", razon) ON TABLE public.evento_corporativo TO inv_ia;
    GRANT SELECT (id, tipo, nemotecnico, nombre) ON TABLE public.instrumento TO inv_ia;
    GRANT SELECT (id, "instrumentoId", "fechaCompra", cantidad, "costoTotal", "ordenId", origen) ON TABLE public.lote TO inv_ia;
    GRANT SELECT (id, "fondoId", fecha, unidades, tipo) ON TABLE public.movimiento_fondo TO inv_ia;
    GRANT SELECT (id, "instrumentoId", lado, estado, "fechaOperacion", "cantidadCompletada", "totalInvertido", "totalEstimado", comision) ON TABLE public.orden TO inv_ia;
    GRANT SELECT (id, version, "vigenteDesde", "creadaEn") ON TABLE public.plan_version TO inv_ia;
    GRANT SELECT (id, "instrumentoId", fecha, precio, fuente, estado, "traidoEn", "reemplazadoEn") ON TABLE public.precio_cierre TO inv_ia;
    GRANT SELECT (id, "instrumentoId", instante, precio, fuente, "conRetraso", "traidoEn") ON TABLE public.precio_intradia TO inv_ia;
    GRANT SELECT (id, "planVersionId", "instrumentoId", condicion, nivel, "plazoHasta") ON TABLE public.regla_plan TO inv_ia;
    GRANT SELECT (id, tipo, "fechaNegocio", estado, puerta, "hechosHash", "promptHash", "modeloDigest", "tokensEntrada", "tokensSalida", "generadoEn") ON TABLE public.resumen_ia TO inv_ia;
    GRANT INSERT (id, tipo, "fechaNegocio", estado, puerta, texto, "salidaModelo", hechos, "hechosHash", "hechosVersion", modelo, "modeloDigest", opciones, "promptVersion", "promptHash", "validadorVersion", motivos, "latenciaMs", "tokensEntrada", "tokensSalida") ON TABLE public.resumen_ia TO inv_ia;
    GRANT SELECT (id, serie, desde, hasta, valor, fuente, "traidoEn", "reemplazadoEn") ON TABLE public.valor_serie_oficial TO inv_ia;
    GRANT SELECT (id, "fondoId", "fechaValor", "valorUnidad", "reemplazadoEn") ON TABLE public.valor_unidad_fondo TO inv_ia;
  END IF;
  -- inv_alertas: solo si el rol existe (desde la primera corrida de crear-roles-prod.sh). Sin él, el despliegue sigue igual.
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'inv_alertas') THEN
    REVOKE ALL ON ALL TABLES IN SCHEMA public FROM inv_alertas;
    REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM inv_alertas;
    GRANT SELECT (id) ON TABLE public.alerta TO inv_alertas;
    GRANT INSERT (id, dia, tipo, "instrumentoId", "reglaId", "decretoId", sentido, base, precio, referencia, "variacionPct", umbral, "instanteDato", "traidoEn", fuente, "conRetraso", "minutosDeEdad", "esFechaEx", "umbralVersionId", "motorVersion") ON TABLE public.alerta TO inv_alertas;
    GRANT SELECT (dia, "esHabil") ON TABLE public.calendario_bvc TO inv_alertas;
    GRANT SELECT (id, "instrumentoId", "fechaEx", "fechaPago", anulada, "reemplazadoEn") ON TABLE public.dividendo_decretado TO inv_alertas;
    GRANT SELECT (id, tipo, nemotecnico, activo) ON TABLE public.instrumento TO inv_alertas;
    GRANT SELECT ("instrumentoId", origen, cantidad, "fechaCompra") ON TABLE public.lote TO inv_alertas;
    GRANT SELECT ("instrumentoId", lado, estado, "fechaOperacion", "cantidadCompletada") ON TABLE public.orden TO inv_alertas;
    GRANT SELECT (id, version, "vigenteDesde") ON TABLE public.plan_version TO inv_alertas;
    GRANT SELECT (id, "instrumentoId", fecha, precio, fuente, "traidoEn", "reemplazadoEn") ON TABLE public.precio_cierre TO inv_alertas;
    -- Con id para unir con las correcciones del pedido final (el precio vigente de la barra).
    GRANT SELECT (id, "instrumentoId", instante, precio, fuente, "conRetraso", "traidoEn") ON TABLE public.precio_intradia TO inv_alertas;
    GRANT SELECT ("precioIntradiaId", secuencia, precio) ON TABLE public.correccion_precio_intradia TO inv_alertas;
    GRANT SELECT ("instrumentoId", instante, precio, fuente, "traidoEn") ON TABLE public.precio_negocio TO inv_alertas;
    GRANT SELECT (id, "planVersionId", "instrumentoId", condicion, nivel) ON TABLE public.regla_plan TO inv_alertas;
    GRANT SELECT (id, version, "alertaCercaPct", "alertaCercaActiva", "alertaNivelCruzadoActiva", "alertaMovimientoPct", "alertaMovimientoActiva", "alertaCaidaPct", "alertaCaidaActiva", "alertaDatoViejoMin", "alertaDatoViejoActiva", "alertaExDiasHabiles", "alertaExActiva", "creadaEn") ON TABLE public.umbral_version TO inv_alertas;
  END IF;
  -- inv_lectura (D-038): solo si el rol existe (desde la primera corrida de crear-roles-prod.sh). Sin él, el despliegue sigue igual.
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'inv_lectura') THEN
    REVOKE ALL ON ALL TABLES IN SCHEMA public FROM inv_lectura;
    REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM inv_lectura;

    -- Del esquema, solo USAGE (ALTO-1, D-038 R1b): PUBLIC no lo tiene sobre public (crear-roles-prod.sql lo revoca) y sin él el SELECT da 42501.
    REVOKE ALL ON SCHEMA public FROM inv_lectura;
    GRANT USAGE ON SCHEMA public TO inv_lectura;
    GRANT SELECT ON TABLE public.simulacion_guardada TO inv_lectura;
  END IF;
END
$$;
