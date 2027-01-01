/** Lo único que la web puede leer, columna por columna, preguntado a la base. Una de más la vería un SQL metido. */
import type { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, expect, test } from "vitest";
import { conectar } from "./apoyo/conexiones";
import { sinDejarRastro } from "./apoyo/transacciones";

/**
 * Lista cerrada: quien necesite otra columna la concede en `privilegios.sql` y la escribe aquí, con quién la usa.
 *
 * Ninguna consulta pide estas, y se dejan a propósito, porque solo muestran lo del cliente o la persona de la sesión:
 * `cliente_id` en las tablas donde la política ya lo filtra, `usuario_id` y `aceptacion_id` de `aviso_solicitud`,
 * `usuario_id` de `aviso_destino` y `creado_en` de `x_intento`.
 */
const LEE: Readonly<Record<string, string>> = {
  analisis_mencion: "cerrada_en cliente_id creada_en estado gravedad motivo postura publicacion_id tema ultimo_intento_en vence_en",
  aviso_destino: "cliente_id confirmado_en horario_desde horario_hasta ultimos usuario_id",
  aviso_solicitud: "aceptacion_id cliente_id estado id pedida_en restantes ultimos usuario_id vence_en",
  gasto_ciclo: "cliente_id fin inicio previo_micro servicio tope_propio_micro total_micro",
  gasto_reserva: "ciclo_inicio cliente_id costo_micro dia estado peor_micro propio servicio",
  lectura_fuente: "cliente_id dudoso_hasta fuente marca_en por_pagina posible_hueco",
  llave_cliente: "cliente_id destruida_en kid_maestra sobre version",
  parametro: "clave cliente_id id valor version",
  persona_vigilada: "cliente_id cuenta_x_id",
  publicacion: "autor_x_id cliente_id creada_en id leida_en origen vence_en",
  // Ningún archivo las lee: las miran las políticas de `usuario_cliente` y de los avisos.
  usuario: "estado id",
  usuario_cliente: "cliente_id usuario_id",
  x_autorizacion: "cliente_id confirmada_en creada_en cuenta_nombre cuenta_usuario cuenta_x_id estado id iniciada_por motivo orden revisar_en_x vence_en",
  x_cuenta: "cliente_id cuenta_x_id es_duena",
  x_estado: "cliente_id fallas freno_dia freno_proximo freno_sondeos hasta motivo",
  x_intento: "cliente_id creado_en id llave_version sesion_huella state_huella usuario_id vence_en verificador_sobre",
};

type Consulta = Pick<PrismaClient, "$queryRawUnsafe">;
let arranque: PrismaClient;
beforeAll(() => {
  arranque = conectar("ARRANQUE");
});
afterAll(() => arranque?.$disconnect());

const loQueLee = async (db: Consulta): Promise<Record<string, string>> => {
  const filas = await db.$queryRawUnsafe<Array<{ tabla: string; columnas: string }>>(
    `SELECT c.relname::text AS tabla, string_agg(a.attname::text, ' ' ORDER BY a.attname::text COLLATE "C") AS columnas
     FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
     JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
     WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p', 'v', 'm', 'f')
       AND has_column_privilege('vs010_app', c.oid, a.attnum, 'SELECT')
     GROUP BY c.relname`,
  );
  return Object.fromEntries(filas.map((f) => [f.tabla, f.columnas]));
};

const puede = async (rol: string, tabla: string, columna: string, verbo: string): Promise<boolean> => {
  const [fila] = await arranque.$queryRawUnsafe<Array<{ puede: boolean }>>(
    `SELECT has_column_privilege('${rol}', 'public.${tabla}', '${columna}', '${verbo}') AS puede`);
  return fila!.puede;
};

test("la web lee estas columnas y ninguna más", async () => {
  expect(await loQueLee(arranque)).toEqual(LEE);
});

test.each([
  ["GRANT SELECT (correo) ON usuario TO vs010_app", "usuario", "correo estado id"],
  ["GRANT SELECT ON auditoria TO vs010_app", "auditoria", "accion actor_id cliente_id detalle en id"],
  ["REVOKE SELECT (valor) ON parametro FROM vs010_app", "parametro", "clave cliente_id id version"],
])("mutación: con %s, la lista lo ve", async (sentencia, tabla, columnas) => {
  expect(await sinDejarRastro(arranque, sentencia, loQueLee)).toEqual({ ...LEE, [tabla]: columnas });
});

test.each([
  ["el texto cifrado de una publicación", "publicacion", "texto_sobre"],
  ["el id de X de una publicación", "publicacion", "x_id"],
  ["el correo", "usuario", "correo"],
  ["el nombre del cliente", "cliente", "nombre"],
  ["la auditoría", "auditoria", "detalle"],
  ["los códigos que escribió", "aviso_intento", "id"],
])("la web no lee %s", async (_que, tabla, columna) => {
  expect(await puede("vs010_app", tabla, columna, "SELECT")).toBe(false);
});

test.each(["vs010_app", "vs010_agente", "vs010_ingreso"])("%s no inventa registros de auditoría", async (rol) => {
  expect(await puede(rol, "auditoria", "accion", "INSERT")).toBe(false);
});
