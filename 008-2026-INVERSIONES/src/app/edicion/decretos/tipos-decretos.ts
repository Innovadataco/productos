/**
 * Lo que /edicion/decretos le pasa a su formulario y a su historial: solo texto, números y booleanos, ya formateado en el
 * servidor (fechas ISO en los campos y «dd-mmm-aaaa» en el historial; los valores, en es-CO como los escribe el dueño).
 * Solo tipos: lo importan servidor y cliente.
 */
export type TipoDecretoEditable = "ORDINARIO" | "EXTRAORDINARIO";
/** La moneda de un decreto (DIV-USD): el USD se guarda y se muestra sin convertir. */
export type MonedaEditable = "COP" | "USD";

export interface EspecieDecreto {
  readonly id: string;
  readonly nemotecnico: string;
}

/** Una cuota del formulario. `versionBase` es la versión vigente que vio el formulario (0 = todavía no se guardó). */
export interface CuotaEditable {
  readonly cuota: number;
  /** Como en la ficha: «44», «1.234,5». */
  readonly valor: string;
  /** AAAA-MM-DD (lo que lleva un `<input type="date">`). */
  readonly fechaEx: string;
  readonly fechaPago: string;
  readonly versionBase: number;
}

export interface DecretoEditable {
  /** El nemotécnico elegido; vacío = sin elegir. */
  readonly especie: string;
  readonly tipo: TipoDecretoEditable;
  readonly fechaAnuncio: string;
  readonly moneda: MonedaEditable;
  readonly referencia: string;
  readonly nota: string;
  readonly cuotas: readonly CuotaEditable[];
  /** Los números de las cuotas anuladas del decreto: no se pintan, pero tampoco se reutilizan. */
  readonly reservadas: readonly number[];
  /** true = un decreto ya guardado, cargado para guardar su versión siguiente (su especie, tipo y anuncio no se cambian). */
  readonly existente: boolean;
}

export interface VersionVista {
  readonly id: string;
  /** «FICTICIA-A ord. 1 · v2» (extra. = extraordinario). */
  readonly etiqueta: string;
  readonly estado: "VIGENTE" | "REEMPLAZADA" | "ANULADA";
  /** Solo en «Reemplazada»: el día del retiro, «20-ene-2027». */
  readonly reemplazadaEl: string | null;
  /** «$ 44»; un decreto en USD, «US$ 0,20» (sin convertir). */
  readonly valor: string;
  readonly fechaEx: string;
  /** «12-ene-2027 09:10», hora de Colombia. */
  readonly registrada: string;
  /** «Dueño» o «—». */
  readonly por: string;
  readonly nota: string | null;
  /** El valor de ?cargar= que abre el decreto en el formulario (solo en las versiones vigentes). */
  readonly cargar: string | null;
}

/** Una cuota vigente que se puede anular: lo que hace falta para pedirlo (la anulación repite sus valores). */
export interface CuotaAnulable {
  readonly id: string;
  readonly etiqueta: string;
  readonly decreto: { readonly especie: string; readonly tipo: TipoDecretoEditable; readonly fechaAnuncio: string; readonly moneda: MonedaEditable; readonly referencia: string };
  readonly cuota: CuotaEditable;
}

export interface DatosEdicionDecretos {
  readonly especies: readonly EspecieDecreto[];
  readonly formulario: DecretoEditable;
  readonly historial: readonly VersionVista[];
  readonly anulables: readonly CuotaAnulable[];
  /** De ?guardada=: lo que acaba de pasar. */
  readonly guardada: "GUARDADA" | "SIN_CAMBIOS" | null;
}
