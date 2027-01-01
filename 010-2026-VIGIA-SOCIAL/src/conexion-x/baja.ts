/**
 * Lo que va ANTES de la transacción de baja de un cliente: cortar el uso del permiso y retirarlo en X. La base (0049)
 * rechaza la baja si queda algo sin un retiro realmente enviado, así que olvidar esta llamada no pasa callado.
 */

export interface EstadoDeBaja {
  readonly porRetirar: number;
  /** De esas, las que tiene tomadas otro proceso. */
  readonly ocupadas: number;
  /** Alguna quedó sin confirmar en X. */
  readonly revisarEnX: boolean;
}

export interface AlmacenBaja {
  /** Como migrador: borra los intentos y deja toda conexión cerrada o por retirar, sin espera. Da sus ids. */
  cortar(): Promise<readonly string[]>;
  estado(ids: readonly string[]): Promise<EstadoDeBaja>;
}

export interface DepsBaja {
  readonly almacen: AlmacenBaja;
  /** La única cola de retiros (`retirarPendientes`), con las piezas del agente. */
  readonly retirar: () => Promise<void>;
}

/** `revisar_en_x`: quedó cerrada sin comprobar que el permiso dejó de servir. */
export type ResultadoDeBaja = "nada" | "retirada" | "revisar_en_x" | "pendiente" | "ocupada";

export async function retirarParaBaja(d: DepsBaja): Promise<ResultadoDeBaja> {
  const ids = await d.almacen.cortar();
  if (ids.length === 0) return "nada";
  await d.retirar();
  const { porRetirar, ocupadas, revisarEnX } = await d.almacen.estado(ids);
  if (porRetirar === 0) return revisarEnX ? "revisar_en_x" : "retirada";
  return ocupadas > 0 ? "ocupada" : "pendiente";
}
