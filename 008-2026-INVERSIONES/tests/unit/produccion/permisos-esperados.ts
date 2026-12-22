// Lo que inv_app recibe sobre los movimientos esperados (INV-SPEC-18; migración 20261222030000_movimientos_esperados): el SELECT general (GRANT SELECT ON ALL TABLES) y UN INSERT por columna
// con las de MOVIMIENTO_ESPERADO_INSERT (29 columnas), sin "calculadoEn" (la pone la base: inv_solo_retiro), sin "reemplazadoEn" (solo se actualiza: el retiro de la versión anterior), sin
// "movimientoRealId" (lo llena la SPEC 20; hoy CHECK IS NULL) y, desde F3c (revisión de base de datos B-5), sin "retencionDividendoId" (nada la escribe hoy; la SPEC 20 la concederá
// cuando la use), más el UPDATE solo de "reemplazadoEn". De parametro_esperados_version, inv_app solo lee. Nunca DELETE, TRUNCATE ni REFERENCES.
// inv_ia, inv_precios, inv_alertas e inv_lectura NO reciben nada de las dos tablas. No es una prueba (no termina en .test.ts).
import type { Permiso } from "./permisos-precios";

export const MOVIMIENTO_ESPERADO_COLUMNAS = [
  "id", "tipo", "clave", "version", "instrumentoId", "tipoDividendo", "fechaAnuncio", "cuota", "decretoId", "decretoVersion", "estado", "motivo", "fechaDerecho", "fechaPago", "cantidad",
  "cantidadFija", "monedaDecreto", "valorPorAccion", "bruto", "brutoCop", "retencionCop", "netoCop", "retencionOrigen", "retencionTasa", "retencionDividendoId", "trmValor", "trmDesde",
  "provisional", "parametrosVersionId", "calculoVersion", "movimientoRealId", "calculadoEn", "reemplazadoEn",
] as const;

/** Lo que nunca se inserta con inv_app: la hora (la base), el retiro (solo se actualiza), el movimiento real y el pago del que se aprendió la tasa (SPEC 20). */
export const MOVIMIENTO_ESPERADO_FUERA_DEL_INSERT = ["calculadoEn", "reemplazadoEn", "movimientoRealId", "retencionDividendoId"] as const;

export const MOVIMIENTO_ESPERADO_INSERT = MOVIMIENTO_ESPERADO_COLUMNAS.filter((c) => !(MOVIMIENTO_ESPERADO_FUERA_DEL_INSERT as readonly string[]).includes(c));

export const PERMISOS_APP_ESPERADOS: readonly Permiso[] = [
  { tabla: "movimiento_esperado", privilegio: "INSERT", columnas: MOVIMIENTO_ESPERADO_INSERT },
  { tabla: "movimiento_esperado", privilegio: "UPDATE", columnas: ["reemplazadoEn"] },
];

/** Los roles que NO tocan ninguna de las dos tablas. */
export const ROLES_SIN_ESPERADOS = ["inv_ia", "inv_precios", "inv_alertas", "inv_lectura"] as const;
