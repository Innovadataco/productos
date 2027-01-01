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

CREATE FUNCTION vs010_aviso_aceptacion_texto() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = pg_catalog, pg_temp
  AS $$
BEGIN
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
