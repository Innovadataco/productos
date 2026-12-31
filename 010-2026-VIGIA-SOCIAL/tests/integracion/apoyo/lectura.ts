/** Siembra de lo leído de dos clientes inventados, escrita por el superusuario (salta políticas y permisos). */
import type { PrismaClient } from "@prisma/client";

export const TABLAS_DE_LECTURA = [
  "publicacion",
  "publicacion_tercero",
  "publicacion_huella",
  "publicacion_cifras",
  "cuenta_seguidores",
  "lectura_cliente",
  "lectura_fuente",
] as const;

/** Cuántas filas tiene el cliente en cada tabla. */
export async function contarLectura(arranque: PrismaClient, cliente: string): Promise<Record<string, number>> {
  const cuentas = await Promise.all(
    TABLAS_DE_LECTURA.map(async (tabla) => {
      const [fila] = await arranque.$queryRawUnsafe<Array<{ n: number }>>(
        `SELECT count(*)::int AS n FROM ${tabla} WHERE cliente_id = '${cliente}'`,
      );
      return [tabla, fila!.n] as const;
    }),
  );
  return Object.fromEntries(cuentas);
}

const SOBRE = `'{"v":1,"kid":"v1","iv":"aXY=","tag":"dGFn","ct":"Y3Q="}'::jsonb`;
/** Ocho días de lecturas de cifras por publicación. */
export const LECTURAS_DE_CIFRAS = 8;

/**
 * `propias` publicaciones propias con sus cifras, `menciones` (la mitad vencidas), un id de tercero por propia, una
 * huella por mención, los seguidores de 8 días, el turno y las dos fuentes.
 */
export async function sembrarLectura(
  arranque: PrismaClient,
  cliente: string,
  { propias, menciones }: { readonly propias: number; readonly menciones: number },
): Promise<void> {
  const c = `'${cliente}'::uuid`;
  for (const sentencia of [
    `INSERT INTO publicacion (id, cliente_id, x_id, origen, tipo, creada_en, texto_sobre, llave_version)
     SELECT gen_random_uuid(), ${c}, n::text, 'propia', 'original', now() - interval '1 day', ${SOBRE}, 1
     FROM generate_series(1, ${propias}) n`,
    `INSERT INTO publicacion (id, cliente_id, x_id, origen, autor_x_id, tipo, creada_en, leida_en, vence_en,
       texto_sobre, llave_version)
     SELECT gen_random_uuid(), ${c}, (1000000 + n)::text, 'mencion', '200', 'original', now() - interval '5 days',
       now() - interval '4 days', now() + (CASE WHEN n % 2 = 0 THEN -1 ELSE 1 END) * interval '1 day', ${SOBRE}, 1
     FROM generate_series(1, ${menciones}) n`,
    `INSERT INTO publicacion_tercero (cliente_id, publicacion_id, responde_a_x_id, vence_en)
     SELECT cliente_id, id, '95', now() + interval '1 day' FROM publicacion WHERE cliente_id = ${c} AND origen = 'propia'`,
    `INSERT INTO publicacion_huella (cliente_id, huella, motivo, vence_en)
     SELECT cliente_id, sha256(x_id::bytea), 'leida', vence_en FROM publicacion WHERE cliente_id = ${c} AND origen = 'mencion'`,
    `INSERT INTO publicacion_cifras (cliente_id, publicacion_id, leida_en, vistas, me_gusta, reposts, citas, respuestas)
     SELECT cliente_id, id, now() - d * interval '1 day', 5, 4, 3, 2, 1
     FROM publicacion, generate_series(1, ${LECTURAS_DE_CIFRAS}) d WHERE cliente_id = ${c}`,
    `INSERT INTO cuenta_seguidores (cliente_id, dia, seguidores, leida_en)
     SELECT ${c}, current_date - d, 10, now() FROM generate_series(1, 8) d`,
    `INSERT INTO lectura_cliente (cliente_id) VALUES (${c})`,
    `INSERT INTO lectura_fuente (cliente_id, fuente, vueltas, descartadas, posible_hueco, historia_parcial)
     VALUES (${c}, 'menciones', 0, 0, false, false), (${c}, 'propias', 0, 0, false, false)`,
  ]) {
    await arranque.$executeRawUnsafe(sentencia);
  }
}
