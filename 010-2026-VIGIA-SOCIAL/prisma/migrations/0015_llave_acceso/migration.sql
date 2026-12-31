-- 010 · llaves de acceso y con cuál se abrió cada sesión. La aplica vs010_migrador.
-- Ningún rol de servicio toca estas tablas: todo pasa por funciones.

CREATE TABLE llave_acceso (
  id            uuid        NOT NULL DEFAULT gen_random_uuid(),
  usuario_id    uuid        NOT NULL,
  credencial    bytea       NOT NULL,
  clave_publica bytea       NOT NULL,
  -- Número COSE: -7 (ES256), -8 (EdDSA) o -257 (RS256). Los de src/acceso/webauthn.ts.
  algoritmo     integer     NOT NULL,
  contador      bigint      NOT NULL,
  -- El identificador de la persona en su equipo (userHandle). Al azar: no dice quién es.
  identificador bytea       NOT NULL,
  rp_id         text        NOT NULL,
  equipo        text        NOT NULL,
  sincronizable boolean     NOT NULL,
  creada_en     timestamptz NOT NULL DEFAULT transaction_timestamp(),
  ultimo_uso    timestamptz,
  revocada_en   timestamptz,
  CONSTRAINT llave_acceso_pkey PRIMARY KEY (id),
  CONSTRAINT llave_acceso_credencial_largo CHECK (octet_length(credencial) BETWEEN 1 AND 1023),
  CONSTRAINT llave_acceso_clave_publica_presente CHECK (octet_length(clave_publica) > 0),
  CONSTRAINT llave_acceso_algoritmo_lista CHECK (algoritmo IN (-7, -8, -257)),
  CONSTRAINT llave_acceso_contador_positivo CHECK (contador >= 0),
  -- Lo más que cabe en el contador de WebAuthn (4 bytes): uno mayor no lo mandó un equipo.
  CONSTRAINT llave_acceso_contador_tope CHECK (contador <= 4294967295),
  CONSTRAINT llave_acceso_identificador_32 CHECK (octet_length(identificador) = 32),
  CONSTRAINT llave_acceso_rp_id_presente CHECK (rp_id <> ''),
  CONSTRAINT llave_acceso_equipo_lista CHECK (equipo IN ('celular', 'computador')),
  CONSTRAINT llave_acceso_usuario_id_fkey FOREIGN KEY (usuario_id)
    REFERENCES usuario (id) ON DELETE RESTRICT ON UPDATE RESTRICT
);
CREATE UNIQUE INDEX llave_acceso_credencial_key ON llave_acceso (credencial);
CREATE INDEX llave_acceso_usuario_id_idx ON llave_acceso (usuario_id);
CREATE INDEX llave_acceso_identificador_idx ON llave_acceso (identificador);

-- De una llave solo cambian el contador (hacia arriba), el último uso y la revocación, que no se deshace.
CREATE FUNCTION vs010_llave_no_cambia() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = pg_catalog, pg_temp
  AS $$
BEGIN
  IF NEW.id IS DISTINCT FROM OLD.id
     OR NEW.usuario_id IS DISTINCT FROM OLD.usuario_id
     OR NEW.credencial IS DISTINCT FROM OLD.credencial
     OR NEW.clave_publica IS DISTINCT FROM OLD.clave_publica
     OR NEW.algoritmo IS DISTINCT FROM OLD.algoritmo
     OR NEW.identificador IS DISTINCT FROM OLD.identificador
     OR NEW.rp_id IS DISTINCT FROM OLD.rp_id
     OR NEW.equipo IS DISTINCT FROM OLD.equipo
     OR NEW.sincronizable IS DISTINCT FROM OLD.sincronizable
     OR NEW.creada_en IS DISTINCT FROM OLD.creada_en
     OR NEW.contador < OLD.contador
     OR (OLD.revocada_en IS NOT NULL AND NEW.revocada_en IS DISTINCT FROM OLD.revocada_en) THEN
    RAISE EXCEPTION 'una llave no se cambia ni revive';
  END IF;
  RETURN NEW;
END
$$;
REVOKE ALL ON FUNCTION vs010_llave_no_cambia() FROM PUBLIC;
CREATE TRIGGER llave_acceso_no_cambia BEFORE UPDATE ON llave_acceso
  FOR EACH ROW EXECUTE FUNCTION vs010_llave_no_cambia();

ALTER TABLE llave_acceso ENABLE ROW LEVEL SECURITY;
ALTER TABLE llave_acceso FORCE ROW LEVEL SECURITY;
CREATE POLICY llave_acceso_migrador_lee ON llave_acceso FOR SELECT TO vs010_migrador USING (true);
CREATE POLICY llave_acceso_migrador_alta ON llave_acceso FOR INSERT TO vs010_migrador WITH CHECK (true);
CREATE POLICY llave_acceso_migrador_cambio ON llave_acceso FOR UPDATE TO vs010_migrador USING (true) WITH CHECK (true);

-- Puede ser nula por las sesiones abiertas antes de esta migración; vs010_sesion_abrir la exige.
ALTER TABLE sesion ADD COLUMN llave_id uuid;
-- Esas se cierran: sin llave, revocar una no las alcanzaría.
UPDATE sesion SET cerrada_en = clock_timestamp() WHERE cerrada_en IS NULL AND vence_en > clock_timestamp();
ALTER TABLE sesion ADD CONSTRAINT sesion_llave_id_fkey FOREIGN KEY (llave_id)
  REFERENCES llave_acceso (id) ON DELETE RESTRICT ON UPDATE RESTRICT;

CREATE OR REPLACE FUNCTION vs010_sesion_sin_alargar() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp
  AS $$
BEGIN
  IF NEW.id IS DISTINCT FROM OLD.id
     OR NEW.usuario_id IS DISTINCT FROM OLD.usuario_id
     OR NEW.llave_id IS DISTINCT FROM OLD.llave_id
     OR NEW.creada_en IS DISTINCT FROM OLD.creada_en
     OR NEW.vence_en IS DISTINCT FROM OLD.vence_en
     OR NEW.inactividad_min IS DISTINCT FROM OLD.inactividad_min
     OR (OLD.cerrada_en IS NOT NULL AND NEW.cerrada_en IS NULL)
     OR NEW.ultimo_uso < OLD.ultimo_uso THEN
    RAISE EXCEPTION 'una sesión no se alarga ni se reabre';
  END IF;
  RETURN NEW;
END
$$;
