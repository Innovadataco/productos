-- Inversiones · matriz-candado de privilegios. Lo corre el migrador (docker/migrar.sh, con `prisma db execute --file`) tal cual, como inv_dueno y sin transacción
-- propia, después de privilegios.sql: compara lo que PostgreSQL le da DE VERDAD a cada rol con lo que debe tener, y aborta si no cuadra. Es de solo lectura: un solo
-- bloque DO que únicamente consulta el catálogo (todo calificado con pg_catalog) y no escribe nada ni toca la sesión. Esa solo lectura no la impone una transacción:
-- la garantiza el candado de texto (tests/unit/produccion/verificar-privilegios.test.ts), y la prueba de integración la corre además dentro de READ ONLY como control.
-- Antes de desplegar, el Líder la corre aparte, en una transacción READ ONLY, y el migrador la corre tal cual.
--
-- ENTRA (lo que se compara): los privilegios de las tablas, vistas, vistas materializadas, tablas foráneas y secuencias del esquema public (aclexplode de
-- relacl), los de cada columna (aclexplode de attacl) y los del esquema public mismo (aclexplode de nspacl); el grantee PUBLIC (oid 0); todo rol que no sea
-- de los siete conocidos (inv_respaldo incluido, que tiene sus tres filas: SELECT en todo lo de public y USAGE del esquema); las membresías (pg_auth_members)
-- de TODO rol conocido, como miembro y como rol otorgado (GRANT inv_dueno TO inv_app, GRANT inv_app TO inv_respaldo, GRANT pg_monitor TO inv_app,
-- pg_execute_server_program, pg_read_server_files, pg_write_server_files, pg_signal_backend…: cualquier fila es de más, sin excepciones; un rol creado por
-- un superusuario no deja ninguna, medido en PostgreSQL 16) y las de cualquier miembro, conocido o no, de pg_read_all_data y pg_write_all_data; y los
-- atributos de los roles conocidos en pg_roles: ninguno tiene SUPERUSER, BYPASSRLS, CREATEROLE, CREATEDB ni REPLICATION, inv_dueno e inv_app tienen LOGIN
-- (crear-roles-prod.sql se lo fija) e inv_lectura NOLOGIN (crear-roles-prod.sh se lo fija siempre); el LOGIN de inv_precios, inv_ia, inv_alertas e
-- inv_respaldo lo decide su secreto en el .sh, así que no se vigila. pg_database_owner no cuenta: su membresía es implícita y PostgreSQL no deja darla.
--
-- ENTRA TAMBIÉN, FUNCIONES (pg_proc de public). Las funciones miembro de una extensión (las que tienen una fila en pg_depend con deptype 'e' sobre pg_proc: btree_gist y citext
-- hoy, y cualquier otra mañana; no se listan a mano) no están sujetas a la lista ni al dueño ni al EXECUTE de PUBLIC: traen EXECUTE a PUBLIC por omisión y eso es lo normal;
-- aborta darles EXECUTE a un rol con nombre que no sea su dueño ni inv_dueno (su otorgante es su dueño y no se compara), y aborta que una sea SECURITY DEFINER: esa regla
-- aplica también a las de extensión (ninguna función de btree_gist ni de citext lo es, medido en PostgreSQL 16). Toda función propia (no de extensión) debe: estar en la lista de funciones
-- del guardián del esquema (scripts/verificar-esquema.sql, `funciones`; los nombres se repiten aquí en funciones_del_arbol y la prueba unitaria exige que las
-- dos listas sean iguales, en los dos sentidos); ser la única con su nombre (la matriz cuenta por nombre: una sobrecarga aborta y el mensaje nombra todas las firmas, con
-- pg_get_function_identity_arguments); ser de inv_dueno; no ser SECURITY DEFINER (hoy no hay ninguna); y no dar EXECUTE a ningún rol distinto de inv_dueno,
-- ni con GRANT OPTION ni otorgado por otro. El ACL nulo (proacl) es el de omisión y se lee como tal (acldefault: PUBLIC con EXECUTE). Medido: las funciones que
-- crea inv_dueno después del ALTER DEFAULT PRIVILEGES de crear-roles-prod.sql quedan con {inv_dueno=X/inv_dueno} (sin PUBLIC), pero las de una base migrada antes
-- (la de pruebas, con el preludio de producción) quedan con proacl nulo, es decir, con EXECUTE implícito a PUBLIC. Por eso el EXECUTE de PUBLIC no se vigila
-- en las funciones que retornan trigger: PostgreSQL no deja llamarlas a mano («trigger functions can only be called as triggers»); en cualquier otra función
-- propia, PUBLIC con EXECUTE aborta.
--
-- LIMITACIÓN RESIDUAL (decisión de Fábrica Inv: no hay lista cerrada de extensiones): «de extensión» es una condición que un dueño puede fabricar. Una función se puede
-- «lavar» como de extensión con ALTER EXTENSION … ADD FUNCTION (hay que ser dueño de la función y de la extensión) y, si no es SECURITY DEFINER, queda exenta de la lista,
-- del dueño y del EXECUTE (el de PUBLIC, el de su dueño y el de inv_dueno), y la matriz pasa. Lo mismo vale para las funciones de una extensión nueva. Lo que sí se ve
-- aun lavada es SECURITY DEFINER y el EXECUTE a cualquier otro rol. Por eso el Líder corre junto con la matriz la consulta de las extensiones del final de este encabezado.
--
-- ENTRA TAMBIÉN, LA BASE actual (pg_database.datacl, también normalizado con acldefault: un datacl nulo da CONNECT y TEMP a PUBLIC). Esperado, tras el
-- REVOKE ALL a PUBLIC de crear-roles-prod.sql: CONNECT a inv_app, inv_precios, inv_ia, inv_alertas e inv_respaldo (los que existan; inv_lectura no se conecta:
-- se usa con SET ROLE) y NADA más. Todo CREATE, TEMP o CONNECT de más, a PUBLIC o a cualquier rol, con GRANT OPTION o otorgado por otro, aborta; el dueño de la
-- base debe ser inv_dueno (ALTER DATABASE … OWNER TO, de crear-roles-prod.sql) y su fila consigo mismo (CONNECT, CREATE y TEMP) no se cuenta. Y todo ESQUEMA
-- distinto de public, pg_catalog, information_schema, pg_toast, pg_temp_* y pg_toast_temp_* aborta (un esquema con el nombre de un rol se cuela por el search_path).
--
-- FUERA (y por qué): pg_default_acl (los privilegios por omisión de lo que se cree después: los fijan crear-roles-prod.sql y crear-roles-prod.sh, que corre
-- Jelk como superusuario, no el migrador, y una migración no los cambia; lo que cuenta es lo que dejan en los objetos, que sí se compara); los tipos y dominios
-- (typacl: el enum Moneda), los objetos grandes, los FDW y sus servidores (las tablas foráneas de public sí entran), ALTER ROLE … SET, los atributos rolinherit,
-- rolconnlimit y rolvaliduntil de los roles conocidos; las ACL de pg_catalog, information_schema y pg_toast; y un rol desconocido, que no se vigila salvo por sus privilegios
-- en public y la base, y por su membresía en pg_read_all_data o pg_write_all_data (un rol desconocido miembro de pg_execute_server_program, por ejemplo, no se ve);
-- los operadores, casts y agregados propios (pg_operator, pg_cast, pg_aggregate: la función que usan, si está en public, sí entra), las reglas (pg_rewrite), las políticas RLS
-- (pg_policy), los disparadores de evento (pg_event_trigger: exigen superusuario), las publicaciones (pg_publication), el lenguaje (prolang) y el proconfig de las funciones
-- (crear una función en C o internal exige superusuario, y la matriz aborta si un rol conocido lo es); y CONNECT/TEMP a PUBLIC en otras bases del clúster (postgres, template1):
-- la matriz mira solo la base actual (current_database()). La salvedad de las funciones de extensión está en la LIMITACIÓN RESIDUAL de arriba.
--
-- TAMBIÉN es de más: un privilegio con GRANT OPTION, un otorgante que no sea inv_dueno y un dueño (de una relación, de una función propia, de la base o del esquema
-- public) que no sea inv_dueno. La fila del dueño consigo mismo se excluye solo cuando el dueño es inv_dueno. El dueño del esquema public es pg_database_owner por
-- omisión en PostgreSQL 16; crear-roles-prod.sql lo pasa a inv_dueno (ALTER SCHEMA public OWNER TO inv_dueno) y aquí se exige que lo siga siendo.
--
-- LA MATRIZ `esperada`: filas [rol, objeto, columna o '', privilegio] que reflejan EXACTAMENTE docker/migrador/privilegios.sql (los GRANT de inv_app,
-- inv_precios, inv_ia, inv_alertas e inv_lectura, uno por columna y privilegio), los GRANT de inv_respaldo de crear-roles-prod.sh (SELECT en todas las
-- tablas y secuencias de public, incluida _prisma_migrations, y USAGE del esquema), los USAGE sobre el esquema public y los CONNECT a la base de crear-roles-prod.sql y .sh;
-- PUBLIC no lleva filas: nada de lo que la matriz compara se le da (crear-roles-prod.sql le hace REVOKE ALL), salvo lo que se acepta a propósito (el EXECUTE de PUBLIC en los
-- disparadores y en las funciones de extensión) y lo que no se compara (typacl de los tipos y dominios); el dueño, inv_dueno, no lleva filas. Comodines, que en los GRANT son `ON ALL TABLES` y
-- `ON ALL SEQUENCES`: '*tablas' (el privilegio de la fila en toda relación de public; para inv_app, SELECT, menos _prisma_migrations, porque privilegios.sql
-- se lo quita: lista roles_sin_select_migraciones; para inv_respaldo, SELECT en todas) y '*secuencias' (el privilegio de la fila en toda secuencia: USAGE
-- para inv_app, SELECT para inv_respaldo); '*esquema' es el esquema public mismo y '*base' la base actual. inv_dueno e inv_app son obligatorios (si faltan: «falta rol obligatorio»);
-- los otros cinco son opcionales y, si no existen, se saltan sus filas. tests/unit/produccion/verificar-privilegios.test.ts exige que la matriz sea lo que dan esos GRANT (en los dos
-- sentidos), que los roles sean los de crear-roles-prod y que este texto sea de solo lectura; la lectura del catálogo real la prueba una base PostgreSQL.
-- Los privilegios que sobran y los que faltan se nombran uno por uno («inv_ia SELECT ("claveHash") en usuario», «PUBLIC SELECT en orden»,
-- «dueño de orden: X (se espera inv_dueno)», «inv_app EXECUTE en función f()», «PUBLIC CONNECT en la base», «esquema ajeno: x», «sobrecarga de f: f() | f(integer)»). Los nombres de esquemas, funciones y roles de los mensajes de funciones, base y esquemas van entre comillas si lo piden (quote_ident).
--
-- EXTENSIONES INSTALADAS y sus funciones miembro: consulta aparte, de solo lectura, para pegar y correr junto con la matriz (el Líder, antes de desplegar). El resumen da, por
-- extensión, su dueño, su esquema, cuántas funciones trae y cuántas son SECURITY DEFINER; el detalle, por función, su nombre, su firma, su dueño, SECURITY DEFINER y su ACL (proacl nulo = el de omisión).
-- Con ella se ve una función «lavada» (LIMITACIÓN RESIDUAL) o una extensión que nadie esperaba: hoy solo plpgsql, btree_gist y citext, ninguna con una función SECURITY DEFINER. Resumen:
--   SELECT e.extname::pg_catalog.text AS extname, pg_catalog.pg_get_userbyid(e.extowner)::pg_catalog.text AS extowner,
--          e.extnamespace::pg_catalog.regnamespace::pg_catalog.text AS esquema,
--          pg_catalog.count(p.oid) AS funciones, pg_catalog.count(p.oid) FILTER (WHERE p.prosecdef) AS definidores
--   FROM pg_catalog.pg_extension e
--        LEFT JOIN pg_catalog.pg_depend d ON d.refclassid = 'pg_catalog.pg_extension'::pg_catalog.regclass AND d.refobjid = e.oid
--             AND d.classid = 'pg_catalog.pg_proc'::pg_catalog.regclass AND d.deptype = 'e'
--        LEFT JOIN pg_catalog.pg_proc p ON p.oid = d.objid
--   GROUP BY e.oid, e.extname, e.extowner, e.extnamespace ORDER BY 1;
-- Detalle:
--   SELECT e.extname::pg_catalog.text AS extname, pg_catalog.pg_get_userbyid(e.extowner)::pg_catalog.text AS extowner,
--          e.extnamespace::pg_catalog.regnamespace::pg_catalog.text AS esquema, p.proname::pg_catalog.text AS proname,
--          pg_catalog.pg_get_function_identity_arguments(p.oid) AS firma, pg_catalog.pg_get_userbyid(p.proowner)::pg_catalog.text AS dueno,
--          p.prosecdef, p.proacl::pg_catalog.text AS proacl
--   FROM pg_catalog.pg_extension e
--        JOIN pg_catalog.pg_depend d ON d.refclassid = 'pg_catalog.pg_extension'::pg_catalog.regclass AND d.refobjid = e.oid
--             AND d.classid = 'pg_catalog.pg_proc'::pg_catalog.regclass AND d.deptype = 'e'
--        JOIN pg_catalog.pg_proc p ON p.oid = d.objid
--   ORDER BY e.extname, p.proname, 5;
DO $$
DECLARE
  roles_obligatorios text[] := ARRAY['inv_dueno', 'inv_app'];
  -- Los roles que crean crear-roles-prod.sql y crear-roles-prod.sh (lo exige tests/unit/produccion/verificar-privilegios.test.ts).
  roles_conocidos text[] := ARRAY['inv_dueno', 'inv_app', 'inv_precios', 'inv_ia', 'inv_alertas', 'inv_lectura', 'inv_respaldo'];
  -- Los roles a los que privilegios.sql les quita el SELECT de _prisma_migrations (el comodín '*tablas' la deja fuera para ellos; inv_respaldo sí la lee).
  roles_sin_select_migraciones text[] := ARRAY['inv_app'];
  -- Quien sea miembro de alguno de estos dos (lee o escribe todos los datos), conocido o no, es de más. Todo rol conocido, además, no es miembro ni rol de nada.
  roles_de_datos text[] := ARRAY['pg_read_all_data', 'pg_write_all_data'];
  -- LOGIN según crear-roles-prod: los dos primeros siempre con él, inv_lectura nunca; los demás lo reciben con su secreto y no se vigilan.
  roles_con_login text[] := ARRAY['inv_dueno', 'inv_app'];
  roles_sin_login text[] := ARRAY['inv_lectura'];
  -- Los nombres de las funciones propias del árbol: los de la lista `funciones` de scripts/verificar-esquema.sql (la prueba unitaria exige que sean los mismos).
  funciones_del_arbol text[] := ARRAY[
    'inv_alerta_insercion', 'inv_alerta_vista_insercion', 'inv_umbral_version_autor',
    'inv_umbral_version_instante', 'inv_umbral_senal_version_autor', 'inv_umbral_senal_version_instante',
    'inv_umbral_senal_version_secuencia', 'inv_asignacion_coherente', 'inv_carga_reversion',
    'inv_certificacion_fondo_solo_encargo', 'inv_certificacion_solo_retiro', 'inv_certificacion_vigente',
    'inv_codigo_un_solo_uso', 'inv_config_ia_instante', 'inv_correccion_precio_intradia_insercion',
    'inv_correccion_precio_intradia_retiro', 'inv_tarifa_comision_instante', 'inv_decretos_carga_insercion',
    'inv_decretos_fila_de_carga_insercion', 'inv_decretos_fila_fuente_insercion', 'inv_decretos_version_previa',
    'inv_decretos_retiro_sucesor', 'inv_decretos_fila_fuente_usada', 'inv_decision_instante',
    'inv_enlace_decision_orden_instante', 'inv_lote_fijo', 'inv_movimiento_fondo_coherente',
    'inv_plan_version_instante', 'inv_precio_cierre_insercion', 'inv_precio_intradia_insercion',
    'inv_precio_intradia_retiro', 'inv_precio_negocio_insercion', 'inv_precio_negocio_retiro',
    'inv_dividendo_yahoo_insercion', 'inv_dividendo_yahoo_retiro', 'inv_simulacion_guardada_inmutable',
    'inv_simulacion_guardada_insercion', 'inv_rendimiento_fondo_coherente', 'inv_resumen_ia_instante',
    'inv_retiro_vigente', 'inv_solo_insercion', 'inv_solo_retiro',
    'inv_token_un_solo_uso', 'inv_usuario_transiciones', 'inv_valor_serie_oficial_rol', 'inv_valor_unidad_fondo_insercion',
    'inv_esperados_retiro_sucesor'
  ];
  -- Los únicos esquemas que puede haber (más los temporales de cada sesión: pg_temp_* y pg_toast_temp_*).
  esquemas_del_sistema text[] := ARRAY['public', 'pg_catalog', 'information_schema', 'pg_toast'];
  esperada text[] := ARRAY[
    -- inv_app
    ['inv_app', '*tablas', '', 'SELECT'],
    ['inv_app', '*secuencias', '', 'USAGE'],
    ['inv_app', 'usuario', 'claveHash', 'UPDATE'],
    ['inv_app', 'usuario', 'sesionVersion', 'UPDATE'],
    ['inv_app', 'usuario', 'bloqueadoHasta', 'UPDATE'],
    ['inv_app', 'token_acceso', 'usadoEn', 'UPDATE'],
    ['inv_app', 'intento_ingreso', '', 'INSERT'],
    ['inv_app', 'codigo_recuperacion', '', 'INSERT'],
    ['inv_app', 'codigo_recuperacion', 'usadoEn', 'UPDATE'],
    ['inv_app', 'codigo_recuperacion', 'anuladoEn', 'UPDATE'],
    ['inv_app', 'usuario', 'totpSecreto', 'UPDATE'],
    ['inv_app', 'usuario', 'totpActivadoEn', 'UPDATE'],
    ['inv_app', 'usuario', 'totpUltimoPaso', 'UPDATE'],
    ['inv_app', 'usuario', 'presesionHash', 'UPDATE'],
    ['inv_app', 'plan_version', 'id', 'INSERT'],
    ['inv_app', 'plan_version', 'version', 'INSERT'],
    ['inv_app', 'plan_version', 'vigenteDesde', 'INSERT'],
    ['inv_app', 'plan_version', 'motivo', 'INSERT'],
    ['inv_app', 'plan_version', 'aprobadaPorId', 'INSERT'],
    ['inv_app', 'regla_plan', 'id', 'INSERT'],
    ['inv_app', 'regla_plan', 'planVersionId', 'INSERT'],
    ['inv_app', 'regla_plan', 'instrumentoId', 'INSERT'],
    ['inv_app', 'regla_plan', 'condicion', 'INSERT'],
    ['inv_app', 'regla_plan', 'nivel', 'INSERT'],
    ['inv_app', 'regla_plan', 'accion', 'INSERT'],
    ['inv_app', 'regla_plan', 'cantidad', 'INSERT'],
    ['inv_app', 'regla_plan', 'plazoHasta', 'INSERT'],
    ['inv_app', 'regla_plan', 'detalle', 'INSERT'],
    ['inv_app', 'decision', 'id', 'INSERT'],
    ['inv_app', 'decision', 'planVersionId', 'INSERT'],
    ['inv_app', 'decision', 'reglaId', 'INSERT'],
    ['inv_app', 'decision', 'instrumentoId', 'INSERT'],
    ['inv_app', 'decision', 'accion', 'INSERT'],
    ['inv_app', 'decision', 'cantidad', 'INSERT'],
    ['inv_app', 'decision', 'excepcion', 'INSERT'],
    ['inv_app', 'decision', 'motivo', 'INSERT'],
    ['inv_app', 'decision', 'decididaPorId', 'INSERT'],
    ['inv_app', 'decision', 'fechaDecision', 'INSERT'],
    ['inv_app', 'decision', 'reemplazaId', 'INSERT'],
    ['inv_app', 'enlace_decision_orden', 'id', 'INSERT'],
    ['inv_app', 'enlace_decision_orden', 'ordenId', 'INSERT'],
    ['inv_app', 'enlace_decision_orden', 'decisionId', 'INSERT'],
    ['inv_app', 'enlace_decision_orden', 'reemplazaId', 'INSERT'],
    ['inv_app', 'enlace_decision_orden', 'motivo', 'INSERT'],
    ['inv_app', 'enlace_decision_orden', 'creadoPorId', 'INSERT'],
    ['inv_app', 'config_ia', 'id', 'INSERT'],
    ['inv_app', 'config_ia', 'version', 'INSERT'],
    ['inv_app', 'config_ia', 'modo', 'INSERT'],
    ['inv_app', 'config_ia', 'ollamaHost', 'INSERT'],
    ['inv_app', 'config_ia', 'ollamaPuerto', 'INSERT'],
    ['inv_app', 'config_ia', 'temperaturaLocal', 'INSERT'],
    ['inv_app', 'config_ia', 'tareas', 'INSERT'],
    ['inv_app', 'config_ia', 'modeloNube', 'INSERT'],
    ['inv_app', 'config_ia', 'topeMensualUsd', 'INSERT'],
    ['inv_app', 'config_ia', 'horaResumen', 'INSERT'],
    ['inv_app', 'config_ia', 'limiteSegundos', 'INSERT'],
    ['inv_app', 'config_ia', 'analisisDemanda', 'INSERT'],
    ['inv_app', 'config_ia', 'esfuerzoNube', 'INSERT'],
    ['inv_app', 'config_ia', 'motivo', 'INSERT'],
    ['inv_app', 'config_ia', 'autorId', 'INSERT'],
    ['inv_app', 'tarifa_comision', 'id', 'INSERT'],
    ['inv_app', 'tarifa_comision', 'version', 'INSERT'],
    ['inv_app', 'tarifa_comision', 'comisionista', 'INSERT'],
    ['inv_app', 'tarifa_comision', 'lado', 'INSERT'],
    ['inv_app', 'tarifa_comision', 'porcentaje', 'INSERT'],
    ['inv_app', 'tarifa_comision', 'minimoPorOrden', 'INSERT'],
    ['inv_app', 'tarifa_comision', 'fijoPorOrden', 'INSERT'],
    ['inv_app', 'tarifa_comision', 'ivaPct', 'INSERT'],
    ['inv_app', 'tarifa_comision', 'otrosCargos', 'INSERT'],
    ['inv_app', 'tarifa_comision', 'vigenteDesde', 'INSERT'],
    ['inv_app', 'tarifa_comision', 'motivo', 'INSERT'],
    ['inv_app', 'tarifa_comision', 'autorId', 'INSERT'],
    ['inv_app', 'umbral_version', 'id', 'INSERT'],
    ['inv_app', 'umbral_version', 'version', 'INSERT'],
    ['inv_app', 'umbral_version', 'alertaCercaPct', 'INSERT'],
    ['inv_app', 'umbral_version', 'alertaCercaActiva', 'INSERT'],
    ['inv_app', 'umbral_version', 'alertaNivelCruzadoActiva', 'INSERT'],
    ['inv_app', 'umbral_version', 'alertaMovimientoPct', 'INSERT'],
    ['inv_app', 'umbral_version', 'alertaMovimientoActiva', 'INSERT'],
    ['inv_app', 'umbral_version', 'alertaCaidaPct', 'INSERT'],
    ['inv_app', 'umbral_version', 'alertaCaidaActiva', 'INSERT'],
    ['inv_app', 'umbral_version', 'alertaDatoViejoMin', 'INSERT'],
    ['inv_app', 'umbral_version', 'alertaDatoViejoActiva', 'INSERT'],
    ['inv_app', 'umbral_version', 'alertaExDiasHabiles', 'INSERT'],
    ['inv_app', 'umbral_version', 'alertaExActiva', 'INSERT'],
    ['inv_app', 'umbral_version', 'motivo', 'INSERT'],
    ['inv_app', 'umbral_version', 'autorId', 'INSERT'],
    ['inv_app', 'umbral_senal_version', 'id', 'INSERT'],
    ['inv_app', 'umbral_senal_version', 'version', 'INSERT'],
    ['inv_app', 'umbral_senal_version', 'dividendoDiasAviso', 'INSERT'],
    ['inv_app', 'umbral_senal_version', 'comisionPctAviso', 'INSERT'],
    ['inv_app', 'umbral_senal_version', 'historiaDistanciaPctAviso', 'INSERT'],
    ['inv_app', 'umbral_senal_version', 'puntasDiferenciaPctAviso', 'INSERT'],
    ['inv_app', 'umbral_senal_version', 'puntasBandaPct', 'INSERT'],
    ['inv_app', 'umbral_senal_version', 'puntasBandaToleranciaPct', 'INSERT'],
    ['inv_app', 'umbral_senal_version', 'motivo', 'INSERT'],
    ['inv_app', 'umbral_senal_version', 'autorId', 'INSERT'],
    ['inv_app', 'alerta_vista', 'id', 'INSERT'],
    ['inv_app', 'alerta_vista', 'alertaId', 'INSERT'],
    ['inv_app', 'alerta_vista', 'usuarioId', 'INSERT'],
    ['inv_app', 'carga_archivo', 'id', 'INSERT'],
    ['inv_app', 'carga_archivo', 'tipoFuente', 'INSERT'],
    ['inv_app', 'carga_archivo', 'nombreArchivo', 'INSERT'],
    ['inv_app', 'carga_archivo', 'sha256', 'INSERT'],
    ['inv_app', 'carga_archivo', 'estado', 'INSERT'],
    ['inv_app', 'carga_archivo', 'filasTotal', 'INSERT'],
    ['inv_app', 'carga_archivo', 'filasNuevas', 'INSERT'],
    ['inv_app', 'carga_archivo', 'filasRepetidas', 'INSERT'],
    ['inv_app', 'carga_archivo', 'cargadoPorId', 'INSERT'],
    ['inv_app', 'fila_fuente', 'id', 'INSERT'],
    ['inv_app', 'fila_fuente', 'tipoFuente', 'INSERT'],
    ['inv_app', 'fila_fuente', 'claveNatural', 'INSERT'],
    ['inv_app', 'fila_fuente', 'ocurrencia', 'INSERT'],
    ['inv_app', 'fila_fuente', 'primeraCargaId', 'INSERT'],
    ['inv_app', 'fila_fuente', 'primeraFilaNo', 'INSERT'],
    ['inv_app', 'fila_fuente', 'crudo', 'INSERT'],
    ['inv_app', 'fila_de_carga', 'cargaId', 'INSERT'],
    ['inv_app', 'fila_de_carga', 'filaNo', 'INSERT'],
    ['inv_app', 'fila_de_carga', 'filaFuenteId', 'INSERT'],
    ['inv_app', 'dividendo_decretado', 'id', 'INSERT'],
    ['inv_app', 'dividendo_decretado', 'filaFuenteId', 'INSERT'],
    ['inv_app', 'dividendo_decretado', 'instrumentoId', 'INSERT'],
    ['inv_app', 'dividendo_decretado', 'tipo', 'INSERT'],
    ['inv_app', 'dividendo_decretado', 'valorPorAccion', 'INSERT'],
    ['inv_app', 'dividendo_decretado', 'fechaAnuncio', 'INSERT'],
    ['inv_app', 'dividendo_decretado', 'cuota', 'INSERT'],
    ['inv_app', 'dividendo_decretado', 'fechaEx', 'INSERT'],
    ['inv_app', 'dividendo_decretado', 'fechaPago', 'INSERT'],
    ['inv_app', 'dividendo_decretado', 'moneda', 'INSERT'],
    ['inv_app', 'dividendo_decretado', 'referenciaOficial', 'INSERT'],
    ['inv_app', 'dividendo_decretado', 'nota', 'INSERT'],
    ['inv_app', 'dividendo_decretado', 'version', 'INSERT'],
    ['inv_app', 'dividendo_decretado', 'anulada', 'INSERT'],
    ['inv_app', 'dividendo_decretado', 'registradoPorId', 'INSERT'],
    ['inv_app', 'dividendo_decretado', 'reemplazadoEn', 'UPDATE'],
    ['inv_app', 'simulacion_guardada', 'id', 'INSERT'],
    ['inv_app', 'simulacion_guardada', 'usuarioId', 'INSERT'],
    ['inv_app', 'simulacion_guardada', 'instrumentoId', 'INSERT'],
    ['inv_app', 'simulacion_guardada', 'nemotecnico', 'INSERT'],
    ['inv_app', 'simulacion_guardada', 'lado', 'INSERT'],
    ['inv_app', 'simulacion_guardada', 'cantidad', 'INSERT'],
    ['inv_app', 'simulacion_guardada', 'precioLimite', 'INSERT'],
    ['inv_app', 'simulacion_guardada', 'comisionista', 'INSERT'],
    ['inv_app', 'simulacion_guardada', 'saldo', 'INSERT'],
    ['inv_app', 'simulacion_guardada', 'fuentePrecio', 'INSERT'],
    ['inv_app', 'simulacion_guardada', 'precioUsado', 'INSERT'],
    ['inv_app', 'simulacion_guardada', 'semilla', 'INSERT'],
    ['inv_app', 'simulacion_guardada', 'trayectorias', 'INSERT'],
    ['inv_app', 'simulacion_guardada', 'huella', 'INSERT'],
    ['inv_app', 'simulacion_guardada', 'formato', 'INSERT'],
    ['inv_app', 'simulacion_guardada', 'entradas', 'INSERT'],
    ['inv_app', 'simulacion_guardada', 'precio', 'INSERT'],
    ['inv_app', 'simulacion_guardada', 'versiones', 'INSERT'],
    ['inv_app', 'simulacion_guardada', 'resultado', 'INSERT'],
    ['inv_app', 'movimiento_esperado', 'id', 'INSERT'],
    ['inv_app', 'movimiento_esperado', 'tipo', 'INSERT'],
    ['inv_app', 'movimiento_esperado', 'clave', 'INSERT'],
    ['inv_app', 'movimiento_esperado', 'version', 'INSERT'],
    ['inv_app', 'movimiento_esperado', 'instrumentoId', 'INSERT'],
    ['inv_app', 'movimiento_esperado', 'tipoDividendo', 'INSERT'],
    ['inv_app', 'movimiento_esperado', 'fechaAnuncio', 'INSERT'],
    ['inv_app', 'movimiento_esperado', 'cuota', 'INSERT'],
    ['inv_app', 'movimiento_esperado', 'decretoId', 'INSERT'],
    ['inv_app', 'movimiento_esperado', 'decretoVersion', 'INSERT'],
    ['inv_app', 'movimiento_esperado', 'estado', 'INSERT'],
    ['inv_app', 'movimiento_esperado', 'motivo', 'INSERT'],
    ['inv_app', 'movimiento_esperado', 'fechaDerecho', 'INSERT'],
    ['inv_app', 'movimiento_esperado', 'fechaPago', 'INSERT'],
    ['inv_app', 'movimiento_esperado', 'cantidad', 'INSERT'],
    ['inv_app', 'movimiento_esperado', 'cantidadFija', 'INSERT'],
    ['inv_app', 'movimiento_esperado', 'monedaDecreto', 'INSERT'],
    ['inv_app', 'movimiento_esperado', 'valorPorAccion', 'INSERT'],
    ['inv_app', 'movimiento_esperado', 'bruto', 'INSERT'],
    ['inv_app', 'movimiento_esperado', 'brutoCop', 'INSERT'],
    ['inv_app', 'movimiento_esperado', 'retencionCop', 'INSERT'],
    ['inv_app', 'movimiento_esperado', 'netoCop', 'INSERT'],
    ['inv_app', 'movimiento_esperado', 'retencionOrigen', 'INSERT'],
    ['inv_app', 'movimiento_esperado', 'retencionTasa', 'INSERT'],
    ['inv_app', 'movimiento_esperado', 'retencionDividendoId', 'INSERT'],
    ['inv_app', 'movimiento_esperado', 'trmValor', 'INSERT'],
    ['inv_app', 'movimiento_esperado', 'trmDesde', 'INSERT'],
    ['inv_app', 'movimiento_esperado', 'provisional', 'INSERT'],
    ['inv_app', 'movimiento_esperado', 'parametrosVersionId', 'INSERT'],
    ['inv_app', 'movimiento_esperado', 'calculoVersion', 'INSERT'],
    ['inv_app', 'movimiento_esperado', 'reemplazadoEn', 'UPDATE'],
    -- inv_precios
    ['inv_precios', 'instrumento', 'id', 'SELECT'],
    ['inv_precios', 'instrumento', 'tipo', 'SELECT'],
    ['inv_precios', 'instrumento', 'nemotecnico', 'SELECT'],
    ['inv_precios', 'instrumento', 'activo', 'SELECT'],
    ['inv_precios', 'instrumento', 'codigoFic', 'SELECT'],
    ['inv_precios', 'lote', 'instrumentoId', 'SELECT'],
    ['inv_precios', 'simbolo_precio', 'id', 'SELECT'],
    ['inv_precios', 'simbolo_precio', 'instrumentoId', 'SELECT'],
    ['inv_precios', 'simbolo_precio', 'proveedor', 'SELECT'],
    ['inv_precios', 'simbolo_precio', 'simbolo', 'SELECT'],
    ['inv_precios', 'simbolo_precio', 'vigenteDesde', 'SELECT'],
    ['inv_precios', 'simbolo_precio', 'vigenteHasta', 'SELECT'],
    ['inv_precios', 'calendario_bvc', 'dia', 'SELECT'],
    ['inv_precios', 'calendario_bvc', 'esHabil', 'SELECT'],
    ['inv_precios', 'certificacion', 'id', 'SELECT'],
    ['inv_precios', 'certificacion', 'fechaCorte', 'SELECT'],
    ['inv_precios', 'certificacion', 'retiradaEn', 'SELECT'],
    ['inv_precios', 'certificacion_posicion', 'certificacionId', 'SELECT'],
    ['inv_precios', 'certificacion_posicion', 'instrumentoId', 'SELECT'],
    ['inv_precios', 'certificacion_posicion', 'precioValoracion', 'SELECT'],
    ['inv_precios', 'precio_cierre', 'id', 'SELECT'],
    ['inv_precios', 'precio_cierre', 'instrumentoId', 'SELECT'],
    ['inv_precios', 'precio_cierre', 'fecha', 'SELECT'],
    ['inv_precios', 'precio_cierre', 'precio', 'SELECT'],
    ['inv_precios', 'precio_cierre', 'fuente', 'SELECT'],
    ['inv_precios', 'precio_cierre', 'estado', 'SELECT'],
    ['inv_precios', 'precio_cierre', 'fuenteReferencia', 'SELECT'],
    ['inv_precios', 'precio_cierre', 'precioReferencia', 'SELECT'],
    ['inv_precios', 'precio_cierre', 'desviacionPct', 'SELECT'],
    ['inv_precios', 'precio_cierre', 'traidoEn', 'SELECT'],
    ['inv_precios', 'precio_cierre', 'reemplazadoEn', 'SELECT'],
    ['inv_precios', 'precio_cierre', 'moneda', 'SELECT'],
    ['inv_precios', 'precio_cierre', 'id', 'INSERT'],
    ['inv_precios', 'precio_cierre', 'instrumentoId', 'INSERT'],
    ['inv_precios', 'precio_cierre', 'fecha', 'INSERT'],
    ['inv_precios', 'precio_cierre', 'precio', 'INSERT'],
    ['inv_precios', 'precio_cierre', 'fuente', 'INSERT'],
    ['inv_precios', 'precio_cierre', 'estado', 'INSERT'],
    ['inv_precios', 'precio_cierre', 'fuenteReferencia', 'INSERT'],
    ['inv_precios', 'precio_cierre', 'precioReferencia', 'INSERT'],
    ['inv_precios', 'precio_cierre', 'desviacionPct', 'INSERT'],
    ['inv_precios', 'precio_cierre', 'traidoEn', 'INSERT'],
    ['inv_precios', 'precio_cierre', 'moneda', 'INSERT'],
    ['inv_precios', 'precio_cierre', 'reemplazadoEn', 'UPDATE'],
    ['inv_precios', 'valor_unidad_fondo', 'id', 'SELECT'],
    ['inv_precios', 'valor_unidad_fondo', 'fondoId', 'SELECT'],
    ['inv_precios', 'valor_unidad_fondo', 'fechaValor', 'SELECT'],
    ['inv_precios', 'valor_unidad_fondo', 'valorUnidad', 'SELECT'],
    ['inv_precios', 'valor_unidad_fondo', 'valorFondo', 'SELECT'],
    ['inv_precios', 'valor_unidad_fondo', 'reemplazadoEn', 'SELECT'],
    ['inv_precios', 'valor_unidad_fondo', 'id', 'INSERT'],
    ['inv_precios', 'valor_unidad_fondo', 'fondoId', 'INSERT'],
    ['inv_precios', 'valor_unidad_fondo', 'fechaValor', 'INSERT'],
    ['inv_precios', 'valor_unidad_fondo', 'valorUnidad', 'INSERT'],
    ['inv_precios', 'valor_unidad_fondo', 'valorFondo', 'INSERT'],
    ['inv_precios', 'valor_unidad_fondo', 'fuente', 'INSERT'],
    ['inv_precios', 'valor_unidad_fondo', 'traidoEn', 'INSERT'],
    ['inv_precios', 'valor_unidad_fondo', 'reemplazadoEn', 'UPDATE'],
    ['inv_precios', 'plan_version', 'id', 'SELECT'],
    ['inv_precios', 'plan_version', 'version', 'SELECT'],
    ['inv_precios', 'plan_version', 'vigenteDesde', 'SELECT'],
    ['inv_precios', 'regla_plan', 'id', 'SELECT'],
    ['inv_precios', 'regla_plan', 'planVersionId', 'SELECT'],
    ['inv_precios', 'regla_plan', 'instrumentoId', 'SELECT'],
    ['inv_precios', 'precio_intradia', 'id', 'SELECT'],
    ['inv_precios', 'precio_intradia', 'instrumentoId', 'SELECT'],
    ['inv_precios', 'precio_intradia', 'instante', 'SELECT'],
    ['inv_precios', 'precio_intradia', 'precio', 'SELECT'],
    ['inv_precios', 'precio_intradia', 'fuente', 'SELECT'],
    ['inv_precios', 'precio_intradia', 'conRetraso', 'SELECT'],
    ['inv_precios', 'precio_intradia', 'traidoEn', 'SELECT'],
    ['inv_precios', 'precio_intradia', 'id', 'INSERT'],
    ['inv_precios', 'precio_intradia', 'instrumentoId', 'INSERT'],
    ['inv_precios', 'precio_intradia', 'instante', 'INSERT'],
    ['inv_precios', 'precio_intradia', 'precio', 'INSERT'],
    ['inv_precios', 'precio_intradia', 'fuente', 'INSERT'],
    ['inv_precios', 'precio_intradia', 'conRetraso', 'INSERT'],
    ['inv_precios', 'precio_intradia', '', 'DELETE'],
    ['inv_precios', 'precio_negocio', 'id', 'SELECT'],
    ['inv_precios', 'precio_negocio', 'instrumentoId', 'SELECT'],
    ['inv_precios', 'precio_negocio', 'instante', 'SELECT'],
    ['inv_precios', 'precio_negocio', 'precio', 'SELECT'],
    ['inv_precios', 'precio_negocio', 'fuente', 'SELECT'],
    ['inv_precios', 'precio_negocio', 'traidoEn', 'SELECT'],
    ['inv_precios', 'precio_negocio', 'id', 'INSERT'],
    ['inv_precios', 'precio_negocio', 'instrumentoId', 'INSERT'],
    ['inv_precios', 'precio_negocio', 'instante', 'INSERT'],
    ['inv_precios', 'precio_negocio', 'precio', 'INSERT'],
    ['inv_precios', 'precio_negocio', 'fuente', 'INSERT'],
    ['inv_precios', 'precio_negocio', '', 'DELETE'],
    ['inv_precios', 'correccion_precio_intradia', 'id', 'SELECT'],
    ['inv_precios', 'correccion_precio_intradia', 'precioIntradiaId', 'SELECT'],
    ['inv_precios', 'correccion_precio_intradia', 'instante', 'SELECT'],
    ['inv_precios', 'correccion_precio_intradia', 'secuencia', 'SELECT'],
    ['inv_precios', 'correccion_precio_intradia', 'precioAnterior', 'SELECT'],
    ['inv_precios', 'correccion_precio_intradia', 'precio', 'SELECT'],
    ['inv_precios', 'correccion_precio_intradia', 'fuente', 'SELECT'],
    ['inv_precios', 'correccion_precio_intradia', 'observadaEn', 'SELECT'],
    ['inv_precios', 'correccion_precio_intradia', 'id', 'INSERT'],
    ['inv_precios', 'correccion_precio_intradia', 'precioIntradiaId', 'INSERT'],
    ['inv_precios', 'correccion_precio_intradia', 'instante', 'INSERT'],
    ['inv_precios', 'correccion_precio_intradia', 'secuencia', 'INSERT'],
    ['inv_precios', 'correccion_precio_intradia', 'precioAnterior', 'INSERT'],
    ['inv_precios', 'correccion_precio_intradia', 'precio', 'INSERT'],
    ['inv_precios', 'correccion_precio_intradia', 'fuente', 'INSERT'],
    ['inv_precios', 'correccion_precio_intradia', '', 'DELETE'],
    ['inv_precios', 'dividendo_yahoo', 'id', 'SELECT'],
    ['inv_precios', 'dividendo_yahoo', 'instrumentoId', 'SELECT'],
    ['inv_precios', 'dividendo_yahoo', 'instante', 'SELECT'],
    ['inv_precios', 'dividendo_yahoo', 'valor', 'SELECT'],
    ['inv_precios', 'dividendo_yahoo', 'fuente', 'SELECT'],
    ['inv_precios', 'dividendo_yahoo', 'traidoEn', 'SELECT'],
    ['inv_precios', 'dividendo_yahoo', 'id', 'INSERT'],
    ['inv_precios', 'dividendo_yahoo', 'instrumentoId', 'INSERT'],
    ['inv_precios', 'dividendo_yahoo', 'instante', 'INSERT'],
    ['inv_precios', 'dividendo_yahoo', 'valor', 'INSERT'],
    ['inv_precios', 'dividendo_yahoo', 'fuente', 'INSERT'],
    ['inv_precios', 'valor_serie_oficial', 'id', 'SELECT'],
    ['inv_precios', 'valor_serie_oficial', 'serie', 'SELECT'],
    ['inv_precios', 'valor_serie_oficial', 'desde', 'SELECT'],
    ['inv_precios', 'valor_serie_oficial', 'hasta', 'SELECT'],
    ['inv_precios', 'valor_serie_oficial', 'valor', 'SELECT'],
    ['inv_precios', 'valor_serie_oficial', 'fuente', 'SELECT'],
    ['inv_precios', 'valor_serie_oficial', 'traidoEn', 'SELECT'],
    ['inv_precios', 'valor_serie_oficial', 'reemplazadoEn', 'SELECT'],
    ['inv_precios', 'valor_serie_oficial', 'id', 'INSERT'],
    ['inv_precios', 'valor_serie_oficial', 'serie', 'INSERT'],
    ['inv_precios', 'valor_serie_oficial', 'desde', 'INSERT'],
    ['inv_precios', 'valor_serie_oficial', 'hasta', 'INSERT'],
    ['inv_precios', 'valor_serie_oficial', 'valor', 'INSERT'],
    ['inv_precios', 'valor_serie_oficial', 'fuente', 'INSERT'],
    ['inv_precios', 'valor_serie_oficial', 'traidoEn', 'INSERT'],
    ['inv_precios', 'valor_serie_oficial', 'reemplazadoEn', 'UPDATE'],
    -- inv_ia
    ['inv_ia', 'asignacion_venta', 'id', 'SELECT'],
    ['inv_ia', 'asignacion_venta', 'ordenVentaId', 'SELECT'],
    ['inv_ia', 'asignacion_venta', 'loteId', 'SELECT'],
    ['inv_ia', 'asignacion_venta', 'cantidad', 'SELECT'],
    ['inv_ia', 'asignacion_venta', 'costoBase', 'SELECT'],
    ['inv_ia', 'calendario_bvc', 'dia', 'SELECT'],
    ['inv_ia', 'calendario_bvc', 'esHabil', 'SELECT'],
    ['inv_ia', 'carga_archivo', 'tipoFuente', 'SELECT'],
    ['inv_ia', 'carga_archivo', 'estado', 'SELECT'],
    ['inv_ia', 'carga_archivo', 'cargadoEn', 'SELECT'],
    ['inv_ia', 'carga_archivo', 'revertidaEn', 'SELECT'],
    ['inv_ia', 'certificacion', 'id', 'SELECT'],
    ['inv_ia', 'certificacion', 'fechaCorte', 'SELECT'],
    ['inv_ia', 'certificacion', 'retiradaEn', 'SELECT'],
    ['inv_ia', 'conciliacion', 'id', 'SELECT'],
    ['inv_ia', 'conciliacion', 'certificacionId', 'SELECT'],
    ['inv_ia', 'conciliacion', 'fechaCorte', 'SELECT'],
    ['inv_ia', 'conciliacion', 'calculadaEn', 'SELECT'],
    ['inv_ia', 'conciliacion', 'resultado', 'SELECT'],
    ['inv_ia', 'config_ia', 'id', 'SELECT'],
    ['inv_ia', 'config_ia', 'version', 'SELECT'],
    ['inv_ia', 'config_ia', 'modo', 'SELECT'],
    ['inv_ia', 'config_ia', 'ollamaHost', 'SELECT'],
    ['inv_ia', 'config_ia', 'ollamaPuerto', 'SELECT'],
    ['inv_ia', 'config_ia', 'temperaturaLocal', 'SELECT'],
    ['inv_ia', 'config_ia', 'tareas', 'SELECT'],
    ['inv_ia', 'config_ia', 'modeloNube', 'SELECT'],
    ['inv_ia', 'config_ia', 'topeMensualUsd', 'SELECT'],
    ['inv_ia', 'config_ia', 'horaResumen', 'SELECT'],
    ['inv_ia', 'config_ia', 'limiteSegundos', 'SELECT'],
    ['inv_ia', 'config_ia', 'analisisDemanda', 'SELECT'],
    ['inv_ia', 'config_ia', 'esfuerzoNube', 'SELECT'],
    ['inv_ia', 'config_ia', 'creadaEn', 'SELECT'],
    ['inv_ia', 'dividendo', 'id', 'SELECT'],
    ['inv_ia', 'dividendo', 'instrumentoId', 'SELECT'],
    ['inv_ia', 'dividendo', 'tipo', 'SELECT'],
    ['inv_ia', 'dividendo', 'fechaPago', 'SELECT'],
    ['inv_ia', 'dividendo', 'montoNeto', 'SELECT'],
    ['inv_ia', 'dividendo', 'decretadoId', 'SELECT'],
    ['inv_ia', 'dividendo_decretado', 'id', 'SELECT'],
    ['inv_ia', 'dividendo_decretado', 'instrumentoId', 'SELECT'],
    ['inv_ia', 'dividendo_decretado', 'tipo', 'SELECT'],
    ['inv_ia', 'dividendo_decretado', 'cuota', 'SELECT'],
    ['inv_ia', 'dividendo_decretado', 'valorPorAccion', 'SELECT'],
    ['inv_ia', 'dividendo_decretado', 'moneda', 'SELECT'],
    ['inv_ia', 'dividendo_decretado', 'fechaAnuncio', 'SELECT'],
    ['inv_ia', 'dividendo_decretado', 'fechaEx', 'SELECT'],
    ['inv_ia', 'dividendo_decretado', 'fechaPago', 'SELECT'],
    ['inv_ia', 'dividendo_decretado', 'referenciaOficial', 'SELECT'],
    ['inv_ia', 'dividendo_decretado', 'version', 'SELECT'],
    ['inv_ia', 'dividendo_decretado', 'anulada', 'SELECT'],
    ['inv_ia', 'dividendo_decretado', 'reemplazadoEn', 'SELECT'],
    ['inv_ia', 'evento_corporativo', 'id', 'SELECT'],
    ['inv_ia', 'evento_corporativo', 'tipo', 'SELECT'],
    ['inv_ia', 'evento_corporativo', 'fecha', 'SELECT'],
    ['inv_ia', 'evento_corporativo', 'origenId', 'SELECT'],
    ['inv_ia', 'evento_corporativo', 'destinoId', 'SELECT'],
    ['inv_ia', 'evento_corporativo', 'razon', 'SELECT'],
    ['inv_ia', 'instrumento', 'id', 'SELECT'],
    ['inv_ia', 'instrumento', 'tipo', 'SELECT'],
    ['inv_ia', 'instrumento', 'nemotecnico', 'SELECT'],
    ['inv_ia', 'instrumento', 'nombre', 'SELECT'],
    ['inv_ia', 'lote', 'id', 'SELECT'],
    ['inv_ia', 'lote', 'instrumentoId', 'SELECT'],
    ['inv_ia', 'lote', 'fechaCompra', 'SELECT'],
    ['inv_ia', 'lote', 'cantidad', 'SELECT'],
    ['inv_ia', 'lote', 'costoTotal', 'SELECT'],
    ['inv_ia', 'lote', 'ordenId', 'SELECT'],
    ['inv_ia', 'lote', 'origen', 'SELECT'],
    ['inv_ia', 'movimiento_fondo', 'id', 'SELECT'],
    ['inv_ia', 'movimiento_fondo', 'fondoId', 'SELECT'],
    ['inv_ia', 'movimiento_fondo', 'fecha', 'SELECT'],
    ['inv_ia', 'movimiento_fondo', 'unidades', 'SELECT'],
    ['inv_ia', 'movimiento_fondo', 'tipo', 'SELECT'],
    ['inv_ia', 'orden', 'id', 'SELECT'],
    ['inv_ia', 'orden', 'instrumentoId', 'SELECT'],
    ['inv_ia', 'orden', 'lado', 'SELECT'],
    ['inv_ia', 'orden', 'estado', 'SELECT'],
    ['inv_ia', 'orden', 'fechaOperacion', 'SELECT'],
    ['inv_ia', 'orden', 'cantidadCompletada', 'SELECT'],
    ['inv_ia', 'orden', 'totalInvertido', 'SELECT'],
    ['inv_ia', 'orden', 'totalEstimado', 'SELECT'],
    ['inv_ia', 'orden', 'comision', 'SELECT'],
    ['inv_ia', 'plan_version', 'id', 'SELECT'],
    ['inv_ia', 'plan_version', 'version', 'SELECT'],
    ['inv_ia', 'plan_version', 'vigenteDesde', 'SELECT'],
    ['inv_ia', 'plan_version', 'creadaEn', 'SELECT'],
    ['inv_ia', 'precio_cierre', 'id', 'SELECT'],
    ['inv_ia', 'precio_cierre', 'instrumentoId', 'SELECT'],
    ['inv_ia', 'precio_cierre', 'fecha', 'SELECT'],
    ['inv_ia', 'precio_cierre', 'precio', 'SELECT'],
    ['inv_ia', 'precio_cierre', 'fuente', 'SELECT'],
    ['inv_ia', 'precio_cierre', 'estado', 'SELECT'],
    ['inv_ia', 'precio_cierre', 'traidoEn', 'SELECT'],
    ['inv_ia', 'precio_cierre', 'reemplazadoEn', 'SELECT'],
    ['inv_ia', 'precio_intradia', 'id', 'SELECT'],
    ['inv_ia', 'precio_intradia', 'instrumentoId', 'SELECT'],
    ['inv_ia', 'precio_intradia', 'instante', 'SELECT'],
    ['inv_ia', 'precio_intradia', 'precio', 'SELECT'],
    ['inv_ia', 'precio_intradia', 'fuente', 'SELECT'],
    ['inv_ia', 'precio_intradia', 'conRetraso', 'SELECT'],
    ['inv_ia', 'precio_intradia', 'traidoEn', 'SELECT'],
    ['inv_ia', 'regla_plan', 'id', 'SELECT'],
    ['inv_ia', 'regla_plan', 'planVersionId', 'SELECT'],
    ['inv_ia', 'regla_plan', 'instrumentoId', 'SELECT'],
    ['inv_ia', 'regla_plan', 'condicion', 'SELECT'],
    ['inv_ia', 'regla_plan', 'nivel', 'SELECT'],
    ['inv_ia', 'regla_plan', 'plazoHasta', 'SELECT'],
    ['inv_ia', 'resumen_ia', 'id', 'SELECT'],
    ['inv_ia', 'resumen_ia', 'tipo', 'SELECT'],
    ['inv_ia', 'resumen_ia', 'fechaNegocio', 'SELECT'],
    ['inv_ia', 'resumen_ia', 'estado', 'SELECT'],
    ['inv_ia', 'resumen_ia', 'puerta', 'SELECT'],
    ['inv_ia', 'resumen_ia', 'hechosHash', 'SELECT'],
    ['inv_ia', 'resumen_ia', 'promptHash', 'SELECT'],
    ['inv_ia', 'resumen_ia', 'modeloDigest', 'SELECT'],
    ['inv_ia', 'resumen_ia', 'tokensEntrada', 'SELECT'],
    ['inv_ia', 'resumen_ia', 'tokensSalida', 'SELECT'],
    ['inv_ia', 'resumen_ia', 'generadoEn', 'SELECT'],
    ['inv_ia', 'resumen_ia', 'id', 'INSERT'],
    ['inv_ia', 'resumen_ia', 'tipo', 'INSERT'],
    ['inv_ia', 'resumen_ia', 'fechaNegocio', 'INSERT'],
    ['inv_ia', 'resumen_ia', 'estado', 'INSERT'],
    ['inv_ia', 'resumen_ia', 'puerta', 'INSERT'],
    ['inv_ia', 'resumen_ia', 'texto', 'INSERT'],
    ['inv_ia', 'resumen_ia', 'salidaModelo', 'INSERT'],
    ['inv_ia', 'resumen_ia', 'hechos', 'INSERT'],
    ['inv_ia', 'resumen_ia', 'hechosHash', 'INSERT'],
    ['inv_ia', 'resumen_ia', 'hechosVersion', 'INSERT'],
    ['inv_ia', 'resumen_ia', 'modelo', 'INSERT'],
    ['inv_ia', 'resumen_ia', 'modeloDigest', 'INSERT'],
    ['inv_ia', 'resumen_ia', 'opciones', 'INSERT'],
    ['inv_ia', 'resumen_ia', 'promptVersion', 'INSERT'],
    ['inv_ia', 'resumen_ia', 'promptHash', 'INSERT'],
    ['inv_ia', 'resumen_ia', 'validadorVersion', 'INSERT'],
    ['inv_ia', 'resumen_ia', 'motivos', 'INSERT'],
    ['inv_ia', 'resumen_ia', 'latenciaMs', 'INSERT'],
    ['inv_ia', 'resumen_ia', 'tokensEntrada', 'INSERT'],
    ['inv_ia', 'resumen_ia', 'tokensSalida', 'INSERT'],
    ['inv_ia', 'valor_serie_oficial', 'id', 'SELECT'],
    ['inv_ia', 'valor_serie_oficial', 'serie', 'SELECT'],
    ['inv_ia', 'valor_serie_oficial', 'desde', 'SELECT'],
    ['inv_ia', 'valor_serie_oficial', 'hasta', 'SELECT'],
    ['inv_ia', 'valor_serie_oficial', 'valor', 'SELECT'],
    ['inv_ia', 'valor_serie_oficial', 'fuente', 'SELECT'],
    ['inv_ia', 'valor_serie_oficial', 'traidoEn', 'SELECT'],
    ['inv_ia', 'valor_serie_oficial', 'reemplazadoEn', 'SELECT'],
    ['inv_ia', 'valor_unidad_fondo', 'id', 'SELECT'],
    ['inv_ia', 'valor_unidad_fondo', 'fondoId', 'SELECT'],
    ['inv_ia', 'valor_unidad_fondo', 'fechaValor', 'SELECT'],
    ['inv_ia', 'valor_unidad_fondo', 'valorUnidad', 'SELECT'],
    ['inv_ia', 'valor_unidad_fondo', 'reemplazadoEn', 'SELECT'],
    -- inv_alertas
    ['inv_alertas', 'alerta', 'id', 'SELECT'],
    ['inv_alertas', 'alerta', 'id', 'INSERT'],
    ['inv_alertas', 'alerta', 'dia', 'INSERT'],
    ['inv_alertas', 'alerta', 'tipo', 'INSERT'],
    ['inv_alertas', 'alerta', 'instrumentoId', 'INSERT'],
    ['inv_alertas', 'alerta', 'reglaId', 'INSERT'],
    ['inv_alertas', 'alerta', 'decretoId', 'INSERT'],
    ['inv_alertas', 'alerta', 'sentido', 'INSERT'],
    ['inv_alertas', 'alerta', 'base', 'INSERT'],
    ['inv_alertas', 'alerta', 'precio', 'INSERT'],
    ['inv_alertas', 'alerta', 'referencia', 'INSERT'],
    ['inv_alertas', 'alerta', 'variacionPct', 'INSERT'],
    ['inv_alertas', 'alerta', 'umbral', 'INSERT'],
    ['inv_alertas', 'alerta', 'instanteDato', 'INSERT'],
    ['inv_alertas', 'alerta', 'traidoEn', 'INSERT'],
    ['inv_alertas', 'alerta', 'fuente', 'INSERT'],
    ['inv_alertas', 'alerta', 'conRetraso', 'INSERT'],
    ['inv_alertas', 'alerta', 'minutosDeEdad', 'INSERT'],
    ['inv_alertas', 'alerta', 'esFechaEx', 'INSERT'],
    ['inv_alertas', 'alerta', 'umbralVersionId', 'INSERT'],
    ['inv_alertas', 'alerta', 'motorVersion', 'INSERT'],
    ['inv_alertas', 'calendario_bvc', 'dia', 'SELECT'],
    ['inv_alertas', 'calendario_bvc', 'esHabil', 'SELECT'],
    ['inv_alertas', 'dividendo_decretado', 'id', 'SELECT'],
    ['inv_alertas', 'dividendo_decretado', 'instrumentoId', 'SELECT'],
    ['inv_alertas', 'dividendo_decretado', 'fechaEx', 'SELECT'],
    ['inv_alertas', 'dividendo_decretado', 'fechaPago', 'SELECT'],
    ['inv_alertas', 'dividendo_decretado', 'anulada', 'SELECT'],
    ['inv_alertas', 'dividendo_decretado', 'reemplazadoEn', 'SELECT'],
    ['inv_alertas', 'instrumento', 'id', 'SELECT'],
    ['inv_alertas', 'instrumento', 'tipo', 'SELECT'],
    ['inv_alertas', 'instrumento', 'nemotecnico', 'SELECT'],
    ['inv_alertas', 'instrumento', 'activo', 'SELECT'],
    ['inv_alertas', 'lote', 'instrumentoId', 'SELECT'],
    ['inv_alertas', 'lote', 'origen', 'SELECT'],
    ['inv_alertas', 'lote', 'cantidad', 'SELECT'],
    ['inv_alertas', 'lote', 'fechaCompra', 'SELECT'],
    ['inv_alertas', 'orden', 'instrumentoId', 'SELECT'],
    ['inv_alertas', 'orden', 'lado', 'SELECT'],
    ['inv_alertas', 'orden', 'estado', 'SELECT'],
    ['inv_alertas', 'orden', 'fechaOperacion', 'SELECT'],
    ['inv_alertas', 'orden', 'cantidadCompletada', 'SELECT'],
    ['inv_alertas', 'plan_version', 'id', 'SELECT'],
    ['inv_alertas', 'plan_version', 'version', 'SELECT'],
    ['inv_alertas', 'plan_version', 'vigenteDesde', 'SELECT'],
    ['inv_alertas', 'precio_cierre', 'id', 'SELECT'],
    ['inv_alertas', 'precio_cierre', 'instrumentoId', 'SELECT'],
    ['inv_alertas', 'precio_cierre', 'fecha', 'SELECT'],
    ['inv_alertas', 'precio_cierre', 'precio', 'SELECT'],
    ['inv_alertas', 'precio_cierre', 'fuente', 'SELECT'],
    ['inv_alertas', 'precio_cierre', 'traidoEn', 'SELECT'],
    ['inv_alertas', 'precio_cierre', 'reemplazadoEn', 'SELECT'],
    ['inv_alertas', 'precio_intradia', 'id', 'SELECT'],
    ['inv_alertas', 'precio_intradia', 'instrumentoId', 'SELECT'],
    ['inv_alertas', 'precio_intradia', 'instante', 'SELECT'],
    ['inv_alertas', 'precio_intradia', 'precio', 'SELECT'],
    ['inv_alertas', 'precio_intradia', 'fuente', 'SELECT'],
    ['inv_alertas', 'precio_intradia', 'conRetraso', 'SELECT'],
    ['inv_alertas', 'precio_intradia', 'traidoEn', 'SELECT'],
    ['inv_alertas', 'correccion_precio_intradia', 'precioIntradiaId', 'SELECT'],
    ['inv_alertas', 'correccion_precio_intradia', 'secuencia', 'SELECT'],
    ['inv_alertas', 'correccion_precio_intradia', 'precio', 'SELECT'],
    ['inv_alertas', 'precio_negocio', 'instrumentoId', 'SELECT'],
    ['inv_alertas', 'precio_negocio', 'instante', 'SELECT'],
    ['inv_alertas', 'precio_negocio', 'precio', 'SELECT'],
    ['inv_alertas', 'precio_negocio', 'fuente', 'SELECT'],
    ['inv_alertas', 'precio_negocio', 'traidoEn', 'SELECT'],
    ['inv_alertas', 'regla_plan', 'id', 'SELECT'],
    ['inv_alertas', 'regla_plan', 'planVersionId', 'SELECT'],
    ['inv_alertas', 'regla_plan', 'instrumentoId', 'SELECT'],
    ['inv_alertas', 'regla_plan', 'condicion', 'SELECT'],
    ['inv_alertas', 'regla_plan', 'nivel', 'SELECT'],
    ['inv_alertas', 'umbral_version', 'id', 'SELECT'],
    ['inv_alertas', 'umbral_version', 'version', 'SELECT'],
    ['inv_alertas', 'umbral_version', 'alertaCercaPct', 'SELECT'],
    ['inv_alertas', 'umbral_version', 'alertaCercaActiva', 'SELECT'],
    ['inv_alertas', 'umbral_version', 'alertaNivelCruzadoActiva', 'SELECT'],
    ['inv_alertas', 'umbral_version', 'alertaMovimientoPct', 'SELECT'],
    ['inv_alertas', 'umbral_version', 'alertaMovimientoActiva', 'SELECT'],
    ['inv_alertas', 'umbral_version', 'alertaCaidaPct', 'SELECT'],
    ['inv_alertas', 'umbral_version', 'alertaCaidaActiva', 'SELECT'],
    ['inv_alertas', 'umbral_version', 'alertaDatoViejoMin', 'SELECT'],
    ['inv_alertas', 'umbral_version', 'alertaDatoViejoActiva', 'SELECT'],
    ['inv_alertas', 'umbral_version', 'alertaExDiasHabiles', 'SELECT'],
    ['inv_alertas', 'umbral_version', 'alertaExActiva', 'SELECT'],
    ['inv_alertas', 'umbral_version', 'creadaEn', 'SELECT'],
    -- inv_lectura
    ['inv_lectura', 'simulacion_guardada', '', 'SELECT'],
    -- esquema public: crear-roles-prod.sql (inv_app) y crear-roles-prod.sh (los demás); el dueño inv_dueno no lleva fila
    ['inv_app', '*esquema', '', 'USAGE'],
    ['inv_precios', '*esquema', '', 'USAGE'],
    ['inv_ia', '*esquema', '', 'USAGE'],
    ['inv_alertas', '*esquema', '', 'USAGE'],
    ['inv_lectura', '*esquema', '', 'USAGE'],
    -- inv_respaldo: crear-roles-prod.sh (GRANT SELECT ON ALL TABLES / ON ALL SEQUENCES y USAGE del esquema; SELECT de secuencia, no USAGE)
    ['inv_respaldo', '*tablas', '', 'SELECT'],
    ['inv_respaldo', '*secuencias', '', 'SELECT'],
    ['inv_respaldo', '*esquema', '', 'USAGE'],
    -- la base actual: crear-roles-prod.sql (inv_app) y crear-roles-prod.sh (los demás que se conectan); inv_lectura no se conecta (SET ROLE) y el dueño no lleva fila
    ['inv_app', '*base', '', 'CONNECT'],
    ['inv_precios', '*base', '', 'CONNECT'],
    ['inv_ia', '*base', '', 'CONNECT'],
    ['inv_alertas', '*base', '', 'CONNECT'],
    ['inv_respaldo', '*base', '', 'CONNECT']
  ];
  esperados text[] := '{}';
  actuales text[] := '{}';
  sobran text[] := '{}';
  faltan text[] := '{}';
  fila text[];
  r record;
  x text;
  k text;
  firmas_args text[];
  firmas_texto text;
  n_roles int;
BEGIN
  FOREACH x IN ARRAY roles_obligatorios LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = x) THEN
      faltan := pg_catalog.array_append(faltan, pg_catalog.format('falta rol obligatorio %s', x));
    END IF;
  END LOOP;

  -- Lo esperado, expandido a una clave por privilegio: «rol PRIVILEGIO en objeto», «rol PRIVILEGIO (columna) en objeto» o «rol PRIVILEGIO en esquema public».
  -- Las filas de un rol que no existe se saltan (si era obligatorio, ya quedó en «faltan»).
  FOREACH fila SLICE 1 IN ARRAY esperada LOOP
    CONTINUE WHEN NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = fila[1]);
    IF fila[2] = '*tablas' THEN
      FOR x IN
        SELECT c.relname::text FROM pg_catalog.pg_class c
        WHERE c.relnamespace = 'public'::pg_catalog.regnamespace AND c.relkind IN ('r', 'p', 'v', 'm', 'f')
          AND NOT (fila[1] = ANY (roles_sin_select_migraciones) AND c.relname = '_prisma_migrations')
        ORDER BY c.relname
      LOOP
        esperados := pg_catalog.array_append(esperados, pg_catalog.format('%s %s en %s', fila[1], fila[4], x));
      END LOOP;
    ELSIF fila[2] = '*secuencias' THEN
      FOR x IN
        SELECT c.relname::text FROM pg_catalog.pg_class c
        WHERE c.relnamespace = 'public'::pg_catalog.regnamespace AND c.relkind = 'S'
        ORDER BY c.relname
      LOOP
        esperados := pg_catalog.array_append(esperados, pg_catalog.format('%s %s en %s', fila[1], fila[4], x));
      END LOOP;
    ELSIF fila[2] = '*esquema' THEN
      esperados := pg_catalog.array_append(esperados, pg_catalog.format('%s %s en esquema public', fila[1], fila[4]));
    ELSIF fila[2] = '*base' THEN
      esperados := pg_catalog.array_append(esperados, pg_catalog.format('%s %s en la base', fila[1], fila[4]));
    ELSIF fila[3] = '' THEN
      esperados := pg_catalog.array_append(esperados, pg_catalog.format('%s %s en %s', fila[1], fila[4], fila[2]));
    ELSE
      esperados := pg_catalog.array_append(esperados, pg_catalog.format('%s %s (%s) en %s', fila[1], fila[4], pg_catalog.quote_ident(fila[3]), fila[2]));
    END IF;
  END LOOP;

  -- Lo que hay de verdad: relaciones y secuencias de public, sus columnas, el esquema public y la base actual (su datacl; el ACL nulo es el de omisión). La fila del dueño consigo mismo se excluye solo si el dueño es
  -- inv_dueno (si no, sus privilegios salen como de más, junto con el aviso del dueño).
  FOR r IN
    SELECT c.relname::text AS objeto, ''::text AS columna,
           CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_catalog.pg_get_userbyid(a.grantee) END AS grantee,
           pg_catalog.pg_get_userbyid(a.grantor) AS otorgante,
           a.privilege_type::text AS priv, a.is_grantable AS delegable,
           (a.grantee = c.relowner AND a.grantor = c.relowner AND pg_catalog.pg_get_userbyid(c.relowner) = 'inv_dueno') AS del_dueno
    FROM pg_catalog.pg_class c CROSS JOIN LATERAL pg_catalog.aclexplode(c.relacl) a
    WHERE c.relnamespace = 'public'::pg_catalog.regnamespace AND c.relkind IN ('r', 'p', 'v', 'm', 'f', 'S')
    UNION ALL
    SELECT c.relname::text, t.attname::text,
           CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_catalog.pg_get_userbyid(a.grantee) END,
           pg_catalog.pg_get_userbyid(a.grantor),
           a.privilege_type::text, a.is_grantable,
           (a.grantee = c.relowner AND a.grantor = c.relowner AND pg_catalog.pg_get_userbyid(c.relowner) = 'inv_dueno')
    FROM pg_catalog.pg_attribute t JOIN pg_catalog.pg_class c ON c.oid = t.attrelid
         CROSS JOIN LATERAL pg_catalog.aclexplode(t.attacl) a
    WHERE c.relnamespace = 'public'::pg_catalog.regnamespace AND c.relkind IN ('r', 'p', 'v', 'm', 'f', 'S') AND t.attnum > 0 AND NOT t.attisdropped
    UNION ALL
    SELECT '*esquema'::text, ''::text,
           CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_catalog.pg_get_userbyid(a.grantee) END,
           pg_catalog.pg_get_userbyid(a.grantor),
           a.privilege_type::text, a.is_grantable,
           (a.grantee = n.nspowner AND a.grantor = n.nspowner AND pg_catalog.pg_get_userbyid(n.nspowner) = 'inv_dueno')
    FROM pg_catalog.pg_namespace n CROSS JOIN LATERAL pg_catalog.aclexplode(n.nspacl) a
    WHERE n.nspname = 'public'
    UNION ALL
    SELECT '*base'::text, ''::text,
           CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_catalog.pg_get_userbyid(a.grantee) END,
           pg_catalog.pg_get_userbyid(a.grantor),
           a.privilege_type::text, a.is_grantable,
           (a.grantee = d.datdba AND a.grantor = d.datdba AND pg_catalog.pg_get_userbyid(d.datdba) = 'inv_dueno')
    FROM pg_catalog.pg_database d CROSS JOIN LATERAL pg_catalog.aclexplode(COALESCE(d.datacl, pg_catalog.acldefault('d', d.datdba))) a
    WHERE d.datname = pg_catalog.current_database()
    ORDER BY 1, 2, 3, 5, 4, 6
  LOOP
    CONTINUE WHEN r.del_dueno;
    k := CASE
      WHEN r.objeto = '*esquema' THEN pg_catalog.format('%s %s en esquema public', r.grantee, r.priv)
      WHEN r.objeto = '*base' THEN pg_catalog.format('%s %s en la base', CASE WHEN r.grantee = 'PUBLIC' THEN r.grantee ELSE pg_catalog.quote_ident(r.grantee) END, r.priv)
      WHEN r.columna = '' THEN pg_catalog.format('%s %s en %s', r.grantee, r.priv, r.objeto)
      ELSE pg_catalog.format('%s %s (%s) en %s', r.grantee, r.priv, pg_catalog.quote_ident(r.columna), r.objeto)
    END;
    actuales := pg_catalog.array_append(actuales, k);
    IF NOT k = ANY (esperados) THEN
      sobran := pg_catalog.array_append(sobran, CASE
        WHEN r.grantee <> 'PUBLIC' AND NOT r.grantee = ANY (roles_conocidos) THEN pg_catalog.format('%s (rol desconocido)', k)
        ELSE k
      END);
    END IF;
    IF r.delegable THEN
      sobran := pg_catalog.array_append(sobran, pg_catalog.format('%s con GRANT OPTION', k));
    END IF;
    IF r.otorgante <> 'inv_dueno' THEN
      sobran := pg_catalog.array_append(sobran, pg_catalog.format('%s otorgado por %s (se espera inv_dueno)', k, pg_catalog.quote_ident(r.otorgante)));
    END IF;
  END LOOP;

  FOREACH k IN ARRAY esperados LOOP
    IF NOT k = ANY (actuales) THEN
      faltan := pg_catalog.array_append(faltan, k);
    END IF;
  END LOOP;

  -- El dueño de cada relación y secuencia de public y el del esquema public: inv_dueno (en producción lo es quien migra).
  FOR r IN
    SELECT c.relname::text AS objeto, pg_catalog.pg_get_userbyid(c.relowner) AS dueno
    FROM pg_catalog.pg_class c
    WHERE c.relnamespace = 'public'::pg_catalog.regnamespace AND c.relkind IN ('r', 'p', 'v', 'm', 'f', 'S')
      AND pg_catalog.pg_get_userbyid(c.relowner) <> 'inv_dueno'
    ORDER BY 1
  LOOP
    sobran := pg_catalog.array_append(sobran, pg_catalog.format('dueño de %s: %s (se espera inv_dueno)', r.objeto, r.dueno));
  END LOOP;
  FOR r IN
    SELECT pg_catalog.pg_get_userbyid(n.nspowner) AS dueno FROM pg_catalog.pg_namespace n
    WHERE n.nspname = 'public' AND pg_catalog.pg_get_userbyid(n.nspowner) <> 'inv_dueno'
  LOOP
    sobran := pg_catalog.array_append(sobran, pg_catalog.format('dueño del esquema public: %s (se espera inv_dueno)', r.dueno));
  END LOOP;

  -- El dueño de la base actual: inv_dueno (crear-roles-prod.sql: ALTER DATABASE … OWNER TO).
  FOR r IN
    SELECT pg_catalog.pg_get_userbyid(d.datdba) AS dueno FROM pg_catalog.pg_database d
    WHERE d.datname = pg_catalog.current_database() AND pg_catalog.pg_get_userbyid(d.datdba) <> 'inv_dueno'
  LOOP
    sobran := pg_catalog.array_append(sobran, pg_catalog.format('dueño de la base: %s (se espera inv_dueno)', pg_catalog.quote_ident(r.dueno)));
  END LOOP;

  -- Esquemas: solo public y los del sistema (más los temporales de cada sesión). Cualquier otro, con lo que tenga dentro, es de más.
  FOR r IN
    SELECT n.nspname::text AS esquema FROM pg_catalog.pg_namespace n
    WHERE NOT n.nspname = ANY (esquemas_del_sistema)
      AND NOT pg_catalog.starts_with(n.nspname::text, 'pg_temp_')
      AND NOT pg_catalog.starts_with(n.nspname::text, 'pg_toast_temp_')
    ORDER BY 1
  LOOP
    sobran := pg_catalog.array_append(sobran, pg_catalog.format('esquema ajeno: %s', pg_catalog.quote_ident(r.esquema)));
  END LOOP;

  -- Funciones de public. Las propias (las que no son de una extensión) deben estar en la lista del guardián, ser las únicas con su nombre, ser de inv_dueno y no ser SECURITY DEFINER; las de
  -- extensión (se reconocen por pg_depend, deptype 'e', no por nombre) solo se miran por SECURITY DEFINER: no se las excluye del bucle (N-1). Las sobrecargas se cuentan por nombre
  -- entre las propias, y el aviso sale una sola vez por nombre, en la primera firma (N-2).
  FOR r IN
    SELECT p.proname::text AS nombre,
           pg_catalog.format('%s(%s)', pg_catalog.quote_ident(p.proname), pg_catalog.pg_get_function_identity_arguments(p.oid)) AS funcion,
           pg_catalog.pg_get_function_identity_arguments(p.oid) AS argumentos,
           pg_catalog.pg_get_userbyid(p.proowner) AS dueno,
           p.prosecdef AS definidor,
           EXISTS (SELECT 1 FROM pg_catalog.pg_depend d WHERE d.classid = 'pg_catalog.pg_proc'::pg_catalog.regclass AND d.objid = p.oid AND d.deptype = 'e') AS de_extension
    FROM pg_catalog.pg_proc p
    WHERE p.pronamespace = 'public'::pg_catalog.regnamespace
    ORDER BY 2
  LOOP
    IF r.de_extension THEN
      IF r.definidor THEN
        sobran := pg_catalog.array_append(sobran, pg_catalog.format('función de extensión %s con SECURITY DEFINER', r.funcion));
      END IF;
    ELSE
      IF NOT r.nombre = ANY (funciones_del_arbol) THEN
        sobran := pg_catalog.array_append(sobran, pg_catalog.format('función %s fuera de la lista del guardián del esquema', r.funcion));
      END IF;
      SELECT pg_catalog.array_agg(pg_catalog.pg_get_function_identity_arguments(q.oid) ORDER BY pg_catalog.pg_get_function_identity_arguments(q.oid)),
             pg_catalog.string_agg(pg_catalog.format('%s(%s)', pg_catalog.quote_ident(q.proname), pg_catalog.pg_get_function_identity_arguments(q.oid)), ' | '
                                   ORDER BY pg_catalog.pg_get_function_identity_arguments(q.oid))
        INTO firmas_args, firmas_texto
      FROM pg_catalog.pg_proc q
      WHERE q.pronamespace = 'public'::pg_catalog.regnamespace AND q.proname = r.nombre
        AND NOT EXISTS (SELECT 1 FROM pg_catalog.pg_depend d WHERE d.classid = 'pg_catalog.pg_proc'::pg_catalog.regclass AND d.objid = q.oid AND d.deptype = 'e');
      IF pg_catalog.cardinality(firmas_args) > 1 AND r.argumentos = firmas_args[1] THEN
        sobran := pg_catalog.array_append(sobran, pg_catalog.format('sobrecarga de %s: %s', pg_catalog.quote_ident(r.nombre), firmas_texto));
      END IF;
      IF r.dueno <> 'inv_dueno' THEN
        sobran := pg_catalog.array_append(sobran, pg_catalog.format('dueño de la función %s: %s (se espera inv_dueno)', r.funcion, pg_catalog.quote_ident(r.dueno)));
      END IF;
      IF r.definidor THEN
        sobran := pg_catalog.array_append(sobran, pg_catalog.format('función %s con SECURITY DEFINER', r.funcion));
      END IF;
    END IF;
  END LOOP;

  -- EXECUTE de TODAS las funciones de public (el ACL nulo es el de omisión: PUBLIC y el dueño). Las propias: ni PUBLIC (salvo los disparadores, que no se
  -- pueden llamar a mano), ni otro rol, ni GRANT OPTION, ni otorgado por otro; la fila del dueño inv_dueno consigo mismo no cuenta. Las de extensión:
  -- PUBLIC, su dueño e inv_dueno no cuentan; cualquier otro rol sí.
  FOR r IN
    SELECT pg_catalog.format('%s(%s)', pg_catalog.quote_ident(p.proname), pg_catalog.pg_get_function_identity_arguments(p.oid)) AS funcion,
           CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_catalog.quote_ident(pg_catalog.pg_get_userbyid(a.grantee)) END AS grantee,
           pg_catalog.quote_ident(pg_catalog.pg_get_userbyid(a.grantor)) AS otorgante,
           a.is_grantable AS delegable,
           pg_catalog.quote_ident(pg_catalog.pg_get_userbyid(p.proowner)) AS dueno,
           (p.prorettype = 'pg_catalog.trigger'::pg_catalog.regtype) AS es_disparador,
           EXISTS (SELECT 1 FROM pg_catalog.pg_depend d WHERE d.classid = 'pg_catalog.pg_proc'::pg_catalog.regclass AND d.objid = p.oid AND d.deptype = 'e') AS de_extension,
           (a.grantee = p.proowner AND a.grantor = p.proowner AND pg_catalog.pg_get_userbyid(p.proowner) = 'inv_dueno') AS del_dueno
    FROM pg_catalog.pg_proc p CROSS JOIN LATERAL pg_catalog.aclexplode(COALESCE(p.proacl, pg_catalog.acldefault('f', p.proowner))) a
    WHERE p.pronamespace = 'public'::pg_catalog.regnamespace
    ORDER BY 1, 2, 3
  LOOP
    CONTINUE WHEN r.del_dueno AND NOT r.de_extension;
    CONTINUE WHEN r.de_extension AND (r.grantee = 'PUBLIC' OR r.grantee = r.dueno OR r.grantee = 'inv_dueno');
    CONTINUE WHEN r.grantee = 'PUBLIC' AND r.es_disparador AND NOT r.de_extension AND NOT r.delegable AND r.otorgante = 'inv_dueno';
    k := CASE
      WHEN r.de_extension THEN pg_catalog.format('%s EXECUTE en función de extensión %s', r.grantee, r.funcion)
      ELSE pg_catalog.format('%s EXECUTE en función %s', r.grantee, r.funcion)
    END;
    sobran := pg_catalog.array_append(sobran, k);
    IF r.delegable THEN
      sobran := pg_catalog.array_append(sobran, pg_catalog.format('%s con GRANT OPTION', k));
    END IF;
    -- El otorgante solo se exige en las propias: el de una función de extensión es su dueño, que quien creó la extensión no tiene por qué ser inv_dueno.
    IF r.otorgante <> 'inv_dueno' AND NOT r.de_extension THEN
      sobran := pg_catalog.array_append(sobran, pg_catalog.format('%s otorgado por %s (se espera inv_dueno)', k, r.otorgante));
    END IF;
  END LOOP;

  -- Membresías: todo rol conocido es miembro de nada y nada es miembro de él (conocidos entre sí, de pg_* o de un rol desconocido: cualquier fila de
  -- pg_auth_members que lo toque, con cualquier opción), y cualquier miembro, conocido o no, de pg_read_all_data o de pg_write_all_data.
  FOR r IN
    SELECT pg_catalog.pg_get_userbyid(m.member) AS miembro, pg_catalog.pg_get_userbyid(m.roleid) AS rol
    FROM pg_catalog.pg_auth_members m
    WHERE pg_catalog.pg_get_userbyid(m.roleid) = ANY (roles_de_datos)
       OR pg_catalog.pg_get_userbyid(m.roleid) = ANY (roles_conocidos)
       OR pg_catalog.pg_get_userbyid(m.member) = ANY (roles_conocidos)
    ORDER BY 1, 2
  LOOP
    sobran := pg_catalog.array_append(sobran, pg_catalog.format('%s miembro de %s', r.miembro, r.rol));
  END LOOP;

  -- Atributos de los roles conocidos (pg_roles; la clave no se lee): nada de superusuario, de saltarse RLS, de crear roles o bases, ni de replicación;
  -- y el LOGIN que declaran roles_con_login y roles_sin_login.
  FOR r IN
    SELECT ro.rolname::text AS rol, v.atributo
    FROM pg_catalog.pg_roles ro
         CROSS JOIN LATERAL (VALUES ('SUPERUSER', ro.rolsuper), ('BYPASSRLS', ro.rolbypassrls), ('CREATEROLE', ro.rolcreaterole),
                                    ('CREATEDB', ro.rolcreatedb), ('REPLICATION', ro.rolreplication)) AS v(atributo, tiene)
    WHERE ro.rolname = ANY (roles_conocidos) AND v.tiene
    ORDER BY 1, 2
  LOOP
    sobran := pg_catalog.array_append(sobran, pg_catalog.format('%s con %s (ningún rol conocido debe tenerlo)', r.rol, r.atributo));
  END LOOP;
  FOR r IN SELECT ro.rolname::text AS rol FROM pg_catalog.pg_roles ro WHERE ro.rolname = ANY (roles_con_login) AND NOT ro.rolcanlogin ORDER BY 1 LOOP
    faltan := pg_catalog.array_append(faltan, pg_catalog.format('%s sin LOGIN (se espera LOGIN)', r.rol));
  END LOOP;
  FOR r IN SELECT ro.rolname::text AS rol FROM pg_catalog.pg_roles ro WHERE ro.rolname = ANY (roles_sin_login) AND ro.rolcanlogin ORDER BY 1 LOOP
    sobran := pg_catalog.array_append(sobran, pg_catalog.format('%s con LOGIN (se espera NOLOGIN)', r.rol));
  END LOOP;

  IF pg_catalog.cardinality(sobran) > 0 OR pg_catalog.cardinality(faltan) > 0 THEN
    RAISE EXCEPTION 'Matriz de privilegios: sobran % y faltan %. Sobran: %. Faltan: %',
      pg_catalog.cardinality(sobran), pg_catalog.cardinality(faltan),
      pg_catalog.array_to_string(sobran, ', '), pg_catalog.array_to_string(faltan, ', ');
  END IF;
  SELECT pg_catalog.count(*) INTO n_roles FROM pg_catalog.pg_roles WHERE rolname = ANY (roles_conocidos);
  RAISE NOTICE 'Matriz de privilegios: % privilegios esperados y % presentes, ninguno de más, en % roles conocidos',
    pg_catalog.cardinality(esperados), pg_catalog.cardinality(actuales), n_roles;
END
$$;
