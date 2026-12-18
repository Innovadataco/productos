/**
 * D-038 · arma la fila de `simulacion_guardada` a partir de lo calculado. Puro: sin base ni reloj.
 * - Las columnas tipadas salen de lo MISMO que va al jsonb: nunca pueden diferir.
 * - Valida la FORMA antes de insertar con las reglas de los CHECK de la tabla: así un CHECK de Postgres no manda la fila al
 *   registro. Cada fallo lanza `ErrorFilaSimulacion` con un código y un campo fijos, SIN el valor recibido.
 * - Sin caracteres de control, marcas de dirección ni U+0000 (ni sustitutos sueltos, que Postgres no guarda) en ningún texto.
 * - Topes de tamaño con código propio, en octetos del texto del jsonb (como `octet_length(col::text)`).
 * - La regla del saldo (v1.81): el saldo va en la columna y en las entradas, y fija el origen de la caja; no altera nada más.
 */
import { jsonGuardado, huellaSimulacion, FORMATO_SIMULACION } from "./huella";
import { PATRON_CONTROLES } from "./json";
import { TOPE_VALOR_RECIBIDO } from "./recibidas";
import { VERSION_VEREDICTO } from "@/operar/decision/parametros";
import { CLAVE_PRECIO_ESCRITO, VALOR_PRECIO_ESCRITO } from "@/operar/pantalla/marca-precio-escrito";
import { ordenDeSenales } from "@/operar/senales/orden-senales";
import { esEstadoConUmbral, type EstadoSenal } from "@/operar/senales/tipos";
import { CIFRAS_ORDEN } from "@/operar/senales/cifras-orden";
import { LADO_DE_LA_ORDEN, type LadoSimulado } from "@/operar/simulador/tipos";
import { HORA, tieneUmbral, umbralCumple, valorCumpleForma } from "./formas-valor";
import { senalesDeVeredicto, traeBanda, traeSenales, traeUmbrales } from "./versiones-con-senales";
import { ESQUEMA_ENTRADAS_DUENO, motivosSinDatoDe, ESQUEMA_PRECIO_DUENO, ESQUEMA_RESULTADO_DUENO, ESQUEMA_VERSIONES_DUENO, salioDeCopiar, type EntradasDueno, type PartesDeLaFilaDueno, type PrecioDueno, type ResultadoDueno, type VersionesDueno } from "./dto-dueno";
import { clavesSobrantes, type Esquema } from "./esquema-claves";
import type { EntradasGuardadas, FilaSimulacion, JsonObjeto, JsonValor, PrecioUsado, ResultadoGuardado, VersionesGuardadas } from "./tipos";

export { FORMATO_SIMULACION };

export type CodigoErrorFila = "FORMA" | "CONTROL" | "TOPE_ENTRADAS" | "TOPE_PRECIO" | "TOPE_VERSIONES" | "TOPE_RESULTADO";

export interface TamanosResultado {
  readonly resultado: number;
  readonly tecnica: number;
  readonly practica: number;
  readonly decision: number;
}

/** La llave del constructor de la fila: del módulo, NO se exporta. Sin ella, `new (fila.constructor)(…)` no fabrica una fila. */
const LLAVE = Symbol("fila-validada");

/**
 * D-038 A1 · la fila que salió de `armarFila`. Una CLASE con un campo privado `#marca`: TypeScript quita los miembros `#` del tipo de un spread,
 * así que `{ ...fila, resultado }`, un literal con la misma forma o un valor tipado como `FilaSimulacion` NO compilan donde se pide `FilaValidada`;
 * y en ejecución `#marca in x` es falso para todos ellos (y para un `structuredClone`, que el tipo no distingue).
 * Congelada SOLO en el primer nivel (`Object.freeze(this)`): el congelado profundo de sus jsonb está pendiente (MEDIO).
 * El valor de la clase no se exporta (solo su tipo, `FilaValidada`): la única forma de obtener una instancia es `armarFila`.
 */
class FilaDeSimulacion implements FilaSimulacion {
  readonly #marca = true;
  readonly instrumentoId: string;
  readonly nemotecnico: string;
  readonly lado: FilaSimulacion["lado"];
  readonly cantidad: bigint;
  readonly precioLimite: string;
  readonly comisionista: FilaSimulacion["comisionista"];
  readonly saldo: string | null;
  readonly fuentePrecio: FilaSimulacion["fuentePrecio"];
  readonly precioUsado: string | null;
  readonly semilla: number;
  readonly trayectorias: number;
  readonly huella: string;
  readonly formato: string;
  readonly entradas: FilaSimulacion["entradas"];
  readonly precio: FilaSimulacion["precio"];
  readonly versiones: FilaSimulacion["versiones"];
  readonly resultado: FilaSimulacion["resultado"];

  constructor(llave: symbol, datos: FilaSimulacion) {
    if (llave !== LLAVE) throw new ErrorFilaSimulacion("FORMA", "fila");
    // Una por una (sin Object.assign): TypeScript revisa cada propiedad.
    this.instrumentoId = datos.instrumentoId;
    this.nemotecnico = datos.nemotecnico;
    this.lado = datos.lado;
    this.cantidad = datos.cantidad;
    this.precioLimite = datos.precioLimite;
    this.comisionista = datos.comisionista;
    this.saldo = datos.saldo;
    this.fuentePrecio = datos.fuentePrecio;
    this.precioUsado = datos.precioUsado;
    this.semilla = datos.semilla;
    this.trayectorias = datos.trayectorias;
    this.huella = datos.huella;
    this.formato = datos.formato;
    this.entradas = datos.entradas;
    this.precio = datos.precio;
    this.versiones = datos.versiones;
    this.resultado = datos.resultado;
    Object.freeze(this);
  }

  static esDeEstaClase(x: unknown): x is FilaDeSimulacion {
    return typeof x === "object" && x !== null && #marca in x;
  }
}

/**
 * La fila que devolvió `armarFila`. El único escritor (`insertarSimulacion`) solo acepta esta.
 * OJO: que compile NO prueba que sea la fila. El tipo bloquea el spread, un literal con la misma forma y un valor tipado `FilaSimulacion`;
 * `Object.assign`, `Object.create`, `structuredClone` y cualquier `any` compilan, y solo los para `esFilaValidada` en ejecución.
 */
export type FilaValidada = FilaDeSimulacion;

/** Verdadero solo para una instancia que fabricó `armarFila` (un spread, un literal o un clon, aunque iguales, no lo son). */
export function esFilaValidada(fila: unknown): fila is FilaValidada {
  return FilaDeSimulacion.esDeEstaClase(fila);
}

/** Un fallo de la fila. El mensaje es fijo: lleva el código y el campo, nunca lo recibido. */
export class ErrorFilaSimulacion extends Error {
  readonly code: CodigoErrorFila;
  readonly campo: string;
  /** Solo con TOPE_RESULTADO: los octetos (octetosJsonb) del resultado total, la técnica, la práctica y la decisión. Números, nunca contenido. */
  readonly tamanos?: TamanosResultado;
  constructor(code: CodigoErrorFila, campo: string, tamanos?: TamanosResultado) {
    super(`Simulación guardada inválida (${code} en ${campo}).`);
    this.name = "ErrorFilaSimulacion";
    this.code = code;
    this.campo = campo;
    if (tamanos !== undefined) this.tamanos = tamanos;
  }
}

/** Las cuatro partes de la fila: las anchas (filas viejas v2 y v3, de la familia) o las del DUEÑO (marcadas, solo las produce `copiar*`; `armarFilaDueno`). */
export interface PartesDeLaFila {
  readonly entradas: EntradasGuardadas | EntradasDueno;
  readonly precio: PrecioUsado | PrecioDueno;
  readonly versiones: VersionesGuardadas | VersionesDueno;
  readonly resultado: ResultadoGuardado | ResultadoDueno;
}

/** Las cuatro partes tal como llegan de la base (sin tipo): lo que valida la lectura, que no confía en la forma. */
export type PartesSinTipo = Readonly<Record<keyof PartesDeLaFila, unknown>>;
/** El saldo de unas entradas ya validadas (`validarEntradas` lo exige texto o null). */
const saldoDe = (entradas: unknown): string | null => (esObjeto(entradas) && typeof entradas.saldo === "string" ? entradas.saldo : null);

/** Tope de cada jsonb en octetos del texto (los CHECK de la tabla: 8 KiB, 4 KiB, 8 KiB y 64 KiB). */
export const TOPES_JSONB = { entradas: 8 * 1024, precio: 4 * 1024, versiones: 8 * 1024, resultado: 64 * 1024 } as const;
/** D-038 R8 · B2: tope de la decisión calculada que NO se envió y se guarda aparte en `resultado.decisionNoEnviada` (octetos del jsonb); pasado, va el marcador. */
export const TOPE_DECISION_NO_ENVIADA = 32 * 1024;
const MAX_ENTERO_PG = 2 ** 31 - 1;
const MAX_RECIBIDAS_CLAVES = 16;
const MAX_RECIBIDAS_CLAVE = 32;
const MAX_RECIBIDAS_VALOR = 256;
/** Tope del nemotécnico: el `char_length BETWEEN 1 AND 40` del CHECK de la tabla. */
export const MAX_NEMOTECNICO = 40;
/** Tope de trayectorias: el `BETWEEN 1 AND 100000` del CHECK de la tabla. */
export const MAX_TRAYECTORIAS = 100000;
const MAX_DEGRADADAS = 16;

const ID = /^[a-z0-9-]{1,64}$/;
const CANTIDAD = /^[1-9]\d{0,12}$/;
/**
 * Las cantidades de una especie en la vista (`cantidadAntes`, `cantidadDespues`) tal como las escribe `cantidadEs` (src/plan/edicion/formato.ts): entero con punto de miles («1.237»), sin signo ni ceros a la izquierda;
 * «0» vale (sin posición antes, o vendida del todo). La forma va en la regex y el tope de cifras es `CIFRAS_ORDEN`, la MISMA constante de la orden (módulo hoja `senales/cifras-orden.ts`, que usa también
 * `exigirMagnitudDeCantidad`): una orden legítima nunca falla cerrada al guardarse.
 */
const FORMA_CANTIDAD_ESPECIE = /^(?:0|[1-9]\d{0,2}(?:\.\d{3})*)$/;
const esCantidadDeEspecie = (texto: string): boolean => FORMA_CANTIDAD_ESPECIE.test(texto) && texto.replaceAll(".", "").length <= CIFRAS_ORDEN;
const DECIMAL = /^\d{1,13}(\.\d{1,6})?$/;
const INSTANTE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{3})?Z$/;
const FECHA = /^\d{4}-\d{2}-\d{2}$/;
/** El motor: el sha de 40 hex del despliegue o «local» (sin APP_VERSION, fuera de una imagen). */
const MOTOR = /^(?:[0-9a-f]{40}|local)$/;
const NOMBRE_ERROR = /^[A-Za-z][A-Za-z0-9_.-]{0,63}$/;
/** Los mismos controles que `sinControles` (json.ts, `PATRON_CONTROLES`: C0, C1, todo `Cf`, separadores y rellenos invisibles), sin la bandera global. */
const CONTROL = new RegExp(PATRON_CONTROLES, "u");

const LADOS: readonly string[] = ["COMPRAR", "VENDER"];
const COMISIONISTAS: readonly string[] = ["TRII", "AV"];
const FUENTES: readonly string[] = ["ESCRITO_TRII", "YAHOO", "ULTIMO_CIERRE", "SIN_CIERRE"];
const MOTIVOS_PUNTA: readonly string[] = ["FALTA_UNA", "NO_VALIDA", "COMPRA_MAYOR_QUE_VENTA", "HORA_NO_VALIDA"];
const PARTES: readonly string[] = ["ANALISIS", "CALENDARIO", "PRACTICA", "DECISION", "SENALES"];
/** E2' · la fila que trae las señales: `versiones.senales` y `resultado.senales`. Las v2, v3 y v4 no las traen y se leen como están. */
const AVISOS_YAHOO: readonly string[] = ["YAHOO_NO_COINCIDE", "YAHOO_NO_ENCONTRADO"];
const CAJAS: readonly string[] = ["ESCRITA", "AV", "SIN_CERTIFICACION", "NO_APLICA"];

const falla = (campo: string): never => {
  throw new ErrorFilaSimulacion("FORMA", campo);
};
const esObjeto = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const esTexto = (v: unknown): v is string => typeof v === "string";
const esEntero = (v: unknown, min: number, max: number = MAX_ENTERO_PG): v is number => typeof v === "number" && Number.isInteger(v) && v >= min && v <= max;
const esPositivo = (v: string): boolean => /[1-9]/.test(v);

/** Las claves del objeto son EXACTAMENTE estas (ni de menos ni de más). */
function claves(campo: string, v: unknown, esperadas: readonly string[]): Record<string, unknown> {
  if (!esObjeto(v)) return falla(campo);
  const tiene = Object.keys(v).sort().join(",");
  if (tiene !== [...esperadas].sort().join(",")) return falla(campo);
  return v;
}

function validarPunta(punta: unknown): void {
  if (punta === null) return;
  if (!esObjeto(punta)) return falla("entradas.punta");
  if (punta.estado === "IGNORADA") {
    claves("entradas.punta", punta, ["estado", "motivo"]);
    if (!esTexto(punta.motivo) || !MOTIVOS_PUNTA.includes(punta.motivo)) falla("entradas.punta.motivo");
    return;
  }
  claves("entradas.punta", punta, ["estado", "compra", "venta", "hora"]);
  if (punta.estado !== "OK" || !esTexto(punta.compra) || !DECIMAL.test(punta.compra) || !esTexto(punta.venta) || !DECIMAL.test(punta.venta)) falla("entradas.punta");
  if (punta.hora !== null && (!esTexto(punta.hora) || !HORA.test(punta.hora))) falla("entradas.punta.hora");
}

function validarRecibidas(recibidas: unknown): void {
  if (!esObjeto(recibidas)) return falla("entradas.recibidas");
  const entradas = Object.entries(recibidas);
  if (entradas.length > MAX_RECIBIDAS_CLAVES) falla("entradas.recibidas");
  for (const [k, v] of entradas) if (k.length === 0 || k.length > MAX_RECIBIDAS_CLAVE || !esTexto(v) || v.length > MAX_RECIBIDAS_VALOR) falla("entradas.recibidas");
}

/** D-039 fase 2 (G3) · la marca de recorte: las claves de `recibidas` cuyo valor se cortó a `TOPE_VALOR_RECIBIDO` puntos de código; sin recorte la clave NO existe (una lista vacía se rechaza). */
function validarRecortadas(recortadas: unknown, recibidas: unknown): void {
  const campo = "entradas.recortadas";
  if (!Array.isArray(recortadas) || recortadas.length < 1 || recortadas.length > MAX_RECIBIDAS_CLAVES) return falla(campo);
  const dichas = new Set<unknown>();
  for (const k of recortadas as unknown[]) {
    const valor = esObjeto(recibidas) && esTexto(k) ? recibidas[k] : undefined;
    // Una clave de `recibidas`, sin repetir, cuyo valor tiene EXACTAMENTE el tope (si se cortó, quedó en el tope): la marca no puede mentir.
    if (!esTexto(valor) || dichas.has(k) || Array.from(valor).length !== TOPE_VALOR_RECIBIDO) falla(campo);
    dichas.add(k);
  }
}

const BASE_ENTRADAS = ["instrumentoId", "nemotecnico", "lado", "cantidad", "precioLimite", "comisionista", "saldo", "precioActual", "punta", "recibidas"];
/** E3b (a) · D9 · las entradas de una fila v7 guardan además lo de la banda de las puntas (`banda`); las de la v5 y la v6 no (se leen como hoy). */
const BASE_ENTRADAS_V7 = [...BASE_ENTRADAS, "banda"];
/** La banda y la tolerancia de la fila de umbrales en texto decimal sin signo ni exponente (la misma regla del umbral que se guarda: `DECIMAL_UMBRAL`, formas-valor.ts). */
const PCT_BANDA = /^\d{1,24}(\.\d{1,24})?$/;

/**
 * E3b (a) · `entradas.banda` de la v7: {precioTrii, bandaPct, toleranciaPct}. El precio de trii lleva su marca `escritoPorJelk: true` o es null, y la marca NO PUEDE MENTIR: existe si y solo si `recibidas` trae la clave
 * explícita con su valor exacto y hay precio actual escrito, y entonces el precio es el de las entradas. La banda y la tolerancia van las dos (texto decimal) o las dos null (sin fila de umbrales).
 */
function validarBanda(banda: unknown, entradas: Record<string, unknown>): void {
  const campo = "entradas.banda";
  const b = claves(campo, banda, ["precioTrii", "bandaPct", "toleranciaPct"]);
  const recibidas = entradas.recibidas as Record<string, unknown>;
  const escrito = esTexto(entradas.precioActual) && recibidas[CLAVE_PRECIO_ESCRITO] === VALOR_PRECIO_ESCRITO;
  if (b.precioTrii === null) {
    if (escrito) falla(campo);
  } else {
    const t = claves(campo, b.precioTrii, ["precio", "escritoPorJelk"]);
    if (!escrito || t.escritoPorJelk !== true || t.precio !== entradas.precioActual) falla(campo);
  }
  if ((b.bandaPct === null) !== (b.toleranciaPct === null)) falla(campo);
  for (const pct of [b.bandaPct, b.toleranciaPct]) if (pct !== null && (!esTexto(pct) || !PCT_BANDA.test(pct))) falla(campo);
}

/** E3b (a) · la banda y la fila de umbrales no se separan: `bandaPct` es null si y solo si `versiones.umbrales` es null (sin fila de umbrales no hay banda que guardar). */
function exigirBandaCitada(entradas: unknown, versiones: unknown): void {
  if (!esObjeto(entradas) || !esObjeto(versiones) || !traeBanda(versiones.veredicto) || !esObjeto(entradas.banda)) return;
  if ((entradas.banda.bandaPct === null) !== (versiones.umbrales === null)) falla("entradas.banda");
}

/**
 * E3b (a) · D3 · la banda de las puntas y el precio de trii de las entradas dicen lo mismo: cuando las puntas traen valor, `valor.banda` es REVISADA si y solo si `entradas.banda.precioTrii` no es nulo
 * (SIN_PRECIO_TRII si y solo si es nulo). Sin valor en las puntas (SIN_DATO) no hay estado que cruzar, salvo LIMITES_DE_BANDA (A4): coincidir con un límite de la banda es imposible sin precio de trii marcado, así que exige `precioTrii` no nulo.
 * Además (MEDIUM-2): `precio.fuente` YAHOO exige `precioTrii` nulo. Va después de `validarResultado`, que ya garantizó que `valor.banda` es uno de los dos estados y que el motivo es de la lista de la versión.
 */
function exigirBandaCoherente(entradas: unknown, resultado: unknown, versiones: unknown, precio: unknown): void {
  if (!esObjeto(entradas) || !esObjeto(versiones) || !traeBanda(versiones.veredicto) || !esObjeto(entradas.banda)) return;
  // MEDIUM-2 · segunda capa: un precio de Yahoo no es un precio de trii escrito por el dueño (el servidor ignora la marca si llega `instanteYahoo`): fuente YAHOO exige `precioTrii` nulo.
  if (esObjeto(precio) && precio.fuente === "YAHOO" && entradas.banda.precioTrii !== null) falla("entradas.banda");
  if (!esObjeto(resultado) || !esObjeto(resultado.senales) || !Array.isArray(resultado.senales.lista)) return;
  const puntas: unknown = resultado.senales.lista.find((l: unknown) => esObjeto(l) && l.clave === "puntas");
  if (!esObjeto(puntas)) return;
  // A4 · sin precio de trii marcado la banda no se revisa: unas puntas SIN_DATO «LIMITES_DE_BANDA» (sin valor) son imposibles. El motivo ya lo validó `validarResultado` (solo existe en la lista v3).
  if (puntas.motivoSinDato === "LIMITES_DE_BANDA" && entradas.banda.precioTrii === null) falla("entradas.banda");
  if (!esObjeto(puntas.valor)) return;
  if ((puntas.valor.banda === "REVISADA") !== (entradas.banda.precioTrii !== null)) falla("entradas.banda");
}

/**
 * B6a · T1-lado · el `lado` de la señal 8 INFORMATIVA («COMPRA» o «VENTA») y el de la orden de las entradas («COMPRAR» o «VENDER», mapa `LADO_DE_LA_ORDEN`) dicen lo mismo: la 8 de venta en una compra, o al revés, es una contradicción
 * (la pantalla la degradaría a «sin dato» sin avisar). Con la 8 SIN_DATO no hay lado que cruzar. Va después de `validarResultado`, que ya garantizó que `valor.lado` es uno de los dos, y de `validarEntradas`, que ya garantizó el lado de la orden.
 */
function exigirEscenariosCoherentes(entradas: unknown, resultado: unknown): void {
  if (!esObjeto(entradas) || !esObjeto(resultado) || !esObjeto(resultado.senales) || !Array.isArray(resultado.senales.lista)) return;
  const ocho: unknown = resultado.senales.lista.find((l: unknown) => esObjeto(l) && l.clave === "escenarios");
  if (!esObjeto(ocho) || ocho.estado !== "INFORMATIVA" || !esObjeto(ocho.valor)) return;
  const ladoDeLaOrden = typeof entradas.lado === "string" && Object.hasOwn(LADO_DE_LA_ORDEN, entradas.lado) ? LADO_DE_LA_ORDEN[entradas.lado as LadoSimulado] : undefined;
  if (ocho.valor.lado !== ladoDeLaOrden) falla("entradas.lado");
}

function validarEntradas(e: unknown, conBanda: boolean): void {
  const base = conBanda ? BASE_ENTRADAS_V7 : BASE_ENTRADAS;
  const x = claves("entradas", e, esObjeto(e) && Object.hasOwn(e, "recortadas") ? [...base, "recortadas"] : base);
  if (!esTexto(x.instrumentoId) || !ID.test(x.instrumentoId)) falla("entradas.instrumentoId");
  if (!esTexto(x.nemotecnico) || x.nemotecnico.length < 1 || x.nemotecnico.length > MAX_NEMOTECNICO) falla("entradas.nemotecnico");
  if (!esTexto(x.lado) || !LADOS.includes(x.lado)) falla("entradas.lado");
  if (!esTexto(x.cantidad) || !CANTIDAD.test(x.cantidad)) falla("entradas.cantidad");
  if (!esTexto(x.precioLimite) || !DECIMAL.test(x.precioLimite) || !esPositivo(x.precioLimite)) falla("entradas.precioLimite");
  if (!esTexto(x.comisionista) || !COMISIONISTAS.includes(x.comisionista)) falla("entradas.comisionista");
  if (x.saldo !== null && (!esTexto(x.saldo) || !DECIMAL.test(x.saldo))) falla("entradas.saldo");
  if (x.precioActual !== null && (!esTexto(x.precioActual) || !DECIMAL.test(x.precioActual) || !esPositivo(x.precioActual))) falla("entradas.precioActual");
  validarPunta(x.punta);
  validarRecibidas(x.recibidas);
  if (Object.hasOwn(x, "recortadas")) validarRecortadas(x.recortadas, x.recibidas);
  if (conBanda) validarBanda(x.banda, x);
}

function validarPrecio(p: unknown): void {
  const x = claves("precio", p, ["fuente", "precio", "instanteBarra", "fechaCierre", "traidoEn", "origenYahoo", "avisoYahoo"]);
  if (!esTexto(x.fuente) || !FUENTES.includes(x.fuente)) return falla("precio.fuente");
  // `SIN_CIERRE` si y solo si no hay precio (el CHECK de la tabla).
  if ((x.fuente === "SIN_CIERRE") !== (x.precio === null)) falla("precio.precio");
  if (x.precio !== null && (!esTexto(x.precio) || !DECIMAL.test(x.precio) || !esPositivo(x.precio))) falla("precio.precio");
  const esYahoo = x.fuente === "YAHOO";
  if (esYahoo ? !esTexto(x.instanteBarra) || !INSTANTE.test(x.instanteBarra) : x.instanteBarra !== null) falla("precio.instanteBarra");
  if (x.fuente === "ULTIMO_CIERRE" ? !esTexto(x.fechaCierre) || !FECHA.test(x.fechaCierre) : x.fechaCierre !== null) falla("precio.fechaCierre");
  if (x.traidoEn !== null && !esTexto(x.traidoEn)) falla("precio.traidoEn");
  if (esYahoo ? x.origenYahoo !== "BARRA" && x.origenYahoo !== "NEGOCIO" : x.origenYahoo !== null) falla("precio.origenYahoo");
  if (esYahoo ? x.avisoYahoo !== null : x.avisoYahoo !== null && (!esTexto(x.avisoYahoo) || !AVISOS_YAHOO.includes(x.avisoYahoo))) falla("precio.avisoYahoo");
}

function validarTarifa(t: unknown, campo: string): void {
  if (t === null) return;
  const x = claves(campo, t, ["version", "comisionista", "vigenteDesde"]);
  if (!esEntero(x.version, 1) || !esTexto(x.comisionista) || !COMISIONISTAS.includes(x.comisionista) || !esTexto(x.vigenteDesde)) falla(campo);
}

const BASE_VERSIONES = ["instanteCalculo", "hoy", "cierre", "tarifaCompra", "tarifaVenta", "plan", "veredicto", "puntos", "motor", "reproduccion", "fuenteCaja"];

function validarVersiones(v: unknown, saldo: string | null): void {
  if (!esObjeto(v)) return falla("versiones");
  // E2': la v5 trae `senales` (la versión del cálculo de las señales); las demás no pueden traerla (las claves exactas lo exigen).
  // E3' T5a: cada veredicto exige SU versión de señales (la v5 «senales-v1», la v6 «senales-v2»); la v6 trae además `umbrales`.
  const conSenales = traeSenales(v.veredicto);
  if (conSenales && v.senales !== senalesDeVeredicto(v.veredicto)) return falla("versiones.senales");
  const conUmbrales = traeUmbrales(v.veredicto);
  const caja = v.fuenteCaja;
  if (!esTexto(caja) || !CAJAS.includes(caja)) return falla("versiones.fuenteCaja");
  // H2 · la fila v5 es solo del dueño: su caja es siempre NO_APLICA (la ESCRITA y la AV son de las v2 y v3).
  if (conSenales && caja !== "NO_APLICA") return falla("versiones.fuenteCaja");
  // El id y la fecha de corte de la certificación existen SOLO con AV. Nunca fondos, carga ni nombre de archivo.
  const base = conUmbrales ? [...BASE_VERSIONES, "senales", "umbrales"] : conSenales ? [...BASE_VERSIONES, "senales"] : BASE_VERSIONES;
  const x = claves("versiones", v, caja === "AV" ? [...base, "certificacionId", "fechaCorte"] : base);
  // Saldo escrito => la caja es ESCRITA; saldo vacío => la del corte de A&V o, sin corte, SIN_CERTIFICACION.
  if ((saldo !== null) !== (caja === "ESCRITA")) falla("versiones.fuenteCaja");
  if (caja === "AV" && (!esTexto(x.certificacionId) || x.certificacionId === "" || !esTexto(x.fechaCorte) || !FECHA.test(x.fechaCorte))) falla("versiones.certificacionId");
  // E3' T5a · la fila de umbrales usada: null sin fila, o su {id, version}.
  if (conUmbrales && x.umbrales !== null) {
    const u = claves("versiones.umbrales", x.umbrales, ["id", "version"]);
    if (!esTexto(u.id) || !ID.test(u.id) || !esEntero(u.version, 1)) falla("versiones.umbrales");
  }
  if (!esTexto(x.instanteCalculo) || !INSTANTE.test(x.instanteCalculo)) falla("versiones.instanteCalculo");
  if (!esTexto(x.hoy) || !FECHA.test(x.hoy)) falla("versiones.hoy");
  if (x.cierre !== null) {
    const c = claves("versiones.cierre", x.cierre, ["fecha", "fuente", "traidoEn"]);
    if (!esTexto(c.fecha) || (c.fuente !== null && !esTexto(c.fuente)) || (c.traidoEn !== null && !esTexto(c.traidoEn))) falla("versiones.cierre");
  }
  validarTarifa(x.tarifaCompra, "versiones.tarifaCompra");
  validarTarifa(x.tarifaVenta, "versiones.tarifaVenta");
  if (x.plan !== null) {
    const p = claves("versiones.plan", x.plan, ["id", "version", "vigenteDesde"]);
    if (!esTexto(p.id) || p.id === "" || !esEntero(p.version, 1) || !esTexto(p.vigenteDesde)) falla("versiones.plan");
  }
  if (!esTexto(x.veredicto) || x.veredicto === "" || !esTexto(x.puntos) || x.puntos === "") falla("versiones.veredicto");
  if (!esTexto(x.motor) || !MOTOR.test(x.motor)) falla("versiones.motor");
  const r = claves("versiones.reproduccion", x.reproduccion, ["semilla", "trayectorias"]);
  if (!esEntero(r.semilla, 0) || !esEntero(r.trayectorias, 1, MAX_TRAYECTORIAS)) falla("versiones.reproduccion");
}

/** B2: la decisión no enviada es la calculada (hasta el tope) o SOLO el marcador `{ omitida: "TAMANO", bytes }` con bytes entero mayor que el tope. */
function validarDecisionNoEnviada(d: Record<string, unknown>): void {
  if (Object.hasOwn(d, "omitida")) {
    const m = claves("resultado.decisionNoEnviada", d, ["omitida", "bytes"]);
    if (m.omitida !== "TAMANO" || !esEntero(m.bytes, TOPE_DECISION_NO_ENVIADA + 1)) falla("resultado.decisionNoEnviada");
    return;
  }
  if (octetosJsonb(d as JsonObjeto) > TOPE_DECISION_NO_ENVIADA) falla("resultado.decisionNoEnviada");
}

const BASE_RESULTADO = ["practica", "tecnica", "decisionEnviada", "decisionNoEnviada", "degradadas"];

/** Un contador de la historia: entero seguro desde 0. */
const esContador = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= 0;

/** Cuántas líneas de las señales con umbral traen su umbral y cuántas son SIN_UMBRALES (la v6). */
interface ResumenUmbrales {
  readonly conUmbral: number;
  readonly sinUmbrales: number;
}

/**
 * E2' · `resultado.senales` (no nulo): versión, las señales en su orden (6 en la v5 y la v6; 8 en la v7, la vigente, con la 8 «escenarios» al final), sin color, con el estado coherente con `valor`, `umbral` y `motivoSinDato`, y la historia.
 * E3' T5a · por versión: la v5 («senales-v1») solo INFORMATIVA o SIN_DATO con umbral null y sin SIN_UMBRALES (una v5 guardada nunca lo trae).
 * La v6 («senales-v2») y la v7 («senales-v3»): las señales con umbral (`tieneUmbral`, por versión: la 1, la 2 y la 7; en la v3 también la 5) traen SIEMPRE su umbral (AVISO, SIN_AVISO y SIN_DATO con fila) o son SIN_UMBRALES con umbral null; no hay INFORMATIVA en ellas.
 * E3b · la lista, su orden y la forma de cada valor son los de la versión de la fila: la v6 son seis (sin `historia`, sin `banda` en las puntas, sin LIMITES_DE_BANDA, sin `escenarios`); la v7, ocho (una fila v7 de siete, sin la 8, no es válida: B4, sin migración).
 * Devuelve el resumen de esas líneas (v6) para cruzarlo con `versiones.umbrales`; null en la v5.
 */
function validarSenales(senales: unknown, veredicto: unknown): ResumenUmbrales | null {
  const campo = "resultado.senales";
  const x = claves(campo, senales, ["version", "lista", "historia"]);
  const version = senalesDeVeredicto(veredicto);
  // E3b · la lista (qué señales y en qué orden) y las formas de sus valores son las de la versión de las señales de la fila, no las vigentes.
  const orden = ordenDeSenales(version);
  if (version === undefined || orden === undefined) return falla(campo);
  if (x.version !== version) falla(campo);
  const conUmbrales = traeUmbrales(veredicto);
  const h = claves(campo, x.historia, ["usados", "noVerificados"]);
  if (!esContador(h.usados) || !esContador(h.noVerificados) || h.noVerificados > h.usados) falla(campo);
  const lista: unknown = x.lista;
  if (!Array.isArray(lista) || lista.length !== orden.length) return falla(campo);
  let conUmbral = 0;
  let sinUmbrales = 0;
  orden.forEach((clave, i) => {
    const l = claves(campo, lista[i] as unknown, ["clave", "estado", "valor", "umbral", "motivoSinDato"]);
    if (l.clave !== clave) falla(campo);
    const delUmbral = conUmbrales && tieneUmbral(clave, version);
    if (delUmbral && esEstadoConUmbral(l.estado as EstadoSenal)) {
      if (!valorCumpleForma(clave, l.valor, true, version) || !umbralCumple(clave, l.umbral, version) || l.motivoSinDato !== null) falla(campo);
      conUmbral += 1;
      return;
    }
    if (l.estado === "INFORMATIVA") {
      if (delUmbral || l.umbral !== null || !valorCumpleForma(clave, l.valor) || l.motivoSinDato !== null) falla(campo);
      return;
    }
    if (l.estado !== "SIN_DATO" || l.valor !== null || !esTexto(l.motivoSinDato) || !motivosSinDatoDe(clave, version).includes(l.motivoSinDato)) return falla(campo);
    if (!delUmbral) {
      if (l.umbral !== null) falla(campo);
      return;
    }
    // SIN_DATO en una señal con umbral: sin fila (SIN_UMBRALES) va con umbral null; con fila, con su umbral.
    if (l.motivoSinDato === "SIN_UMBRALES" ? l.umbral !== null : !umbralCumple(clave, l.umbral, version)) falla(campo);
    if (l.motivoSinDato === "SIN_UMBRALES") sinUmbrales += 1;
    else conUmbral += 1;
  });
  return conUmbrales ? { conUmbral, sinUmbrales } : null;
}

/** Devuelve el resumen de las líneas con umbral de las señales (v6), o null (v5, o la parte SENALES degradada). */
function validarResultado(r: unknown, veredicto: unknown): ResumenUmbrales | null {
  const conSenales = traeSenales(veredicto);
  // `senales` va siempre en la v5 (null si la parte se degradó); su ausencia es un defecto de la fila, no «sin señales».
  if (conSenales && esObjeto(r) && !Object.hasOwn(r, "senales")) return falla("resultado.senales");
  const x = claves("resultado", r, conSenales ? [...BASE_RESULTADO, "senales"] : BASE_RESULTADO);
  if (x.practica !== null && !esObjeto(x.practica)) falla("resultado.practica");
  if (!esObjeto(x.tecnica)) falla("resultado.tecnica");
  if (conSenales && (x.tecnica as Record<string, unknown>).tipo !== "DUENO") falla("resultado.tecnica.tipo");
  if (typeof x.decisionEnviada !== "boolean") falla("resultado.decisionEnviada");
  // D8: si la decisión no se envió a la pantalla, queda la calculada; si se envió, no hay copia aparte.
  if (x.decisionEnviada ? x.decisionNoEnviada !== null : !esObjeto(x.decisionNoEnviada)) falla("resultado.decisionNoEnviada");
  if (!x.decisionEnviada) validarDecisionNoEnviada(x.decisionNoEnviada as Record<string, unknown>);
  if (!Array.isArray(x.degradadas) || x.degradadas.length > MAX_DEGRADADAS) return falla("resultado.degradadas");
  let degradaSenales = false;
  for (const d of x.degradadas as unknown[]) {
    const p = claves("resultado.degradadas", d, ["parte", "error"]);
    if (!esTexto(p.parte) || !PARTES.includes(p.parte) || !esTexto(p.error) || !NOMBRE_ERROR.test(p.error)) falla("resultado.degradadas");
    if (p.parte === "SENALES") degradaSenales = true;
  }
  // SENALES solo existe en la v5; con ella, `senales` es null si y solo si la parte se degradó (en las dos direcciones).
  if (degradaSenales && !conSenales) falla("resultado.degradadas");
  if (!conSenales) return null;
  if (x.senales === null) {
    if (!degradaSenales) falla("resultado.senales");
    return null;
  }
  if (degradaSenales) falla("resultado.degradadas");
  return validarSenales(x.senales, veredicto);
}

/**
 * E3' T5a · el invariante entre las líneas y `versiones.umbrales`: la referencia NO nula <=> toda línea de una clave con umbral (`tieneUmbral`: la lista de las claves de `ClaveConUmbral` que están en las de la versión: 6 en la v6, 7 en la v7) trae su umbral;
 * la referencia nula <=> todas son SIN_UMBRALES. Una mezcla no la emite el dominio (una sola lectura de umbrales por orden) y se rechaza.
 */
function exigirUmbralesCitados(versiones: unknown, resumen: ResumenUmbrales | null): void {
  if (resumen === null || !esObjeto(versiones)) return;
  if (resumen.conUmbral > 0 && resumen.sinUmbrales > 0) falla("versiones.umbrales");
  if (versiones.umbrales === null ? resumen.conUmbral > 0 : resumen.sinUmbrales > 0) falla("versiones.umbrales");
}

/** Todo texto (valores y claves) sin controles ni sustitutos sueltos. */
function revisarTextos(valor: unknown, campo: string): void {
  if (typeof valor === "string") {
    if (CONTROL.test(valor) || !valor.isWellFormed()) throw new ErrorFilaSimulacion("CONTROL", campo);
    return;
  }
  if (Array.isArray(valor)) {
    for (const v of valor) revisarTextos(v, campo);
    return;
  }
  if (esObjeto(valor)) {
    for (const [k, v] of Object.entries(valor)) {
      revisarTextos(k, campo);
      revisarTextos(v, campo);
    }
  }
}

const CON_EXPONENTE = /^(-?)(\d)(?:\.(\d+))?e([+-]\d+)$/;

/**
 * R8d · un número como lo escribe el `numeric` de jsonb: en decimal, sin exponente y exacto (los dígitos de `String(x)` se desplazan, no se redondean).
 * JS usa exponente con |x| < 1e-6 o ≥ 1e21; Postgres nunca. Los no finitos van como `null`, igual que `JSON.stringify` (lo que manda Prisma).
 */
function numeroComoPostgres(x: number): string {
  if (!Number.isFinite(x)) return "null";
  const s = String(x);
  const m = CON_EXPONENTE.exec(s);
  if (m === null) return s;
  const signo = m[1]!;
  const digitos = m[2]! + (m[3] ?? "");
  const exponente = Number(m[4]);
  if (exponente < 0) return `${signo}0.${"0".repeat(-exponente - 1)}${digitos}`;
  // JS solo usa exponente positivo desde 1e21 (22 cifras enteras) y `String(x)` da a lo más 17 dígitos significativos: siempre sobran ceros, nunca hay parte decimal.
  return `${signo}${digitos}${"0".repeat(1 + exponente - digitos.length)}`;
}

/** El texto de un jsonb como lo escribe `(col)::text` en Postgres (con «: » y «, »); `octetosJsonb` cuenta sus octetos. Exportada para compararla con la base en las pruebas de paridad. */
export function textoJsonb(valor: JsonValor): string {
  if (typeof valor === "string") return JSON.stringify(valor);
  if (typeof valor === "number") return numeroComoPostgres(valor);
  if (valor === null || typeof valor !== "object") return String(valor);
  if (Array.isArray(valor)) return `[${valor.map(textoJsonb).join(", ")}]`;
  return `{${Object.entries(valor).map(([k, v]) => `${JSON.stringify(k)}: ${textoJsonb(v as JsonValor)}`).join(", ")}}`;
}

/** Los octetos del texto de un jsonb como los cuenta `octet_length(col::text)`: «: » y «, » llevan un espacio, y el texto va en UTF-8. */
export function octetosJsonb(valor: JsonValor | object): number {
  return Buffer.byteLength(textoJsonb(valor as JsonValor), "utf8");
}

/** B2-bis · los tamaños que se registran cuando el resultado pasa del tope. La decisión es la no enviada (o el marcador) o, si se envió, la de la técnica. */
function tamanosDe(r: ResultadoGuardado | ResultadoDueno, total: number): TamanosResultado {
  const decision = r.decisionNoEnviada ?? (esObjeto(r.tecnica) ? (r.tecnica as Record<string, unknown>).decision : null);
  return { resultado: total, tecnica: octetosJsonb(r.tecnica), practica: octetosJsonb(r.practica), decision: octetosJsonb(decision as JsonValor) };
}

export function verificarTopes(partes: PartesDeLaFila): void {
  if (octetosJsonb(partes.entradas) > TOPES_JSONB.entradas) throw new ErrorFilaSimulacion("TOPE_ENTRADAS", "entradas");
  if (octetosJsonb(partes.precio) > TOPES_JSONB.precio) throw new ErrorFilaSimulacion("TOPE_PRECIO", "precio");
  if (octetosJsonb(partes.versiones) > TOPES_JSONB.versiones) throw new ErrorFilaSimulacion("TOPE_VERSIONES", "versiones");
  const total = octetosJsonb(partes.resultado);
  if (total > TOPES_JSONB.resultado) throw new ErrorFilaSimulacion("TOPE_RESULTADO", "resultado", tamanosDe(partes.resultado, total));
}

/**
 * D-039 fase 2 (type-design H1, security M-1) · el escritor del dueño exige el DTO. `armarFilaDueno` exige `fuenteCaja` NO_APLICA (si no, FORMA) y, siempre, que entradas, precio, versiones y resultado se
 * comparan con sus esquemas (dto-dueno.ts): una clave de más, también en lo anidado (la técnica, la decisión no enviada, una especie), y una `practica` que no sea null dan FORMA, sin citar lo recibido.
 * Las filas viejas (ESCRITA, AV, SIN_CERTIFICACION) no pasan por aquí: siguen por la validación de siempre en `armarFila`.
 */
function exigirDtoDelDueno(partes: PartesSinTipo): void {
  const versiones: unknown = partes.versiones;
  if (!esObjeto(versiones) || versiones.fuenteCaja !== "NO_APLICA") return falla("versiones.fuenteCaja");
  const contra = (campo: string, valor: unknown, esquema: Esquema): void => {
    let sobran: readonly string[];
    try {
      sobran = clavesSobrantes(valor, esquema);
    } catch {
      return falla(campo);
    }
    if (sobran.length > 0) falla(campo);
  };
  contra("entradas", partes.entradas, ESQUEMA_ENTRADAS_DUENO);
  contra("precio", partes.precio, ESQUEMA_PRECIO_DUENO);
  contra("versiones", versiones, ESQUEMA_VERSIONES_DUENO);
  contra("resultado", partes.resultado, ESQUEMA_RESULTADO_DUENO);
  if (!esObjeto(partes.resultado) || partes.resultado.practica !== null) falla("resultado.practica");
  exigirUnaEspecie(partes);
}

/** N-1 · el dueño simula UNA especie: `resultado.tecnica.especies` tiene exactamente un elemento y es la de `entradas` (mismo nemotécnico). */
function exigirUnaEspecie(partes: PartesSinTipo): void {
  const tecnica: unknown = esObjeto(partes.resultado) ? partes.resultado.tecnica : null;
  const especies: unknown = esObjeto(tecnica) ? tecnica.especies : null;
  if (!Array.isArray(especies) || especies.length !== 1) return falla("resultado.tecnica.especies");
  const unica: unknown = especies[0];
  if (!esObjeto(unica) || !esObjeto(partes.entradas) || unica.nemotecnico !== partes.entradas.nemotecnico) falla("resultado.tecnica.especies");
  // #4 (seguridad) · las cantidades de la especie son enteros en texto: nada más viaja por ahí.
  for (const campo of ["cantidadAntes", "cantidadDespues"] as const) {
    const cantidad = (unica as Record<string, unknown>)[campo];
    if (!esTexto(cantidad) || !esCantidadDeEspecie(cantidad)) falla("resultado.tecnica.especies");
  }
}

/** La fila del DUEÑO: solo acepta partes marcadas (producto de `copiar*`); un literal o una vista de la familia no compilan. Valida igual que `armarFila`. */
export function armarFilaDueno(partes: PartesDeLaFilaDueno): FilaValidada {
  const recibidas: unknown = partes;
  if (!esObjeto(recibidas)) return falla("partes");
  // La marca vale en ejecución: cada parte debe ser EL objeto que devolvió su `copiar*` (un spread, un literal o un `as` fallan). Sin citar lo recibido.
  for (const campo of ["entradas", "precio", "versiones", "resultado"] as const) if (!salioDeCopiar(recibidas[campo])) falla(campo);
  // E3' T5a: el escritor del dueño solo escribe la versión vigente (la v6); las v2, v3, v4 y v5 se leen, no se escriben.
  if ((recibidas.versiones as Record<string, unknown>).veredicto !== VERSION_VEREDICTO) falla("versiones.veredicto");
  return construirFila(partes, true);
}

/**
 * La fila VIEJA lista para insertar (v2 y v3: ESCRITA, AV, SIN_CERTIFICACION). La fila del dueño (`fuenteCaja` NO_APLICA) NO se arma aquí: da FORMA; solo `armarFilaDueno`. Valida forma, controles y topes; lanza `ErrorFilaSimulacion` (o TypeError si algo no tiene forma JSON:
 * Decimal, Date, bigint, número con decimales) sin tocar ninguna base. Sin `id`, `numero`, `creadaEn` ni `usuarioId`.
 */
export function armarFila(partes: PartesDeLaFila): FilaValidada {
  if (!esObjeto(partes)) return falla("partes");
  const versiones: unknown = partes.versiones;
  if (esObjeto(versiones) && versiones.fuenteCaja === "NO_APLICA") return falla("versiones.fuenteCaja");
  return construirFila(partes, false);
}

/**
 * E2' · la validación de lo que se LEE de la base (v2, v3, v4 y v5), sin armar ni serializar nada: las mismas reglas de forma que `armarFila` y, si la caja es NO_APLICA (v4 y v5), el DTO cerrado del dueño.
 * Lanza `ErrorFilaSimulacion` (FORMA) sin citar lo recibido. Quien la usa es `leerFilaGuardada` (senales-guardadas.ts).
 */
export function validarPartesLeidas(partes: PartesSinTipo): void {
  if (!esObjeto(partes)) return falla("partes");
  const versiones: unknown = partes.versiones;
  // La fila del dueño (v4 y v5, caja NO_APLICA) pasa por el DTO cerrado: una clave de más, también en lo anidado, se rechaza. La v4 no trae `tipo` ni `senales` y se lee como está (el esquema solo mira lo que sobra).
  if (esObjeto(versiones) && versiones.fuenteCaja === "NO_APLICA") exigirDtoDelDueno(partes);
  validarEntradas(partes.entradas, esObjeto(versiones) && traeBanda(versiones.veredicto));
  validarPrecio(partes.precio);
  validarVersiones(partes.versiones, saldoDe(partes.entradas));
  exigirUmbralesCitados(versiones, validarResultado(partes.resultado, esObjeto(versiones) ? versiones.veredicto : undefined));
  exigirBandaCitada(partes.entradas, versiones);
  exigirBandaCoherente(partes.entradas, partes.resultado, versiones, partes.precio);
  exigirEscenariosCoherentes(partes.entradas, partes.resultado);
}

/** E2' · la forma de `resultado` según la versión (para `leerSenalesGuardadas`): lanza FORMA igual que la lectura de la fila. */
export function validarResultadoLeido(resultado: unknown, versiones: unknown): void {
  exigirUmbralesCitados(versiones, validarResultado(resultado, esObjeto(versiones) ? versiones.veredicto : undefined));
}

/** El cuerpo común, no exportado: valida forma, controles y topes y arma la fila. `dueno` lo fija quien llama (no un dato de las partes): con él, el DTO cerrado y `fuenteCaja` NO_APLICA se exigen siempre. */
function construirFila(partes: PartesDeLaFila, dueno: boolean): FilaValidada {
  if (dueno) exigirDtoDelDueno(partes);
  validarEntradas(partes.entradas, esObjeto(partes.versiones) && traeBanda(partes.versiones.veredicto));
  validarPrecio(partes.precio);
  validarVersiones(partes.versiones, partes.entradas.saldo);
  exigirUmbralesCitados(partes.versiones, validarResultado(partes.resultado, esObjeto(partes.versiones) ? partes.versiones.veredicto : undefined));
  exigirBandaCitada(partes.entradas, partes.versiones);
  exigirBandaCoherente(partes.entradas, partes.resultado, partes.versiones, partes.precio);
  exigirEscenariosCoherentes(partes.entradas, partes.resultado);
  const guardadas = {
    entradas: jsonGuardado(partes.entradas),
    precio: jsonGuardado(partes.precio),
    versiones: jsonGuardado(partes.versiones),
    resultado: jsonGuardado(partes.resultado) as ResultadoGuardado,
  };
  revisarTextos(guardadas.entradas, "entradas");
  revisarTextos(guardadas.precio, "precio");
  revisarTextos(guardadas.versiones, "versiones");
  revisarTextos(guardadas.resultado, "resultado");
  verificarTopes(guardadas);
  const { entradas, precio, versiones, resultado } = guardadas;
  const fila: FilaSimulacion = {
    instrumentoId: entradas.instrumentoId,
    nemotecnico: entradas.nemotecnico,
    lado: entradas.lado,
    cantidad: BigInt(entradas.cantidad),
    precioLimite: entradas.precioLimite,
    comisionista: entradas.comisionista,
    saldo: entradas.saldo,
    fuentePrecio: precio.fuente,
    precioUsado: precio.precio,
    semilla: versiones.reproduccion.semilla,
    trayectorias: versiones.reproduccion.trayectorias,
    huella: huellaSimulacion({ formato: FORMATO_SIMULACION, entradas, precio, versiones }),
    formato: FORMATO_SIMULACION,
    entradas,
    precio,
    versiones,
    resultado,
  };
  return new FilaDeSimulacion(LLAVE, fila);
}
