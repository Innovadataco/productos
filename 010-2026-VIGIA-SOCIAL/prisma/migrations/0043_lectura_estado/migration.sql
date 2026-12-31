-- 010 · el turno de lectura, el estado de las relecturas y por dónde va cada fuente. La aplica vs010_migrador.

CREATE TABLE lectura_cliente (
  cliente_id                    uuid        NOT NULL,
  turno_id                      uuid,
  turno_vence_en                timestamptz,
  relectura_hora_hasta          timestamptz,
  relectura_hora_no_antes_de    timestamptz,
  -- Día UTC del último intento de la relectura a la hora. Con su aviso encendido solo se permite un intento al
  -- día: sin esta columna ese tope no se cumple.
  hora_dia                      date,
  hora_acierto_en               timestamptz,
  hora_sin_acierto_desde        date,
  relectura_dia                 date,
  dia_acierto_en                timestamptz,
  dia_sin_acierto_desde         date,
  seguidores_dia                date,
  seguidores_acierto_en         timestamptz,
  seguidores_sin_acierto_desde  date,
  -- La pausa de lo propio, aparte de la común: sus fallas seguidas, hasta cuándo espera, por qué y desde cuándo no
  -- se lee. Los motivos son solo los de una falla: límite, créditos y permiso van a la común.
  propio_fallas                 integer     NOT NULL DEFAULT 0,
  propio_hasta                  timestamptz,
  propio_motivo                 text,
  propio_sin_leer_desde         timestamptz,
  -- X pidió esperar en una lectura de cifras o de seguidores: antes de esta hora no se pide ninguna.
  extras_no_antes_de            timestamptz,
  CONSTRAINT lectura_cliente_propio_fallas_validas CHECK (propio_fallas BETWEEN 0 AND 1000),
  CONSTRAINT lectura_cliente_propio_motivo_valido CHECK (
    propio_motivo IN ('caida', 'respuesta_invalida', 'rechazo', 'interno')),
  CONSTRAINT lectura_cliente_propio_espera_entera CHECK ((propio_hasta IS NULL) = (propio_motivo IS NULL)),
  CONSTRAINT lectura_cliente_pkey PRIMARY KEY (cliente_id),
  CONSTRAINT lectura_cliente_turno_entero CHECK (num_nulls(turno_id, turno_vence_en) IN (0, 2)),
  CONSTRAINT lectura_cliente_cliente_id_fkey FOREIGN KEY (cliente_id)
    REFERENCES cliente (id) ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE TABLE lectura_fuente (
  cliente_id           uuid        NOT NULL,
  fuente               text        NOT NULL,
  marca                text,
  marca_en             timestamptz,
  desde_id             text,
  desde_fecha          timestamptz,
  por_pagina           integer,
  cursor               text,
  candidata            text,
  recibidas            integer,
  iniciado_en          timestamptz,
  vueltas              integer     NOT NULL,
  descartadas          integer     NOT NULL,
  -- Publicaciones que no pudieron guardarse: se cuentan y la lectura sigue. Se escribe con su página.
  apartadas            integer     NOT NULL DEFAULT 0,
  posible_hueco        boolean     NOT NULL,
  posible_hueco_en     timestamptz,
  historia_parcial     boolean     NOT NULL,
  historia_parcial_en  timestamptz,
  CONSTRAINT lectura_fuente_pkey PRIMARY KEY (cliente_id, fuente),
  CONSTRAINT lectura_fuente_fuente_valida CHECK (fuente IN ('menciones', 'propias')),
  CONSTRAINT lectura_fuente_recorrido_entero CHECK (
    (por_pagina IS NULL AND num_nonnulls(desde_id, desde_fecha, cursor, candidata, recibidas, iniciado_en) = 0)
    OR (num_nonnulls(por_pagina, recibidas, iniciado_en) = 3 AND num_nonnulls(desde_id, desde_fecha) = 1)),
  CONSTRAINT lectura_fuente_cursor_acotado CHECK (length(cursor) <= 2048),
  CONSTRAINT lectura_fuente_cuentas_validas CHECK (vueltas >= 0 AND descartadas >= 0 AND recibidas >= 0 AND apartadas >= 0),
  CONSTRAINT lectura_fuente_cliente_id_fkey FOREIGN KEY (cliente_id)
    REFERENCES cliente (id) ON DELETE RESTRICT ON UPDATE RESTRICT
);

ALTER TABLE lectura_cliente ENABLE ROW LEVEL SECURITY;
ALTER TABLE lectura_cliente FORCE ROW LEVEL SECURITY;
ALTER TABLE lectura_fuente ENABLE ROW LEVEL SECURITY;
ALTER TABLE lectura_fuente FORCE ROW LEVEL SECURITY;

CREATE POLICY lectura_cliente_inquilino_lee ON lectura_cliente FOR SELECT TO vs010_app, vs010_agente
  USING (cliente_id = (SELECT vs010_cliente_actual()));
CREATE POLICY lectura_cliente_inquilino_alta ON lectura_cliente FOR INSERT TO vs010_agente
  WITH CHECK (cliente_id = (SELECT vs010_cliente_actual()));
CREATE POLICY lectura_cliente_inquilino_cambio ON lectura_cliente FOR UPDATE TO vs010_agente
  USING (cliente_id = (SELECT vs010_cliente_actual()))
  WITH CHECK (cliente_id = (SELECT vs010_cliente_actual()));

CREATE POLICY lectura_fuente_inquilino_lee ON lectura_fuente FOR SELECT TO vs010_app, vs010_agente
  USING (cliente_id = (SELECT vs010_cliente_actual()));
CREATE POLICY lectura_fuente_inquilino_alta ON lectura_fuente FOR INSERT TO vs010_agente
  WITH CHECK (cliente_id = (SELECT vs010_cliente_actual()));
CREATE POLICY lectura_fuente_inquilino_cambio ON lectura_fuente FOR UPDATE TO vs010_agente
  USING (cliente_id = (SELECT vs010_cliente_actual()))
  WITH CHECK (cliente_id = (SELECT vs010_cliente_actual()));
