-- 010 · lo que necesita la consulta de «Ahora». La aplica vs010_migrador.

-- «Se borraron sin analizar en las últimas 24 horas», sin recorrer los 90 días de análisis.
CREATE INDEX analisis_mencion_vencida_idx ON analisis_mencion (cliente_id, cerrada_en) WHERE estado = 'vencida';

-- Se saltó una página que no se entendió: pudo perderse algo de este momento o de antes, aunque sea reciente.
ALTER TABLE lectura_fuente ADD COLUMN dudoso_hasta timestamptz;

-- Deciden si hay alerta y qué se conserva: con ellos se puede apagar la alerta sin que se note. La web los lee, pero no
-- los escribe: `temas` lo pondrá un comando, que aún no existe, y los demás van en las variables del entorno.
-- Restrictiva: se suma a la política de alta, no la reemplaza.
CREATE POLICY parametro_de_la_alerta_cerrados ON parametro AS RESTRICTIVE FOR INSERT TO vs010_app
  WITH CHECK (clave NOT IN ('temas', 'alerta_autores', 'alerta_ventana_min', 'retencion_clasificacion_dias', 'retencion_texto_horas'));
