/** El contrato único con cualquier proveedor de modelo: otro entra sin tocar el clasificador. */

/** Dinero en nanodólares enteros seguros: nunca se suma con coma flotante. */
export type NanoUsd = number;

export type Esquema = Readonly<Record<string, unknown>>;

export interface Peticion {
  readonly sistema: string;
  /** Lo escribe un tercero: es dato, nunca instrucción. */
  readonly dato: string;
  readonly esquema: Esquema;
}

/** `terminada` en false: la respuesta se cortó y su texto no se usa. */
export type Respuesta = { readonly terminada: boolean; readonly texto: string };

export interface Medida {
  readonly duracionMs: number;
  readonly costo: NanoUsd;
}

export interface Proveedor {
  readonly nombre: string;
  readonly modelo: string;
  /**
   * Se llama antes de reservar. Si la petición nunca podría salir (no cabe en el modelo), lanza `ErrorIa`: así no cobra
   * ni cuenta como llamada. `pedir` repite la comprobación.
   */
  costoMaximo(peticion: Peticion): NanoUsd;
  /** Una llamada que falla lanza `ErrorIa`. */
  pedir(peticion: Peticion, senal: AbortSignal): Promise<{ respuesta: Respuesta; medida: Medida }>;
}
