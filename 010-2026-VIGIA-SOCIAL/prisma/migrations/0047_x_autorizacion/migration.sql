-- 010 · la autorización de X de cada cliente y sus pasos. La aplica vs010_migrador.

CREATE TABLE x_autorizacion (
  -- El del intento: a él quedan atados el verificador y el permiso cifrados.
  id                   uuid        NOT NULL,
  cliente_id           uuid        NOT NULL,
  iniciada_por         uuid        NOT NULL,
  creada_en            timestamptz NOT NULL,
  -- Orden de creación dentro del cliente: desempata la misma hora. Lo pone el disparador.
  orden                integer     NOT NULL,
  estado               text        NOT NULL,
  motivo               text,
  permiso_sobre        jsonb,
  llave_version        integer,
  permisos             text[],
  acceso_vence_en      timestamptz,
  acceso_emitido_en    timestamptz,
  token_version        integer     NOT NULL DEFAULT 1,
  cuenta_x_id          text,
  cuenta_usuario       text,
  cuenta_nombre        text,
  vence_en             timestamptz,
  confirmada_en        timestamptz,
  turno_id             uuid,
  turno_vence_en       timestamptz,
  turno_aplicado       uuid,
  renovacion_envios    smallint    NOT NULL DEFAULT 0,
  renovacion_rechazos  integer     NOT NULL DEFAULT 0,
  intentos             integer     NOT NULL DEFAULT 0,
  proximo_en           timestamptz,
  retiro_pedido_en     timestamptz,
  -- Retiros que de verdad salieron desde que se pidió: la baja exige al menos uno.
  retiros_enviados     integer     NOT NULL DEFAULT 0,
  permiso_sobrante     boolean     NOT NULL DEFAULT false,
  revisar_en_x         boolean     NOT NULL DEFAULT false,
  CONSTRAINT x_autorizacion_pkey PRIMARY KEY (id),
  CONSTRAINT x_autorizacion_orden_unico UNIQUE (cliente_id, orden),
  CONSTRAINT x_autorizacion_estado_valido
    CHECK (estado IN ('canjeando', 'identificando', 'por_confirmar', 'vigente', 'por_retirar', 'cerrada')),
  CONSTRAINT x_autorizacion_motivo_valido CHECK (motivo IN ('codigo_rechazado', 'x_no_disponible', 'configuracion',
    'permisos', 'canje_incompleto', 'canje_incierto', 'sin_saldo', 'sin_configurar', 'no_se_supo_la_cuenta',
    'cuenta_distinta', 'sin_respuesta', 'pedido', 'rechazada', 'renovacion_incierta', 'renovacion_incompleta',
    'caducada', 'baja')),
  CONSTRAINT x_autorizacion_motivo_al_terminar CHECK ((motivo IS NOT NULL) = (estado IN ('por_retirar', 'cerrada'))),
  CONSTRAINT x_autorizacion_sobre_segun_estado
    CHECK ((permiso_sobre IS NULL) = (estado IN ('canjeando', 'cerrada'))),
  CONSTRAINT x_autorizacion_sobre_completo
    CHECK (num_nulls(permiso_sobre, llave_version, permisos) IN (0, 3)
      AND (permiso_sobre IS NULL OR num_nulls(acceso_vence_en, acceso_emitido_en) = 0)),
  -- Segunda barrera: exactamente los tres de lectura.
  CONSTRAINT x_autorizacion_solo_lectura CHECK (permisos IS NULL OR (cardinality(permisos) = 3
    AND permisos @> ARRAY['tweet.read', 'users.read', 'offline.access'])),
  CONSTRAINT x_autorizacion_plazo
    CHECK ((vence_en IS NOT NULL) = (estado IN ('canjeando', 'identificando', 'por_confirmar'))),
  CONSTRAINT x_autorizacion_turno CHECK ((turno_id IS NULL) = (turno_vence_en IS NULL)),
  CONSTRAINT x_autorizacion_envios CHECK (renovacion_envios BETWEEN 0 AND 2
    AND (estado NOT IN ('canjeando', 'identificando', 'por_confirmar') OR renovacion_envios = 0)
    AND (estado <> 'vigente' OR renovacion_envios <> 0 OR turno_id IS NULL)
    AND (estado <> 'vigente' OR renovacion_envios <> 2 OR turno_id IS NOT NULL)),
  CONSTRAINT x_autorizacion_cuenta CHECK (num_nulls(cuenta_x_id, cuenta_usuario, cuenta_nombre) IN (0, 3)
    AND (cuenta_x_id IS NULL OR cuenta_x_id ~ '^[0-9]{1,19}$')
    AND (estado NOT IN ('por_confirmar', 'vigente') OR cuenta_x_id IS NOT NULL)
    AND (estado <> 'cerrada' OR (cuenta_x_id IS NULL AND turno_id IS NULL))),
  CONSTRAINT x_autorizacion_confirmada CHECK (estado <> 'vigente' OR confirmada_en IS NOT NULL),
  CONSTRAINT x_autorizacion_retiro_pedido CHECK (estado <> 'por_retirar' OR retiro_pedido_en IS NOT NULL),
  CONSTRAINT x_autorizacion_conteos
    CHECK (token_version > 0 AND intentos >= 0 AND renovacion_rechazos >= 0 AND retiros_enviados >= 0),
  -- Lo que quien lee no puede convertir rompe la lectura de TODAS las filas del cliente: no entra. El rango de las
  -- fechas deja fuera también 'infinity' y '-infinity'.
  CONSTRAINT x_autorizacion_llave_version CHECK (llave_version > 0),
  CONSTRAINT x_autorizacion_sobre_objeto CHECK (jsonb_typeof(permiso_sobre) = 'object'),
  -- Sin tope, un sobre de cientos de MB tumba al agente al leerlo. El mayor que arma el código ronda los 11.100.
  CONSTRAINT x_autorizacion_sobre_largo CHECK (octet_length(permiso_sobre::text) <= 16384),
  CONSTRAINT x_autorizacion_permisos_lista CHECK (array_ndims(permisos) = 1),
  CONSTRAINT x_autorizacion_creada_en_legible
    CHECK (creada_en BETWEEN '0001-01-01 00:00:00+00' AND '9999-12-31 23:59:59+00'),
  CONSTRAINT x_autorizacion_vence_en_legible
    CHECK (vence_en BETWEEN '0001-01-01 00:00:00+00' AND '9999-12-31 23:59:59+00'),
  CONSTRAINT x_autorizacion_acceso_vence_en_legible
    CHECK (acceso_vence_en BETWEEN '0001-01-01 00:00:00+00' AND '9999-12-31 23:59:59+00'),
  CONSTRAINT x_autorizacion_acceso_emitido_en_legible
    CHECK (acceso_emitido_en BETWEEN '0001-01-01 00:00:00+00' AND '9999-12-31 23:59:59+00'),
  CONSTRAINT x_autorizacion_confirmada_en_legible
    CHECK (confirmada_en BETWEEN '0001-01-01 00:00:00+00' AND '9999-12-31 23:59:59+00'),
  CONSTRAINT x_autorizacion_cliente_id_fkey FOREIGN KEY (cliente_id)
    REFERENCES cliente (id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT x_autorizacion_iniciada_por_fkey FOREIGN KEY (iniciada_por)
    REFERENCES usuario (id) ON DELETE RESTRICT ON UPDATE RESTRICT
);
-- Una conexión por cliente. Lo que se está retirando y lo cerrado no bloquean.
CREATE UNIQUE INDEX x_autorizacion_una_abierta ON x_autorizacion (cliente_id)
  WHERE estado IN ('canjeando', 'identificando', 'por_confirmar', 'vigente');

-- La misma tabla que TRANSICIONES (src/conexion-x/transiciones.ts): la prueba de la base la recorre contra esto.
-- El rol es el de la conexión (session_user). Los errores no llevan datos de la fila.
CREATE FUNCTION vs010_x_autorizacion_paso() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = pg_catalog, pg_temp
  AS $$
DECLARE
  v_rol constant text := CASE session_user WHEN 'vs010_app' THEN 'web' WHEN 'vs010_agente' THEN 'agente'
    WHEN 'vs010_migrador' THEN 'migrador' END;
  v_valido boolean;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.estado <> 'canjeando' OR NEW.motivo IS NOT NULL OR NEW.permiso_sobre IS NOT NULL THEN
      RAISE EXCEPTION 'vs010: una autorización nace canjeando y sin permiso' USING ERRCODE = 'check_violation';
    END IF;
    IF v_rol = 'web' AND NEW.iniciada_por IS DISTINCT FROM public.vs010_usuario_actual() THEN
      RAISE EXCEPTION 'vs010: solo se firma con el usuario activo' USING ERRCODE = 'insufficient_privilege';
    END IF;
    NEW.orden := 1 + COALESCE((SELECT max(a.orden) FROM public.x_autorizacion AS a WHERE a.cliente_id = NEW.cliente_id), 0);
    RETURN NEW;
  END IF;

  IF ROW(NEW.id, NEW.cliente_id, NEW.iniciada_por, NEW.creada_en, NEW.orden)
     IS DISTINCT FROM ROW(OLD.id, OLD.cliente_id, OLD.iniciada_por, OLD.creada_en, OLD.orden) THEN
    RAISE EXCEPTION 'vs010: ese dato de la autorización no cambia' USING ERRCODE = 'check_violation';
  END IF;

  IF NEW.estado IS DISTINCT FROM OLD.estado THEN
    v_valido := CASE concat_ws('>', v_rol, OLD.estado, NEW.estado)
      WHEN 'web>canjeando>identificando' THEN NEW.motivo IS NULL
      WHEN 'web>canjeando>cerrada' THEN NEW.motivo IN
        ('codigo_rechazado', 'x_no_disponible', 'configuracion', 'permisos', 'canje_incompleto', 'canje_incierto')
      WHEN 'agente>canjeando>cerrada' THEN NEW.motivo = 'canje_incierto'
      WHEN 'migrador>canjeando>cerrada' THEN NEW.motivo IN ('baja', 'pedido')
      WHEN 'agente>identificando>por_confirmar' THEN NEW.motivo IS NULL
      WHEN 'agente>identificando>por_retirar' THEN NEW.motivo IN
        ('sin_saldo', 'sin_configurar', 'no_se_supo_la_cuenta', 'cuenta_distinta', 'sin_respuesta')
      WHEN 'web>identificando>por_retirar' THEN NEW.motivo IN ('pedido', 'sin_respuesta')
      WHEN 'migrador>identificando>por_retirar' THEN NEW.motivo IN ('baja', 'pedido')
      WHEN 'web>por_confirmar>vigente' THEN NEW.motivo IS NULL
      WHEN 'web>por_confirmar>por_retirar' THEN NEW.motivo IN ('rechazada', 'sin_respuesta')
      WHEN 'agente>por_confirmar>por_retirar' THEN NEW.motivo = 'sin_respuesta'
      WHEN 'migrador>por_confirmar>por_retirar' THEN NEW.motivo IN ('baja', 'pedido')
      WHEN 'web>vigente>por_retirar' THEN NEW.motivo = 'pedido'
      WHEN 'agente>vigente>por_retirar' THEN NEW.motivo = 'renovacion_incierta'
      WHEN 'migrador>vigente>por_retirar' THEN NEW.motivo IN ('baja', 'pedido')
      WHEN 'agente>vigente>cerrada' THEN NEW.motivo IN ('caducada', 'permisos', 'renovacion_incompleta')
      -- Cerrar lo que se estaba retirando conserva el motivo.
      WHEN 'agente>por_retirar>cerrada' THEN NEW.motivo = OLD.motivo
      -- El migrador (la baja) solo cierra lo que de verdad se intentó retirar.
      WHEN 'migrador>por_retirar>cerrada' THEN NEW.motivo = OLD.motivo AND NEW.retiros_enviados >= 1
      ELSE false
    END;
    IF v_valido IS NOT TRUE THEN
      RAISE EXCEPTION 'vs010: ese paso de la conexión con X no está permitido' USING ERRCODE = 'check_violation';
    END IF;
  ELSIF NEW.motivo IS DISTINCT FROM OLD.motivo OR OLD.estado = 'cerrada' THEN
    RAISE EXCEPTION 'vs010: sin cambiar de estado no se cambia eso' USING ERRCODE = 'check_violation';
  END IF;

  -- La duda y la confirmación se conservan, también en las filas cerradas.
  IF (OLD.revisar_en_x AND NOT NEW.revisar_en_x) OR (OLD.permiso_sobrante AND NOT NEW.permiso_sobrante)
     OR (OLD.confirmada_en IS NOT NULL AND NEW.confirmada_en IS DISTINCT FROM OLD.confirmada_en) THEN
    RAISE EXCEPTION 'vs010: esa constancia no se borra' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.confirmada_en IS DISTINCT FROM OLD.confirmada_en
     AND NOT (OLD.estado = 'por_confirmar' AND NEW.estado = 'vigente') THEN
    RAISE EXCEPTION 'vs010: la confirmación solo se anota al confirmar' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.estado = OLD.estado AND NEW.vence_en > OLD.vence_en THEN
    RAISE EXCEPTION 'vs010: el plazo no se alarga sin cambiar de estado' USING ERRCODE = 'check_violation';
  END IF;

  IF NEW.estado = 'por_confirmar' AND OLD.estado = 'por_confirmar'
     AND ROW(NEW.cuenta_x_id, NEW.cuenta_usuario, NEW.cuenta_nombre)
         IS DISTINCT FROM ROW(OLD.cuenta_x_id, OLD.cuenta_usuario, OLD.cuenta_nombre) THEN
    RAISE EXCEPTION 'vs010: la cuenta que se va a confirmar no cambia' USING ERRCODE = 'check_violation';
  END IF;

  IF NEW.estado = 'vigente' AND OLD.estado = 'por_confirmar' THEN
    IF OLD.iniciada_por IS DISTINCT FROM public.vs010_usuario_actual() THEN
      RAISE EXCEPTION 'vs010: solo confirma quien empezó' USING ERRCODE = 'insufficient_privilege';
    END IF;
    IF ROW(NEW.cuenta_x_id, NEW.cuenta_usuario, NEW.cuenta_nombre)
       IS DISTINCT FROM ROW(OLD.cuenta_x_id, OLD.cuenta_usuario, OLD.cuenta_nombre)
       OR NOT EXISTS (SELECT 1 FROM public.x_cuenta AS c
                      WHERE c.cliente_id = NEW.cliente_id AND c.cuenta_x_id = NEW.cuenta_x_id) THEN
      RAISE EXCEPTION 'vs010: esa no es la cuenta fija del cliente' USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  -- El permiso solo cambia al guardar el canje, al renovar (versión + 1) o al cerrar.
  IF NEW.estado <> 'cerrada' THEN
    IF NEW.token_version NOT IN (OLD.token_version, OLD.token_version + 1)
       OR (NEW.token_version > OLD.token_version
           AND NOT (v_rol = 'agente' AND NEW.estado IN ('vigente', 'por_retirar'))) THEN
      RAISE EXCEPTION 'vs010: la versión del permiso no es esa' USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.permiso_sobre IS DISTINCT FROM OLD.permiso_sobre
       AND NOT (OLD.estado = 'canjeando' AND NEW.estado = 'identificando')
       AND NEW.token_version = OLD.token_version THEN
      RAISE EXCEPTION 'vs010: el permiso guardado no se reescribe' USING ERRCODE = 'check_violation';
    END IF;
    -- Lo que describe al permiso no se mueve sin él: una llave o una vigencia falsas trabarían el retiro y la baja.
    IF NEW.permiso_sobre IS NOT DISTINCT FROM OLD.permiso_sobre
       AND (NEW.llave_version IS DISTINCT FROM OLD.llave_version
            OR NEW.permisos IS DISTINCT FROM OLD.permisos
            OR NEW.acceso_vence_en IS DISTINCT FROM OLD.acceso_vence_en
            OR NEW.acceso_emitido_en IS DISTINCT FROM OLD.acceso_emitido_en) THEN
      RAISE EXCEPTION 'vs010: el permiso y sus datos cambian juntos' USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  IF NEW.retiros_enviados NOT IN (OLD.retiros_enviados, OLD.retiros_enviados + 1) THEN
    RAISE EXCEPTION 'vs010: los retiros se cuentan de a uno' USING ERRCODE = 'check_violation';
  END IF;

  IF OLD.estado = 'por_retirar' THEN
    IF NEW.retiro_pedido_en IS DISTINCT FROM OLD.retiro_pedido_en THEN
      RAISE EXCEPTION 'vs010: la hora del retiro no cambia' USING ERRCODE = 'check_violation';
    END IF;
  ELSIF NEW.estado <> 'por_retirar' THEN
    NEW.retiro_pedido_en := NULL;
  END IF;

  IF NEW.estado = 'por_retirar' AND OLD.estado <> 'por_retirar' THEN
    -- Los intentos de retiro empiezan de cero: los de identificar no cuentan.
    NEW.vence_en := NULL;
    NEW.intentos := 0;
    NEW.proximo_en := NULL;
    NEW.retiros_enviados := 0;
    -- La hora la pone la base: con una ajena se acortan o se alargan los días de reintento.
    NEW.retiro_pedido_en := pg_catalog.clock_timestamp();
  ELSIF NEW.estado = 'cerrada' AND OLD.estado <> 'cerrada' THEN
    NEW.permiso_sobre := NULL;
    NEW.llave_version := NULL;
    NEW.permisos := NULL;
    NEW.cuenta_x_id := NULL;
    NEW.cuenta_usuario := NULL;
    NEW.cuenta_nombre := NULL;
    NEW.vence_en := NULL;
    NEW.turno_id := NULL;
    NEW.turno_vence_en := NULL;
    NEW.proximo_en := NULL;
  END IF;
  RETURN NEW;
END
$$;
REVOKE ALL ON FUNCTION vs010_x_autorizacion_paso() FROM PUBLIC;
CREATE TRIGGER x_autorizacion_paso BEFORE INSERT OR UPDATE ON x_autorizacion
  FOR EACH ROW EXECUTE FUNCTION vs010_x_autorizacion_paso();

ALTER TABLE x_autorizacion ENABLE ROW LEVEL SECURITY;
ALTER TABLE x_autorizacion FORCE ROW LEVEL SECURITY;

CREATE POLICY x_autorizacion_inquilino_lee ON x_autorizacion FOR SELECT TO vs010_app, vs010_agente
  USING (cliente_id = (SELECT vs010_cliente_actual()));
CREATE POLICY x_autorizacion_web_alta ON x_autorizacion FOR INSERT TO vs010_app
  WITH CHECK (cliente_id = (SELECT vs010_cliente_actual()) AND estado = 'canjeando'
              AND iniciada_por = (SELECT vs010_usuario_actual()));
CREATE POLICY x_autorizacion_inquilino_cambio ON x_autorizacion FOR UPDATE TO vs010_app, vs010_agente
  USING (cliente_id = (SELECT vs010_cliente_actual()))
  WITH CHECK (cliente_id = (SELECT vs010_cliente_actual()));
CREATE POLICY x_autorizacion_migrador_lee ON x_autorizacion FOR SELECT TO vs010_migrador USING (true);
CREATE POLICY x_autorizacion_migrador_cambio ON x_autorizacion FOR UPDATE TO vs010_migrador
  USING (true) WITH CHECK (true);
CREATE POLICY x_autorizacion_migrador_borra ON x_autorizacion FOR DELETE TO vs010_migrador USING (true);
