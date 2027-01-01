-- 010 · «A quién» se avisa: el número de cada persona, su aceptación, el código y el último mensaje al número anterior.
-- La aplica vs010_migrador. El número solo existe cifrado con la llave del cliente.

-- Lo que la persona vio y aceptó. Un texto nuevo es una versión nueva: lo ya aceptado no se reescribe.
CREATE TABLE aviso_aceptacion (
  id            uuid        NOT NULL,
  cliente_id    uuid        NOT NULL,
  usuario_id    uuid        NOT NULL,
  texto_version integer     NOT NULL,
  -- Los copia la base: nadie los escribe.
  texto         text        NOT NULL,
  aceptada_en   timestamptz NOT NULL,
  CONSTRAINT aviso_aceptacion_pkey PRIMARY KEY (id),
  CONSTRAINT aviso_aceptacion_de_quien UNIQUE (id, cliente_id, usuario_id),
  CONSTRAINT aviso_aceptacion_cliente_id_fkey FOREIGN KEY (cliente_id)
    REFERENCES cliente (id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT aviso_aceptacion_usuario_id_fkey FOREIGN KEY (usuario_id)
    REFERENCES usuario (id) ON DELETE RESTRICT ON UPDATE RESTRICT
);
CREATE INDEX aviso_aceptacion_cliente_idx ON aviso_aceptacion (cliente_id);
CREATE INDEX aviso_aceptacion_usuario_idx ON aviso_aceptacion (usuario_id);

-- El número todavía sin confirmar y su código.
CREATE TABLE aviso_solicitud (
  id            uuid        NOT NULL,
  cliente_id    uuid        NOT NULL,
  usuario_id    uuid        NOT NULL,
  aceptacion_id uuid,
  numero_sobre  jsonb,
  llave_version integer,
  ultimos       text,
  numero_huella bytea,
  codigo_huella bytea,
  estado        text        NOT NULL,
  restantes     smallint    NOT NULL DEFAULT 5,
  pedida_en     timestamptz NOT NULL DEFAULT clock_timestamp(),
  emitida_en    timestamptz,
  vence_en      timestamptz,
  CONSTRAINT aviso_solicitud_pkey PRIMARY KEY (id),
  CONSTRAINT aviso_solicitud_de_quien UNIQUE (id, cliente_id, usuario_id),
  CONSTRAINT aviso_solicitud_estado CHECK (estado IN
    ('por_aceptar', 'pedida', 'enviada', 'confirmada', 'agotada', 'muchos', 'vencida', 'anulada')),
  CONSTRAINT aviso_solicitud_restantes CHECK (restantes BETWEEN 0 AND 5),
  CONSTRAINT aviso_solicitud_huellas CHECK (octet_length(numero_huella) = 32 AND octet_length(codigo_huella) = 32),
  CONSTRAINT aviso_solicitud_ultimos CHECK (ultimos ~ '^[0-9]{2}$'),
  CONSTRAINT aviso_solicitud_sobre CHECK (jsonb_typeof(numero_sobre) = 'object'
    AND octet_length(numero_sobre::text) <= 1024 AND llave_version > 0),
  CONSTRAINT aviso_solicitud_sobre_completo CHECK ((numero_sobre IS NULL) = (llave_version IS NULL)),
  CONSTRAINT aviso_solicitud_plazo CHECK (num_nulls(emitida_en, vence_en) IN (0, 2)
    AND vence_en = emitida_en + interval '10 minutes'),
  CONSTRAINT aviso_solicitud_codigo_solo_enviada CHECK ((codigo_huella IS NOT NULL) = (estado = 'enviada')),
  CONSTRAINT aviso_solicitud_aceptada CHECK (aceptacion_id IS NOT NULL OR estado IN ('por_aceptar', 'anulada')),
  CONSTRAINT aviso_solicitud_aceptacion_fkey FOREIGN KEY (aceptacion_id, cliente_id, usuario_id)
    REFERENCES aviso_aceptacion (id, cliente_id, usuario_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT aviso_solicitud_cliente_id_fkey FOREIGN KEY (cliente_id)
    REFERENCES cliente (id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT aviso_solicitud_usuario_id_fkey FOREIGN KEY (usuario_id)
    REFERENCES usuario (id) ON DELETE RESTRICT ON UPDATE RESTRICT
);
CREATE UNIQUE INDEX aviso_solicitud_una_abierta ON aviso_solicitud (cliente_id, usuario_id)
  WHERE estado IN ('por_aceptar', 'pedida', 'enviada');
CREATE INDEX aviso_solicitud_usuario_idx ON aviso_solicitud (usuario_id, pedida_en);
CREATE INDEX aviso_solicitud_cliente_idx ON aviso_solicitud (cliente_id, pedida_en);

-- Lo que la persona escribió. La web no recibe veredicto: lo evalúa el agente.
CREATE TABLE aviso_intento (
  id            uuid        NOT NULL,
  cliente_id    uuid        NOT NULL,
  usuario_id    uuid        NOT NULL,
  solicitud_id  uuid        NOT NULL,
  codigo_huella bytea       NOT NULL,
  escrito_en    timestamptz NOT NULL DEFAULT clock_timestamp(),
  evaluado_en   timestamptz,
  CONSTRAINT aviso_intento_pkey PRIMARY KEY (id),
  CONSTRAINT aviso_intento_huella CHECK (octet_length(codigo_huella) = 32),
  -- Con el cliente y la persona: nadie cuelga un intento de la solicitud de otro.
  CONSTRAINT aviso_intento_solicitud_fkey FOREIGN KEY (solicitud_id, cliente_id, usuario_id)
    REFERENCES aviso_solicitud (id, cliente_id, usuario_id) ON DELETE CASCADE ON UPDATE RESTRICT
);
CREATE INDEX aviso_intento_sin_evaluar_idx ON aviso_intento (cliente_id, escrito_en) WHERE evaluado_en IS NULL;
CREATE INDEX aviso_intento_solicitud_idx ON aviso_intento (solicitud_id);

-- Solo lo confirmado. El mismo número puede estar en varios clientes: la huella no es única.
CREATE TABLE aviso_destino (
  cliente_id    uuid        NOT NULL,
  usuario_id    uuid        NOT NULL,
  numero_sobre  jsonb       NOT NULL,
  llave_version integer     NOT NULL,
  ultimos       text        NOT NULL,
  numero_huella bytea       NOT NULL,
  aceptacion_id uuid        NOT NULL,
  confirmado_en timestamptz NOT NULL,
  -- En la hora del cliente. Sin horario, a cualquier hora.
  horario_desde time,
  horario_hasta time,
  CONSTRAINT aviso_destino_pkey PRIMARY KEY (cliente_id, usuario_id),
  CONSTRAINT aviso_destino_sobre CHECK (jsonb_typeof(numero_sobre) = 'object'
    AND octet_length(numero_sobre::text) <= 1024 AND llave_version > 0),
  CONSTRAINT aviso_destino_ultimos CHECK (ultimos ~ '^[0-9]{2}$'),
  CONSTRAINT aviso_destino_huella CHECK (octet_length(numero_huella) = 32),
  CONSTRAINT aviso_destino_horario CHECK ((horario_desde IS NULL AND horario_hasta IS NULL)
    OR COALESCE(horario_desde < horario_hasta, false)),
  CONSTRAINT aviso_destino_aceptacion_fkey FOREIGN KEY (aceptacion_id, cliente_id, usuario_id)
    REFERENCES aviso_aceptacion (id, cliente_id, usuario_id) ON DELETE RESTRICT ON UPDATE RESTRICT
);
CREATE INDEX aviso_destino_usuario_idx ON aviso_destino (usuario_id);

-- El número anterior, ya confirmado, para un último mensaje. No es destino: no sirve para alertas.
CREATE TABLE aviso_despedida (
  id            uuid        NOT NULL DEFAULT gen_random_uuid(),
  cliente_id    uuid        NOT NULL,
  usuario_id    uuid        NOT NULL,
  numero_sobre  jsonb       NOT NULL,
  llave_version integer     NOT NULL,
  numero_huella bytea       NOT NULL,
  creada_en     timestamptz NOT NULL,
  vence_en      timestamptz NOT NULL,
  CONSTRAINT aviso_despedida_pkey PRIMARY KEY (id),
  CONSTRAINT aviso_despedida_sobre CHECK (jsonb_typeof(numero_sobre) = 'object'
    AND octet_length(numero_sobre::text) <= 1024 AND llave_version > 0),
  CONSTRAINT aviso_despedida_huella CHECK (octet_length(numero_huella) = 32),
  CONSTRAINT aviso_despedida_plazo CHECK (vence_en = creada_en + interval '24 hours'),
  CONSTRAINT aviso_despedida_cliente_id_fkey FOREIGN KEY (cliente_id)
    REFERENCES cliente (id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT aviso_despedida_usuario_id_fkey FOREIGN KEY (usuario_id)
    REFERENCES usuario (id) ON DELETE RESTRICT ON UPDATE RESTRICT
);
CREATE INDEX aviso_despedida_huella_idx ON aviso_despedida (numero_huella, creada_en);
CREATE INDEX aviso_despedida_cliente_idx ON aviso_despedida (cliente_id);
CREATE INDEX aviso_despedida_usuario_idx ON aviso_despedida (usuario_id);

-- Lo que cuenta para los topes de un número y el global. Sin cliente ni persona: apagar no reinicia el tope.
CREATE TABLE aviso_tope (
  id            uuid        NOT NULL DEFAULT gen_random_uuid(),
  numero_huella bytea       NOT NULL,
  clase         text        NOT NULL,
  en            timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT aviso_tope_pkey PRIMARY KEY (id),
  CONSTRAINT aviso_tope_clase CHECK (clase IN ('codigo', 'fallo')),
  CONSTRAINT aviso_tope_huella CHECK (octet_length(numero_huella) = 32)
);
CREATE INDEX aviso_tope_numero_idx ON aviso_tope (numero_huella, clase, en);
CREATE INDEX aviso_tope_en_idx ON aviso_tope (clase, en);

CREATE FUNCTION vs010_aviso_texto(p_version integer) RETURNS text
  LANGUAGE sql IMMUTABLE
  SET search_path = pg_catalog, pg_temp
  AS $$
    SELECT CASE p_version WHEN 1 THEN concat_ws(E'\n',
      '¿A qué número le escribo?',
      'Al continuar, acepta que Vigía le escriba por WhatsApp. Lo puede apagar cuando quiera.',
      'Su celular, con WhatsApp',
      'Enviarme un código') END
  $$;
REVOKE ALL ON FUNCTION vs010_aviso_texto(integer) FROM PUBLIC;

-- DEFINER: toma la persona y luego el cliente, así una baja en curso espera a este alta y borra también lo suyo.
CREATE FUNCTION vs010_aviso_aceptacion_texto() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp
  AS $$
BEGIN
  PERFORM 1 FROM public.usuario AS u WHERE u.id = NEW.usuario_id AND u.estado = 'activo' FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'vs010: esa persona no está activa' USING ERRCODE = 'insufficient_privilege';
  END IF;
  PERFORM 1 FROM public.cliente AS c WHERE c.id = NEW.cliente_id AND c.estado = 'activo' FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'vs010: ese cliente no está activo' USING ERRCODE = 'insufficient_privilege';
  END IF;
  NEW.texto := public.vs010_aviso_texto(NEW.texto_version);
  IF NEW.texto IS NULL THEN
    RAISE EXCEPTION 'vs010: esa versión del texto no existe' USING ERRCODE = 'check_violation';
  END IF;
  NEW.aceptada_en := pg_catalog.clock_timestamp();
  RETURN NEW;
END
$$;
REVOKE ALL ON FUNCTION vs010_aviso_aceptacion_texto() FROM PUBLIC;
CREATE TRIGGER aviso_aceptacion_texto BEFORE INSERT ON aviso_aceptacion
  FOR EACH ROW EXECUTE FUNCTION vs010_aviso_aceptacion_texto();

-- No se cambia ni se vacía, tampoco por el dueño. Solo se borra con la baja de su cliente o de su persona.
CREATE FUNCTION vs010_aviso_aceptacion_fija() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = pg_catalog, pg_temp
  AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF EXISTS (SELECT 1 FROM public.cliente AS c WHERE c.id = OLD.cliente_id AND c.estado = 'baja')
       OR EXISTS (SELECT 1 FROM public.usuario AS u WHERE u.id = OLD.usuario_id AND u.estado = 'baja') THEN
      RETURN OLD;
    END IF;
  END IF;
  RAISE EXCEPTION 'vs010: una aceptación no se cambia ni se borra' USING ERRCODE = 'check_violation';
END
$$;
REVOKE ALL ON FUNCTION vs010_aviso_aceptacion_fija() FROM PUBLIC;
CREATE TRIGGER aviso_aceptacion_sin_borrado BEFORE DELETE ON aviso_aceptacion
  FOR EACH ROW EXECUTE FUNCTION vs010_aviso_aceptacion_fija();
CREATE TRIGGER aviso_aceptacion_sin_cambios BEFORE UPDATE OR TRUNCATE ON aviso_aceptacion
  FOR EACH STATEMENT EXECUTE FUNCTION vs010_aviso_aceptacion_fija();

-- DEFINER: toma las filas de la persona y del cliente, así una baja en curso espera o se ve.
CREATE FUNCTION vs010_aviso_solicitud_cuida() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp
  AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF ROW(NEW.id, NEW.cliente_id, NEW.usuario_id, NEW.aceptacion_id)
         IS DISTINCT FROM ROW(OLD.id, OLD.cliente_id, OLD.usuario_id, OLD.aceptacion_id)
       OR (NEW.numero_sobre IS DISTINCT FROM OLD.numero_sobre AND NEW.numero_sobre IS NOT NULL) THEN
      RAISE EXCEPTION 'vs010: ese dato de la solicitud no cambia' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;

  PERFORM 1 FROM public.usuario AS u WHERE u.id = NEW.usuario_id AND u.estado = 'activo' FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'vs010: esa persona no está activa' USING ERRCODE = 'insufficient_privilege';
  END IF;
  PERFORM 1 FROM public.cliente AS c WHERE c.id = NEW.cliente_id AND c.estado = 'activo' FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'vs010: ese cliente no está activo' USING ERRCODE = 'insufficient_privilege';
  END IF;

  NEW.restantes := 5;
  NEW.pedida_en := pg_catalog.clock_timestamp();
  NEW.numero_huella := NULL;
  NEW.codigo_huella := NULL;
  NEW.emitida_en := NULL;
  NEW.vence_en := NULL;
  IF session_user = 'vs010_migrador' THEN
    -- La carga el comando: la persona todavía no ha aceptado nada.
    NEW.estado := 'por_aceptar';
    NEW.aceptacion_id := NULL;
  ELSE
    NEW.estado := 'pedida';
    -- Una aceptación de antes no vale: lo apagado no revive.
    IF NOT EXISTS (SELECT 1 FROM public.aviso_aceptacion AS a
                   WHERE a.id = NEW.aceptacion_id AND a.aceptada_en >= pg_catalog.transaction_timestamp()) THEN
      RAISE EXCEPTION 'vs010: cada solicitud lleva una aceptación nueva' USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  -- «Pedir otro código»: sin número, vale el de la última.
  IF NEW.numero_sobre IS NULL THEN
    SELECT s.numero_sobre, s.llave_version, s.ultimos INTO NEW.numero_sobre, NEW.llave_version, NEW.ultimos
    FROM public.aviso_solicitud AS s
    WHERE s.cliente_id = NEW.cliente_id AND s.usuario_id = NEW.usuario_id
    ORDER BY s.pedida_en DESC LIMIT 1;
    IF NEW.numero_sobre IS NULL THEN
      RAISE EXCEPTION 'vs010:aviso_sin_numero: no hay un número anterior' USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  -- La abierta deja de valer y no conserva el número.
  UPDATE public.aviso_solicitud AS s SET estado = 'anulada', numero_sobre = NULL, llave_version = NULL,
    numero_huella = NULL, codigo_huella = NULL
  WHERE s.cliente_id = NEW.cliente_id AND s.usuario_id = NEW.usuario_id
    AND s.estado IN ('por_aceptar', 'pedida', 'enviada');
  RETURN NEW;
END
$$;
REVOKE ALL ON FUNCTION vs010_aviso_solicitud_cuida() FROM PUBLIC;
CREATE TRIGGER aviso_solicitud_cuida BEFORE INSERT OR UPDATE ON aviso_solicitud
  FOR EACH ROW EXECUTE FUNCTION vs010_aviso_solicitud_cuida();

-- A lo más cinco intentos sin revisar por solicitud. Después del alta, así la política ya dijo que es suya. Con la
-- solicitud tomada, dos altas a la vez se cuentan una tras otra.
CREATE FUNCTION vs010_aviso_intento_tope() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp
  AS $$
BEGIN
  PERFORM 1 FROM public.aviso_solicitud AS s WHERE s.id = NEW.solicitud_id FOR NO KEY UPDATE;
  IF (SELECT count(*) FROM public.aviso_intento AS i
      WHERE i.solicitud_id = NEW.solicitud_id AND i.evaluado_en IS NULL) > 5 THEN
    RAISE EXCEPTION 'vs010:aviso_espere: hay códigos sin revisar' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NULL;
END
$$;
REVOKE ALL ON FUNCTION vs010_aviso_intento_tope() FROM PUBLIC;
CREATE TRIGGER aviso_intento_tope AFTER INSERT ON aviso_intento
  FOR EACH ROW EXECUTE FUNCTION vs010_aviso_intento_tope();

CREATE FUNCTION vs010_aviso_destino_cuida() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = pg_catalog, pg_temp
  AS $$
BEGIN
  IF ROW(NEW.cliente_id, NEW.usuario_id) IS DISTINCT FROM ROW(OLD.cliente_id, OLD.usuario_id) THEN
    RAISE EXCEPTION 'vs010: el dueño de un destino no cambia' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END
$$;
REVOKE ALL ON FUNCTION vs010_aviso_destino_cuida() FROM PUBLIC;
CREATE TRIGGER aviso_destino_cuida BEFORE UPDATE ON aviso_destino
  FOR EACH ROW EXECUTE FUNCTION vs010_aviso_destino_cuida();

ALTER TABLE aviso_aceptacion ENABLE ROW LEVEL SECURITY;
ALTER TABLE aviso_aceptacion FORCE ROW LEVEL SECURITY;
ALTER TABLE aviso_solicitud ENABLE ROW LEVEL SECURITY;
ALTER TABLE aviso_solicitud FORCE ROW LEVEL SECURITY;
ALTER TABLE aviso_intento ENABLE ROW LEVEL SECURITY;
ALTER TABLE aviso_intento FORCE ROW LEVEL SECURITY;
ALTER TABLE aviso_destino ENABLE ROW LEVEL SECURITY;
ALTER TABLE aviso_destino FORCE ROW LEVEL SECURITY;
ALTER TABLE aviso_despedida ENABLE ROW LEVEL SECURITY;
ALTER TABLE aviso_despedida FORCE ROW LEVEL SECURITY;
ALTER TABLE aviso_tope ENABLE ROW LEVEL SECURITY;
ALTER TABLE aviso_tope FORCE ROW LEVEL SECURITY;

-- La web: lo suyo en el cliente de su sesión. Para escribir, además, tiene que ser miembro.
CREATE POLICY aviso_aceptacion_web_alta ON aviso_aceptacion FOR INSERT TO vs010_app
  WITH CHECK (cliente_id = (SELECT vs010_cliente_actual()) AND usuario_id = (SELECT vs010_usuario_actual())
    AND EXISTS (SELECT 1 FROM usuario_cliente AS r
      WHERE r.cliente_id = aviso_aceptacion.cliente_id AND r.usuario_id = aviso_aceptacion.usuario_id));
CREATE POLICY aviso_solicitud_web_lee ON aviso_solicitud FOR SELECT TO vs010_app
  USING (cliente_id = (SELECT vs010_cliente_actual()) AND usuario_id = (SELECT vs010_usuario_actual()));
CREATE POLICY aviso_solicitud_web_alta ON aviso_solicitud FOR INSERT TO vs010_app
  WITH CHECK (cliente_id = (SELECT vs010_cliente_actual()) AND usuario_id = (SELECT vs010_usuario_actual())
    AND EXISTS (SELECT 1 FROM usuario_cliente AS r
      WHERE r.cliente_id = aviso_solicitud.cliente_id AND r.usuario_id = aviso_solicitud.usuario_id));
CREATE POLICY aviso_intento_web_lee ON aviso_intento FOR SELECT TO vs010_app
  USING (cliente_id = (SELECT vs010_cliente_actual()) AND usuario_id = (SELECT vs010_usuario_actual()));
CREATE POLICY aviso_intento_web_alta ON aviso_intento FOR INSERT TO vs010_app
  WITH CHECK (cliente_id = (SELECT vs010_cliente_actual()) AND usuario_id = (SELECT vs010_usuario_actual())
    AND EXISTS (SELECT 1 FROM usuario_cliente AS r
      WHERE r.cliente_id = aviso_intento.cliente_id AND r.usuario_id = aviso_intento.usuario_id));
CREATE POLICY aviso_destino_web_lee ON aviso_destino FOR SELECT TO vs010_app
  USING (cliente_id = (SELECT vs010_cliente_actual()) AND usuario_id = (SELECT vs010_usuario_actual()));
CREATE POLICY aviso_destino_web_horario ON aviso_destino FOR UPDATE TO vs010_app
  USING (cliente_id = (SELECT vs010_cliente_actual()) AND usuario_id = (SELECT vs010_usuario_actual()))
  WITH CHECK (cliente_id = (SELECT vs010_cliente_actual()) AND usuario_id = (SELECT vs010_usuario_actual()));

-- El dueño: solo lo que usan sus funciones y el comando. El agente no tiene políticas: entra por funciones.
CREATE POLICY aviso_aceptacion_migrador_lee ON aviso_aceptacion FOR SELECT TO vs010_migrador USING (true);
CREATE POLICY aviso_aceptacion_migrador_borra ON aviso_aceptacion FOR DELETE TO vs010_migrador USING (true);
CREATE POLICY aviso_solicitud_migrador_lee ON aviso_solicitud FOR SELECT TO vs010_migrador USING (true);
CREATE POLICY aviso_solicitud_migrador_alta ON aviso_solicitud FOR INSERT TO vs010_migrador WITH CHECK (true);
CREATE POLICY aviso_solicitud_migrador_cambio ON aviso_solicitud FOR UPDATE TO vs010_migrador
  USING (true) WITH CHECK (true);
CREATE POLICY aviso_solicitud_migrador_borra ON aviso_solicitud FOR DELETE TO vs010_migrador USING (true);
CREATE POLICY aviso_intento_migrador_lee ON aviso_intento FOR SELECT TO vs010_migrador USING (true);
CREATE POLICY aviso_intento_migrador_cambio ON aviso_intento FOR UPDATE TO vs010_migrador
  USING (true) WITH CHECK (true);
CREATE POLICY aviso_intento_migrador_borra ON aviso_intento FOR DELETE TO vs010_migrador USING (true);
CREATE POLICY aviso_destino_migrador_lee ON aviso_destino FOR SELECT TO vs010_migrador USING (true);
CREATE POLICY aviso_destino_migrador_alta ON aviso_destino FOR INSERT TO vs010_migrador WITH CHECK (true);
CREATE POLICY aviso_destino_migrador_cambio ON aviso_destino FOR UPDATE TO vs010_migrador
  USING (true) WITH CHECK (true);
CREATE POLICY aviso_destino_migrador_borra ON aviso_destino FOR DELETE TO vs010_migrador USING (true);
CREATE POLICY aviso_despedida_migrador_lee ON aviso_despedida FOR SELECT TO vs010_migrador USING (true);
CREATE POLICY aviso_despedida_migrador_alta ON aviso_despedida FOR INSERT TO vs010_migrador WITH CHECK (true);
CREATE POLICY aviso_despedida_migrador_borra ON aviso_despedida FOR DELETE TO vs010_migrador USING (true);
CREATE POLICY aviso_tope_migrador_lee ON aviso_tope FOR SELECT TO vs010_migrador USING (true);
CREATE POLICY aviso_tope_migrador_alta ON aviso_tope FOR INSERT TO vs010_migrador WITH CHECK (true);
CREATE POLICY aviso_tope_migrador_borra ON aviso_tope FOR DELETE TO vs010_migrador USING (true);

-- ---------------------------------------------------------------------------------------------------------------------
-- El código. El agente lo genera y lo evalúa; la web solo escribe y mira el resultado.

ALTER TABLE auditoria_cuenta DROP CONSTRAINT auditoria_cuenta_accion_valida;
ALTER TABLE auditoria_cuenta ADD CONSTRAINT auditoria_cuenta_accion_valida
  CHECK (accion IN ('SESION_ABIERTA', 'SESION_CERRADA', 'SESIONES_CERRADAS_POR_BAJA', 'ALTA_ADMIN', 'ENLACE_CREADO',
                    'LLAVE_REGISTRADA', 'LLAVES_REVOCADAS', 'USUARIO_BAJA', 'SESIONES_CERRADAS_POR_REVOCACION',
                    'SESIONES_CERRADAS_POR_ADMIN', 'ENLACE_CERRADO_POR_ADMIN', 'PURGA', 'AVISO_CARGADO',
                    'AVISO_CONFIRMADO', 'AVISOS_APAGADOS', 'AVISOS_ENCENDIDOS', 'AVISO_NUMERO_CAMBIADO'));

-- La del cliente: las de 0048 y dos de avisos. Una sola para confirmar: distinguir ahí encender de cambiar delataría
-- que la persona apagó desde otro cliente. Las escribe la base; las políticas de la web y del agente no las admiten.
ALTER TABLE auditoria DROP CONSTRAINT auditoria_accion_valida;
ALTER TABLE auditoria ADD CONSTRAINT auditoria_accion_valida
  CHECK (accion IN ('ENTRADA_ADMIN', 'ALTA_CLIENTE', 'ALTA_USUARIO', 'ALTA_ADMIN', 'BAJA_CLIENTE',
                    'CAMBIO_PARAMETRO', 'LECTURA_EJECUTADA', 'X_CONECTADA', 'X_RETIRO_PEDIDO', 'X_CERRADA',
                    'X_REVISAR_EN_X', 'X_PERMISO_SOBRANTE', 'X_DUENA_MARCADA', 'X_CUENTA_CAMBIADA',
                    'X_LEIDO_BORRADO', 'AVISOS_APAGADOS', 'AVISO_CONFIRMADO'));

-- Lo que hay que atender del cliente activo. De paso borra lo vencido, de cualquier cliente: hoy no hay otro sitio.
CREATE FUNCTION vs010_aviso_por_atender()
  RETURNS TABLE (solicitud uuid, usuario uuid, sobre jsonb, llave_version integer)
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp
  AS $$
DECLARE
  v_cliente constant uuid := public.vs010_cliente_actual();
  v_limite constant timestamptz := pg_catalog.clock_timestamp() - interval '24 hours';
BEGIN
  IF v_cliente IS NULL THEN
    RAISE EXCEPTION 'vs010: no hay un cliente activo' USING ERRCODE = 'insufficient_privilege';
  END IF;
  DELETE FROM public.aviso_despedida AS d WHERE d.vence_en <= pg_catalog.clock_timestamp();
  DELETE FROM public.aviso_tope AS t WHERE t.en < v_limite;
  -- De aquí en adelante no espera a nadie: lo que otro tiene tomado (una baja, un alta de la web) queda para la
  -- próxima pasada. Así no se cruza con las bajas, que borran en el mismo orden.
  DELETE FROM public.aviso_intento AS i WHERE i.id IN (
    SELECT x.id FROM public.aviso_intento AS x JOIN public.aviso_solicitud AS s ON s.id = x.solicitud_id
    WHERE x.escrito_en < v_limite OR (s.pedida_en < v_limite AND s.estado <> 'por_aceptar'
      AND (s.emitida_en IS NULL OR s.emitida_en < v_limite))
    FOR UPDATE OF x SKIP LOCKED);
  -- Lo emitido en las últimas 24 h todavía cuenta para el tope de la persona.
  -- Lo que cargó el comando espera a la persona: no vence. Con intentos aún puestos, tampoco: borrarlos esperaría.
  DELETE FROM public.aviso_solicitud AS s WHERE s.id IN (
    SELECT v.id FROM public.aviso_solicitud AS v
    WHERE v.pedida_en < v_limite AND v.estado <> 'por_aceptar' AND (v.emitida_en IS NULL OR v.emitida_en < v_limite)
      AND NOT EXISTS (SELECT 1 FROM public.aviso_intento AS x WHERE x.solicitud_id = v.id)
    FOR UPDATE SKIP LOCKED);
  RETURN QUERY SELECT s.id, s.usuario_id, s.numero_sobre, s.llave_version FROM public.aviso_solicitud AS s
    WHERE s.cliente_id = v_cliente AND s.estado = 'pedida' ORDER BY s.pedida_en;
END
$$;
REVOKE ALL ON FUNCTION vs010_aviso_por_atender() FROM PUBLIC;

-- Dice si de verdad se envía. Sobre el tope del número, del cliente o global, o sin número válido, deja un señuelo:
-- a la vista es igual, no sale y ningún código lo abre.
CREATE FUNCTION vs010_aviso_emitir(p_solicitud uuid, p_numero_huella bytea, p_ultimos text, p_codigo_huella bytea)
  RETURNS boolean
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp
  AS $$
DECLARE
  v_cliente constant uuid := public.vs010_cliente_actual();
  v_usuario uuid;
  v_pedida timestamptz;
  v_ahora timestamptz;
  v_real boolean;
BEGIN
  IF v_cliente IS NULL THEN
    RAISE EXCEPTION 'vs010: no hay un cliente activo' USING ERRCODE = 'insufficient_privilege';
  END IF;
  -- Los topes se cuentan de a uno.
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('vs010:aviso-topes', 0));
  SELECT s.usuario_id INTO v_usuario FROM public.aviso_solicitud AS s
  WHERE s.id = p_solicitud AND s.cliente_id = v_cliente;
  PERFORM 1 FROM public.usuario AS u WHERE u.id = v_usuario AND u.estado = 'activo' FOR SHARE;
  IF NOT FOUND THEN RETURN false; END IF;
  PERFORM 1 FROM public.cliente AS c WHERE c.id = v_cliente AND c.estado = 'activo' FOR SHARE;
  IF NOT FOUND THEN RETURN false; END IF;
  -- Si alguien la tiene tomada (un alta de la web), no se espera con el candado global puesto: sigue pedida.
  SELECT s.pedida_en INTO v_pedida FROM public.aviso_solicitud AS s
  WHERE s.id = p_solicitud AND s.estado = 'pedida' FOR NO KEY UPDATE SKIP LOCKED;
  IF NOT FOUND THEN RETURN false; END IF;
  v_ahora := pg_catalog.clock_timestamp();

  -- Los de la persona, en todos sus clientes: 5 solicitudes o 10 fallos por hora, y 10 códigos en 24 h, señuelos
  -- incluidos.
  IF (SELECT count(*) FROM public.aviso_solicitud AS s WHERE s.usuario_id = v_usuario AND s.estado <> 'por_aceptar'
        AND s.pedida_en > v_ahora - interval '1 hour' AND s.pedida_en <= v_pedida) > 5
     OR (SELECT coalesce(sum(5 - s.restantes), 0) FROM public.aviso_solicitud AS s WHERE s.usuario_id = v_usuario
        AND s.emitida_en > v_ahora - interval '1 hour') >= 10
     OR (SELECT count(*) FROM public.aviso_solicitud AS s WHERE s.usuario_id = v_usuario
        AND s.emitida_en > v_ahora - interval '24 hours') >= 10 THEN
    UPDATE public.aviso_solicitud AS s SET estado = 'muchos' WHERE s.id = p_solicitud;
    RETURN false;
  END IF;

  v_real := p_numero_huella IS NOT NULL
    AND (SELECT count(*) FROM public.aviso_solicitud AS s WHERE s.cliente_id = v_cliente
          AND s.emitida_en > v_ahora - interval '24 hours') < 20
    AND (SELECT count(*) FROM public.aviso_tope AS t WHERE t.numero_huella = p_numero_huella AND t.clase = 'codigo'
          AND t.en > v_ahora - interval '24 hours') < 5
    AND (SELECT count(*) FROM public.aviso_tope AS t WHERE t.numero_huella = p_numero_huella AND t.clase = 'fallo'
          AND t.en > v_ahora - interval '24 hours') < 15
    AND (SELECT count(*) FROM public.aviso_tope AS t WHERE t.clase = 'codigo'
          AND t.en > v_ahora - interval '24 hours') < 100;

  -- La huella guardada suma la del número, que la web no conoce. La del señuelo es al azar.
  UPDATE public.aviso_solicitud AS s SET estado = 'enviada', numero_huella = p_numero_huella, ultimos = p_ultimos,
    codigo_huella = CASE WHEN v_real THEN pg_catalog.sha256(p_codigo_huella || p_numero_huella)
      ELSE pg_catalog.sha256(pg_catalog.convert_to(
        pg_catalog.gen_random_uuid()::text || pg_catalog.gen_random_uuid()::text, 'UTF8')) END,
    emitida_en = v_ahora, vence_en = v_ahora + interval '10 minutes'
  WHERE s.id = p_solicitud;
  IF v_real THEN
    INSERT INTO public.aviso_tope (numero_huella, clase) VALUES (p_numero_huella, 'codigo');
  END IF;
  RETURN v_real;
END
$$;
REVOKE ALL ON FUNCTION vs010_aviso_emitir(uuid, bytea, text, bytea) FROM PUBLIC;

-- Evalúa lo escrito en el cliente activo, en orden. Vale la hora en que se escribió, no la de ahora.
CREATE FUNCTION vs010_aviso_evaluar() RETURNS integer
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp
  AS $$
DECLARE
  v_cliente constant uuid := public.vs010_cliente_actual();
  v_i record;
  v_s public.aviso_solicitud%ROWTYPE;
  v_vieja public.aviso_destino%ROWTYPE;
  v_ahora timestamptz;
  v_fallos bigint;
  v_del_numero bigint;
  v_accion text;
  v_n integer := 0;
BEGIN
  IF v_cliente IS NULL THEN
    RAISE EXCEPTION 'vs010: no hay un cliente activo' USING ERRCODE = 'insufficient_privilege';
  END IF;
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('vs010:aviso-topes', 0));
  FOR v_i IN SELECT i.id, i.solicitud_id, i.usuario_id, i.codigo_huella, i.escrito_en FROM public.aviso_intento AS i
             WHERE i.cliente_id = v_cliente AND i.evaluado_en IS NULL ORDER BY i.escrito_en, i.id
             -- Con tope: la pasada tiene plazo y retiene el candado global. Lo que sobra sale en la siguiente.
             LIMIT 200 LOOP
    -- Antes de escribir nada: una baja o un apagado en curso se esperan.
    PERFORM 1 FROM public.usuario AS u WHERE u.id = v_i.usuario_id AND u.estado = 'activo' FOR SHARE;
    CONTINUE WHEN NOT FOUND;
    PERFORM 1 FROM public.cliente AS c WHERE c.id = v_cliente AND c.estado = 'activo' FOR SHARE;
    CONTINUE WHEN NOT FOUND;
    -- Tomada por un alta de la web: se salta, sin marcar el intento, y sale en la siguiente.
    PERFORM 1 FROM public.aviso_solicitud AS s WHERE s.id = v_i.solicitud_id FOR NO KEY UPDATE SKIP LOCKED;
    CONTINUE WHEN NOT FOUND;
    v_ahora := pg_catalog.clock_timestamp();
    UPDATE public.aviso_intento AS i SET evaluado_en = v_ahora WHERE i.id = v_i.id;
    CONTINUE WHEN NOT FOUND;
    v_n := v_n + 1;
    SELECT * INTO v_s FROM public.aviso_solicitud AS s
    WHERE s.id = v_i.solicitud_id AND s.estado = 'enviada';
    CONTINUE WHEN NOT FOUND;
    CONTINUE WHEN v_i.escrito_en < v_s.emitida_en OR v_i.escrito_en > v_s.vence_en;

    SELECT coalesce(sum(5 - s.restantes), 0) INTO v_fallos FROM public.aviso_solicitud AS s
    WHERE s.usuario_id = v_i.usuario_id AND s.emitida_en > v_ahora - interval '1 hour';
    SELECT count(*) INTO v_del_numero FROM public.aviso_tope AS t WHERE t.numero_huella = v_s.numero_huella
      AND t.clase = 'fallo' AND t.en > v_ahora - interval '24 hours';

    IF v_fallos >= 10 THEN
      UPDATE public.aviso_solicitud AS s SET estado = 'muchos', codigo_huella = NULL WHERE s.id = v_s.id;
    ELSIF v_del_numero < 15
        AND pg_catalog.sha256(v_i.codigo_huella || v_s.numero_huella) = v_s.codigo_huella THEN
      -- Otro número que el vigente: el anterior queda para un último mensaje.
      SELECT * INTO v_vieja FROM public.aviso_destino AS d
      WHERE d.cliente_id = v_cliente AND d.usuario_id = v_i.usuario_id FOR UPDATE;
      v_accion := CASE WHEN NOT FOUND THEN 'AVISOS_ENCENDIDOS'
        WHEN v_vieja.numero_huella <> v_s.numero_huella THEN 'AVISO_NUMERO_CAMBIADO' ELSE 'AVISO_CONFIRMADO' END;
      IF FOUND AND v_vieja.numero_huella <> v_s.numero_huella THEN
        INSERT INTO public.aviso_despedida (cliente_id, usuario_id, numero_sobre, llave_version, numero_huella,
          creada_en, vence_en)
        VALUES (v_cliente, v_i.usuario_id, v_vieja.numero_sobre, v_vieja.llave_version, v_vieja.numero_huella,
          v_ahora, v_ahora + interval '24 hours');
      END IF;
      -- Volvió a confirmarse: ya no hay de qué despedirse.
      DELETE FROM public.aviso_despedida AS d WHERE d.numero_huella = v_s.numero_huella;
      INSERT INTO public.aviso_destino AS d (cliente_id, usuario_id, numero_sobre, llave_version, ultimos,
        numero_huella, aceptacion_id, confirmado_en)
      VALUES (v_cliente, v_i.usuario_id, v_s.numero_sobre, v_s.llave_version, v_s.ultimos, v_s.numero_huella,
        v_s.aceptacion_id, v_ahora)
      ON CONFLICT (cliente_id, usuario_id) DO UPDATE SET numero_sobre = excluded.numero_sobre,
        llave_version = excluded.llave_version, ultimos = excluded.ultimos, numero_huella = excluded.numero_huella,
        aceptacion_id = excluded.aceptacion_id, confirmado_en = excluded.confirmado_en;
      UPDATE public.aviso_solicitud AS s SET estado = 'confirmada', codigo_huella = NULL WHERE s.id = v_s.id;
      INSERT INTO public.auditoria_cuenta (usuario_id, accion) VALUES (v_i.usuario_id, v_accion);
      INSERT INTO public.auditoria (cliente_id, actor_id, accion)
      VALUES (v_cliente, v_i.usuario_id, 'AVISO_CONFIRMADO');
    ELSE
      -- Con el número sobre su tope se cuenta como cualquier fallo: así no delata dónde se juntaron los otros.
      UPDATE public.aviso_solicitud AS s SET restantes = s.restantes - 1,
        estado = CASE WHEN s.restantes = 1 THEN 'agotada' WHEN v_fallos >= 9 THEN 'muchos' ELSE s.estado END,
        codigo_huella = CASE WHEN s.restantes = 1 OR v_fallos >= 9 THEN NULL ELSE s.codigo_huella END
      WHERE s.id = v_s.id;
      IF v_s.numero_huella IS NOT NULL THEN
        INSERT INTO public.aviso_tope (numero_huella, clase) VALUES (v_s.numero_huella, 'fallo');
      END IF;
    END IF;
  END LOOP;
  -- El margen deja llegar lo escrito a tiempo que aún no confirmaba su transacción.
  -- La que aún tiene algo escrito a tiempo sin revisar no vence.
  UPDATE public.aviso_solicitud AS s SET estado = 'vencida', codigo_huella = NULL
  WHERE s.id IN (SELECT v.id FROM public.aviso_solicitud AS v
    WHERE v.cliente_id = v_cliente AND v.estado = 'enviada'
      AND v.vence_en < pg_catalog.clock_timestamp() - interval '30 seconds'
      AND NOT EXISTS (SELECT 1 FROM public.aviso_intento AS i
        WHERE i.solicitud_id = v.id AND i.evaluado_en IS NULL AND i.escrito_en <= v.vence_en)
    FOR NO KEY UPDATE SKIP LOCKED);
  RETURN v_n;
END
$$;
REVOKE ALL ON FUNCTION vs010_aviso_evaluar() FROM PUBLIC;

-- ---------------------------------------------------------------------------------------------------------------------
-- Apagar, los destinos y el último mensaje.

-- Vale en todos sus clientes. Devuelve nada: la web no nota en cuántos estaba. Queda constancia en el cliente desde el
-- que se apagó, y solo ahí; por eso exige uno en el que la persona pueda estar.
CREATE FUNCTION vs010_aviso_apagar() RETURNS void
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp
  AS $$
DECLARE
  v_usuario constant uuid := public.vs010_usuario_actual();
  v_cliente constant uuid := public.vs010_cliente_actual();
  v_ahora timestamptz;
BEGIN
  -- Más fuerte que FOR SHARE: espera a una solicitud o a un evaluar en curso de esta persona, y ellos a este.
  PERFORM 1 FROM public.usuario AS u WHERE u.id = v_usuario AND u.estado = 'activo' FOR NO KEY UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'vs010: no hay una persona activa' USING ERRCODE = 'insufficient_privilege';
  END IF;
  -- Después de la persona, como en las demás. Una baja en curso de este cliente se espera y aquí ya se ve.
  PERFORM 1 FROM public.cliente AS c WHERE c.id = v_cliente AND c.estado = 'activo' FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'vs010: no hay un cliente activo' USING ERRCODE = 'insufficient_privilege';
  END IF;
  UPDATE public.aviso_solicitud AS s SET estado = 'anulada', numero_sobre = NULL, llave_version = NULL, ultimos = NULL,
    numero_huella = NULL, codigo_huella = NULL
  WHERE s.usuario_id = v_usuario;
  v_ahora := pg_catalog.clock_timestamp();
  WITH borrados AS (
    DELETE FROM public.aviso_destino AS d WHERE d.usuario_id = v_usuario RETURNING d.*
  )
  INSERT INTO public.aviso_despedida (cliente_id, usuario_id, numero_sobre, llave_version, numero_huella, creada_en,
    vence_en)
  SELECT b.cliente_id, b.usuario_id, b.numero_sobre, b.llave_version, b.numero_huella, v_ahora,
    v_ahora + interval '24 hours' FROM borrados AS b;
  INSERT INTO public.auditoria_cuenta (usuario_id, accion) VALUES (v_usuario, 'AVISOS_APAGADOS');
  INSERT INTO public.auditoria (cliente_id, actor_id, accion) VALUES (v_cliente, v_usuario, 'AVISOS_APAGADOS');
END
$$;
REVOKE ALL ON FUNCTION vs010_aviso_apagar() FROM PUBLIC;

-- A quién se le escribe, ahora. El horario se entrega; no filtra.
CREATE FUNCTION vs010_aviso_destinos()
  RETURNS TABLE (usuario uuid, sobre jsonb, llave_version integer, desde text, hasta text)
  LANGUAGE plpgsql STABLE SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp
  AS $$
DECLARE
  v_cliente constant uuid := public.vs010_cliente_actual();
BEGIN
  IF v_cliente IS NULL THEN
    RAISE EXCEPTION 'vs010: no hay un cliente activo' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN QUERY SELECT d.usuario_id, d.numero_sobre, d.llave_version,
      pg_catalog.left(d.horario_desde::text, 5), pg_catalog.left(d.horario_hasta::text, 5)
    FROM public.aviso_destino AS d
    JOIN public.usuario AS u ON u.id = d.usuario_id AND u.estado = 'activo'
    JOIN public.usuario_cliente AS r ON r.cliente_id = d.cliente_id AND r.usuario_id = d.usuario_id
    WHERE d.cliente_id = v_cliente ORDER BY d.usuario_id;
END
$$;
REVOKE ALL ON FUNCTION vs010_aviso_destinos() FROM PUBLIC;

-- Un mensaje por número: de las vigentes con la misma huella, sean de quien sean, solo la más antigua.
CREATE FUNCTION vs010_aviso_despedidas()
  RETURNS TABLE (id uuid, usuario uuid, sobre jsonb, llave_version integer)
  LANGUAGE plpgsql STABLE SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp
  AS $$
DECLARE
  v_cliente constant uuid := public.vs010_cliente_actual();
BEGIN
  IF v_cliente IS NULL THEN
    RAISE EXCEPTION 'vs010: no hay un cliente activo' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN QUERY SELECT d.id, d.usuario_id, d.numero_sobre, d.llave_version
    FROM public.aviso_despedida AS d
    JOIN public.usuario AS u ON u.id = d.usuario_id AND u.estado = 'activo'
    WHERE d.cliente_id = v_cliente AND d.vence_en > pg_catalog.now()
      AND NOT EXISTS (
        SELECT 1 FROM public.aviso_despedida AS o
        JOIN public.usuario AS ou ON ou.id = o.usuario_id AND ou.estado = 'activo'
        JOIN public.cliente AS oc ON oc.id = o.cliente_id AND oc.estado = 'activo'
        WHERE o.numero_huella = d.numero_huella AND o.vence_en > pg_catalog.now()
          AND (o.creada_en, o.id) < (d.creada_en, d.id))
    ORDER BY d.creada_en, d.id;
END
$$;
REVOKE ALL ON FUNCTION vs010_aviso_despedidas() FROM PUBLIC;

-- Enviado: se borra ese número en todos los clientes. Un id ajeno no hace nada.
CREATE FUNCTION vs010_aviso_despedida_cerrar(p_id uuid) RETURNS void
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp
  AS $$
DECLARE
  v_cliente constant uuid := public.vs010_cliente_actual();
BEGIN
  IF v_cliente IS NULL THEN
    RAISE EXCEPTION 'vs010: no hay un cliente activo' USING ERRCODE = 'insufficient_privilege';
  END IF;
  DELETE FROM public.aviso_despedida AS d WHERE d.numero_huella =
    (SELECT o.numero_huella FROM public.aviso_despedida AS o WHERE o.id = p_id AND o.cliente_id = v_cliente);
END
$$;
REVOKE ALL ON FUNCTION vs010_aviso_despedida_cerrar(uuid) FROM PUBLIC;

-- ---------------------------------------------------------------------------------------------------------------------
-- Las bajas borran en el acto y sin mensaje. Disparador propio: la baja de X y su comando no se tocan.

CREATE FUNCTION vs010_aviso_baja() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp
  AS $$
DECLARE
  -- La fila es de un cliente o de una persona.
  v_cliente uuid;
  v_usuario uuid;
BEGIN
  IF pg_catalog.current_setting('transaction_isolation') <> 'read committed' THEN
    RAISE EXCEPTION 'vs010: la baja solo se hace en READ COMMITTED: en otro nivel podría no ver un número recién puesto'
      USING ERRCODE = 'feature_not_supported';
  END IF;
  IF TG_TABLE_NAME = 'cliente' THEN v_cliente := NEW.id; ELSE v_usuario := NEW.id; END IF;
  DELETE FROM public.aviso_intento AS x WHERE x.cliente_id = v_cliente OR x.usuario_id = v_usuario;
  DELETE FROM public.aviso_solicitud AS x WHERE x.cliente_id = v_cliente OR x.usuario_id = v_usuario;
  DELETE FROM public.aviso_destino AS x WHERE x.cliente_id = v_cliente OR x.usuario_id = v_usuario;
  DELETE FROM public.aviso_despedida AS x WHERE x.cliente_id = v_cliente OR x.usuario_id = v_usuario;
  DELETE FROM public.aviso_aceptacion AS x WHERE x.cliente_id = v_cliente OR x.usuario_id = v_usuario;
  IF EXISTS (SELECT 1 FROM public.aviso_intento AS x WHERE x.cliente_id = v_cliente OR x.usuario_id = v_usuario)
     OR EXISTS (SELECT 1 FROM public.aviso_solicitud AS x WHERE x.cliente_id = v_cliente OR x.usuario_id = v_usuario)
     OR EXISTS (SELECT 1 FROM public.aviso_destino AS x WHERE x.cliente_id = v_cliente OR x.usuario_id = v_usuario)
     OR EXISTS (SELECT 1 FROM public.aviso_despedida AS x WHERE x.cliente_id = v_cliente OR x.usuario_id = v_usuario)
     OR EXISTS (SELECT 1 FROM public.aviso_aceptacion AS x WHERE x.cliente_id = v_cliente OR x.usuario_id = v_usuario)
  THEN
    RAISE EXCEPTION 'vs010: quedó algo de los avisos: la baja no se confirma';
  END IF;
  RETURN NULL;
END
$$;
REVOKE ALL ON FUNCTION vs010_aviso_baja() FROM PUBLIC;
CREATE TRIGGER usuario_baja_numero_aviso AFTER UPDATE OF estado ON usuario
  FOR EACH ROW WHEN (NEW.estado = 'baja' AND OLD.estado <> 'baja')
  EXECUTE FUNCTION vs010_aviso_baja();
-- Por nombre corre después de los otros tres de la baja de un cliente.
CREATE TRIGGER cliente_baja_numero_aviso AFTER UPDATE OF estado ON cliente
  FOR EACH ROW WHEN (NEW.estado = 'baja' AND OLD.estado = 'activo')
  EXECUTE FUNCTION vs010_aviso_baja();
