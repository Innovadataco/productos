-- 010 · lo propio (la fila de usuario y las relaciones) es solo del usuario activo, y el migrador puede cambiar el
-- estado de un usuario. La aplica vs010_migrador.

-- Sin recursión: la de usuario_cliente lee usuario, y la de usuario no lee ninguna tabla.
ALTER POLICY usuario_propio ON usuario
  USING (id = (SELECT vs010_usuario_actual()) AND estado = 'activo');

-- La subconsulta corre con las políticas de quien consulta, que ya ocultan al de baja; el estado se repite para que
-- las relaciones no dependan de cómo esté escrita la política de usuario.
ALTER POLICY usuario_cliente_propias ON usuario_cliente
  USING (usuario_id = (SELECT vs010_usuario_actual())
         AND EXISTS (SELECT 1 FROM usuario AS u WHERE u.id = usuario_cliente.usuario_id AND u.estado = 'activo'));

-- Un UPDATE con WHERE necesita además usuario_migrador_lee. Qué columnas puede cambiar lo dice privilegios.sql.
CREATE POLICY usuario_migrador_baja ON usuario FOR UPDATE TO vs010_migrador USING (true) WITH CHECK (true);
