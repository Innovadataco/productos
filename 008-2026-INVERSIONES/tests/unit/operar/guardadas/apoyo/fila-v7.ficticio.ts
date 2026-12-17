// E3b (a) A0 · ayuda de las pruebas de la fila v7 (no es una prueba): una fila v7 válida («veredicto-v7» con «senales-v3») armada de la v6, con la `banda` en las entradas, las 7 señales y la huella recalculada. Datos inventados.
// Los literales son a propósito (la prueba no depende de las constantes que se cambian).
import { huellaSimulacion } from "@/operar/guardadas/huella";
import type { ValorHistoria } from "@/operar/senales/tipos";
import { filaV6, UMBRALES_FICTICIOS } from "./fila-v6.ficticio";
import { copiaJson } from "./fila-v5.ficticio";

export const SENALES_DE_LA_V7 = "senales-v3";
export const VEREDICTO_V7 = "veredicto-v7";
/** La clave del pedido con la marca «escrito por Jelk» y su valor (src/operar/pantalla/marca-precio-escrito.ts). */
export const CLAVE_MARCA = "precioActualEscritoPorDueno";
export const VALOR_MARCA = "SI";

const U = (valor: string, unidad: "dias" | "%") => ({ valor, unidad }) as const;

/** Tipado con `ValorHistoria`: si el tipo del dominio cambia, esta ayuda deja de compilar y avisa que la forma de la fila también tiene que seguirlo (formas-valor.ts). */
export const VALOR_HISTORIA_FICTICIO: ValorHistoria = {
  cierresEnVentana: 231,
  maximo52: { precio: "2250", dia: "2026-10-01" },
  minimo52: { precio: "1800", dia: "2026-03-02" },
  media50: "2150.5",
  media200: "2100.25",
  distanciaMaximoPct: "2.2222",
  distanciaMinimoPct: "22.5556",
  distanciaMedia50Pct: "2.5",
  distanciaMedia200Pct: "5",
  extremoCercano: "MAXIMO",
  distanciaCercanaPct: "2.2222",
  fueraDelRango: false,
};

/** Las siete de la v7 tal como se guardan: las de la v6 más `historia` (entre ganancia real y tendencia) y las puntas con el estado de la banda. */
export const LISTA_V7_FICTICIA = [
  {
    clave: "dividendo",
    estado: "AVISO",
    valor: { fechaEx: "2027-06-17", dias: 5, fechaPago: "2027-06-24", valorPorAccion: "50", total: "500", acciones: "10", antesDeLaEx: "LO_RECIBE_SI_COMPRA_ANTES", moneda: "COP", cobra: "POR_VERIFICAR" },
    umbral: U("7", "dias"),
    motivoSinDato: null,
  },
  { clave: "comision", estado: "SIN_AVISO", valor: { total: "330.0000", pct: "0.3000", cantidadDesde: { tipo: "DESDE", cantidad: "1200" } }, umbral: U("1", "%"), motivoSinDato: null },
  { clave: "no-perder", estado: "INFORMATIVA", valor: { precio: "2207", distanciaPct: "0.3000" }, umbral: null, motivoSinDato: null },
  { clave: "ganancia-real", estado: "INFORMATIVA", valor: { aplica: false, nota: "NO_APLICA_EN_COMPRA" }, umbral: null, motivoSinDato: null },
  { clave: "historia", estado: "AVISO", valor: VALOR_HISTORIA_FICTICIO, umbral: U("10", "%"), motivoSinDato: null },
  { clave: "tendencia", estado: "SIN_DATO", valor: null, umbral: null, motivoSinDato: "HISTORIA_INSUFICIENTE" },
  {
    clave: "puntas",
    estado: "AVISO",
    valor: { compra: "2200", venta: "2210", diferencia: "10", medio: "2205", diferenciaPct: "0.4535", hora: "10:15", banda: "REVISADA" },
    umbral: U("0.5", "%"),
    motivoSinDato: null,
  },
] as const;

/** La misma lista con el estado de la banda de las puntas cambiado (REVISADA o SIN_PRECIO_TRII): la coherencia con `entradas.banda.precioTrii` la exige la lectura. */
export const conBandaEnPuntas = (estado: string, lista: readonly Record<string, any>[] = LISTA_V7_FICTICIA): readonly Record<string, any>[] =>
  lista.map((l) => (l.clave === "puntas" && l.valor !== null ? { ...l, valor: { ...l.valor, banda: estado } } : l));

/** Lo de la banda cuando el dueño escribió el precio de trii (marca puesta): coincide con `precioActual` de las entradas del apoyo. */
export const BANDA_CON_PRECIO = { precioTrii: { precio: "2199.000000", escritoPorJelk: true }, bandaPct: "10", toleranciaPct: "0.5" } as const;
/** Lo de la banda sin la marca: no hay precio de trii que cuente; la banda y la tolerancia son las de la fila de umbrales. */
export const BANDA_SIN_PRECIO = { precioTrii: null, bandaPct: "10", toleranciaPct: "0.5" } as const;

type Cambios = {
  readonly lista?: readonly unknown[];
  readonly umbrales?: unknown;
  readonly senales?: string;
  readonly veredicto?: string;
  /** La `banda` de las entradas; `AUSENTE` quita la clave. */
  readonly banda?: unknown;
  readonly recibidas?: Readonly<Record<string, string>>;
  readonly precioActual?: string | null;
};
export const AUSENTE = Symbol("ausente");

/** La fila v7, con la huella recalculada desde las partes. Por omisión: el precio de trii escrito por el dueño (marca en `recibidas`), la banda con su precio y las puntas REVISADA; con `banda` sin precio de trii, las puntas salen SIN_PRECIO_TRII. */
export function filaV7(cambios: Cambios = {}) {
  const f = copiaJson(filaV6({ ...("umbrales" in cambios ? { umbrales: cambios.umbrales } : {}) })) as unknown as Record<string, any>;
  const conMarca = !("banda" in cambios) || (cambios.banda !== AUSENTE && (cambios.banda as { precioTrii?: unknown } | null)?.precioTrii !== null);
  f.entradas = {
    ...f.entradas,
    ...("precioActual" in cambios ? { precioActual: cambios.precioActual } : {}),
    recibidas: { ...f.entradas.recibidas, ...(conMarca ? { [CLAVE_MARCA]: VALOR_MARCA } : {}), ...cambios.recibidas },
  };
  if (cambios.banda !== AUSENTE) f.entradas.banda = copiaJson("banda" in cambios ? cambios.banda : BANDA_CON_PRECIO);
  f.versiones = { ...f.versiones, veredicto: cambios.veredicto ?? VEREDICTO_V7, senales: cambios.senales ?? SENALES_DE_LA_V7, umbrales: "umbrales" in cambios ? cambios.umbrales : { ...UMBRALES_FICTICIOS } };
  f.resultado = { ...f.resultado, senales: { version: cambios.senales ?? SENALES_DE_LA_V7, lista: copiaJson(cambios.lista ?? (conMarca ? LISTA_V7_FICTICIA : conBandaEnPuntas("SIN_PRECIO_TRII"))), historia: { usados: 3, noVerificados: 1 } } };
  f.huella = huellaSimulacion({ formato: f.formato, entradas: f.entradas, precio: f.precio, versiones: f.versiones });
  return f;
}

/** La línea `historia` sin dato (como sale sin fila de umbrales): el relleno mínimo para llevar una lista de seis líneas (v5/v6) a las siete de la v7. */
export const LINEA_HISTORIA_SIN_DATO = { clave: "historia", estado: "SIN_DATO", color: "NEUTRO", valor: null, umbral: null, motivoSinDato: "SIN_UMBRALES" } as const;

/** Las puntas de la v7 llevan el estado de la banda; las de seis líneas no: se le pone `SIN_PRECIO_TRII` si trae valor y no la trae. */
const conBanda = <T extends { readonly clave: string }>(l: T): T => {
  const v = (l as { valor?: unknown }).valor;
  return l.clave === "puntas" && v !== null && typeof v === "object" && !("banda" in v) ? { ...l, valor: { ...v, banda: "SIN_PRECIO_TRII" } } : l;
};

/** La línea `historia` sin dato por historia corta, CON su umbral (para las listas que sí citan la fila de umbrales: una señal con umbral cita siempre el suyo). */
export const LINEA_HISTORIA_CORTA = { clave: "historia", estado: "SIN_DATO", color: "NEUTRO", valor: null, umbral: { valor: "10", unidad: "%" }, motivoSinDato: "HISTORIA_INSUFICIENTE" } as const;

/**
 * Lleva una lista de seis líneas a las siete de la v7 (historia entre ganancia real y tendencia, y la banda en las puntas); si ya trae `historia`, la deja igual.
 * La historia que agrega es coherente con la lista: SIN_UMBRALES si ninguna línea cita umbral (lista sin fila de umbrales), HISTORIA_INSUFICIENTE si alguna lo cita.
 */
export const a7Lineas = <T extends { readonly clave: string }>(lista: readonly T[]): readonly (T | typeof LINEA_HISTORIA_SIN_DATO | typeof LINEA_HISTORIA_CORTA)[] => {
  if (lista.some((l) => l.clave === "historia")) return lista;
  const cita = lista.some((l) => (l as { umbral?: unknown }).umbral != null);
  const historia = cita ? LINEA_HISTORIA_CORTA : LINEA_HISTORIA_SIN_DATO;
  return lista.flatMap((l) => (l.clave === "tendencia" ? [historia, conBanda(l)] : [conBanda(l)]));
};
