/**
 * Lo que va ANTES de la transacción de baja de un cliente: cortar el uso del permiso y retirarlo en X. La base (0049)
 * rechaza la baja si queda algo sin un retiro realmente enviado, así que olvidar esta llamada no pasa callado.
 */

export interface AlmacenBaja {
  /** Como migrador: borra los intentos y deja toda conexión cerrada o por retirar, sin espera. */
  cortar(): Promise<void>;
  /** Las que siguen por retirar, y cuántas tiene tomadas otro proceso. */
  pendientes(): Promise<{ readonly total: number; readonly ocupadas: number }>;
}

export interface DepsBaja {
  readonly almacen: AlmacenBaja;
  /** La única cola de retiros (`retirarPendientes`), con las piezas del agente. */
  readonly retirar: () => Promise<void>;
}

export type ResultadoDeBaja = "nada" | "retirada" | "pendiente" | "ocupada";

export async function retirarParaBaja(d: DepsBaja): Promise<ResultadoDeBaja> {
  await d.almacen.cortar();
  if ((await d.almacen.pendientes()).total === 0) return "nada";
  await d.retirar();
  const { total, ocupadas } = await d.almacen.pendientes();
  if (total === 0) return "retirada";
  return ocupadas > 0 ? "ocupada" : "pendiente";
}
