/**
 * E2' · D-039 fase 2 · la vista de las señales del dueño: de `SenalesDueno` (DTO cerrado, sin color) a las líneas de «Ver detalle», a la línea de lo que no tiene dato (vista
 * principal y final del detalle) y a la marca de cierres no verificados. Puro y determinista; todo texto sale de textos-senales.ts. E3' · T6: las líneas con aviso y sin aviso (v6, con su
 * umbral) se leen si cumplen su forma; el color no viaja: «aviso» sale del estado de aviso y solo de él, y «Sin avisos» solo con la tabla a la vista (ninguna con umbral en SIN_UMBRALES,
 * GATE #3). `null` = las señales se degradaron (D9). E3b (a) · A5: la pantalla pinta el orden y lee la forma de la VERSIÓN de la fila (`ordenDeSenales(version)`): la v3 trae ocho señales (la 5 «historia» entre la ganancia
 * real y la tendencia, las puntas con el estado de su banda y, al final, la 8 «escenarios»); la v1 y la v2 (solo lectura) siguen con las seis de siempre.
 */
import { Prisma } from "@prisma/client";
import { dolares } from "@/datos-oficiales/decretos/moneda";
import type { LineaSenalDueno, SenalesDueno } from "@/operar/guardadas/dto-dueno";
import { ENTERO_CANTIDAD_DESDE, umbralCumple, valorCumpleForma, type VersionForma } from "@/operar/guardadas/formas-valor";
import { MINIMO_CIERRES_ESCENARIOS, MINIMO_CIERRES_HISTORIA, MINIMO_CIERRES_TENDENCIA, PLAZO_PRINCIPAL_ESCENARIOS, VENTANA_DIAS_HISTORIA } from "@/operar/senales/minimo-cierres";
import { ORDEN_SENALES, ordenDeSenales } from "@/operar/senales/orden-senales";
import { esEstadoAviso, esEstadoConUmbral, ESTADOS_BANDA, MOTIVOS_SIN_DATO, type ClaveSenal, type EstadoSenal, type MotivoSinDatoDe, type PlazoEscenarioV3, type ValorEscenariosV3 } from "@/operar/senales/tipos";
import { fecha } from "../../tablero/formato";
import { aCentavos, pctEscenario, pesos, pesosAbs, porcentajeDe, signoDe } from "./formato";
import { TEXTOS_SENALES as S } from "./textos-senales";

/**
 * Lo que la vista lee de las señales: las del DTO (`lista` en v5) o la lista ancha, con las variantes v6 (con aviso y sin aviso). `SenalesDueno` es asignable a este tipo; la vista no
 * confía en el tipo (`senalesCumplenForma`).
 */
export type SenalesParaVista = Omit<SenalesDueno, "lista"> & { readonly lista: readonly LineaSenalDueno[] };

/** Una línea de «Ver detalle»: una por señal de la versión de la fila (v3: 1, 2, 3, 4, 5, 6, 7 y 8; v1 y v2: las seis de siempre), en ese orden. */
export interface LineaSenal {
  readonly clave: ClaveSenal;
  readonly estado: EstadoSenal;
  readonly texto: string;
  /** Solo en un aviso: la línea va en rojo. */
  readonly aviso: boolean;
  /** Solo en un aviso: la palabra con la que empieza el texto («Comisión:», «Historia:»), que el detalle pone en negrita (el color no es el único indicador). */
  readonly palabra?: string;
  /** Solo las señales sin umbral (3, 4, 6 y 8) llevan la palabra «Informativa». */
  readonly informativa: boolean;
  /** Solo en la señal 6, con valor y con N > 0: «N de los M cierres que usa la tendencia no están verificados». */
  readonly noVerificados?: string;
}
/** Un aviso de la vista principal: su palabra en negrita (el comienzo del texto) y el texto entero. */
export interface AvisoSenal {
  readonly clave: ClaveSenal;
  readonly palabra: string;
  readonly texto: string;
}
export interface VistaSenales {
  readonly lineas: readonly LineaSenal[];
  /** Las señales que pasan su umbral, en el orden de las señales; vacío si ninguna. */
  readonly avisos: readonly AvisoSenal[];
  /** «Sin avisos» solo con la tabla a la vista: ningún aviso y las señales con umbral de la versión (tres en la v2; cuatro en la v3: 1, 2, 5 y 7) miradas (GATE #3). Entonces `principal` empieza por «Sin avisos». */
  readonly sinAvisos: boolean;
  /** La línea de la vista principal: «Sin dato: para no perder, puntas» (solo nombres), «Sin avisos» o «Sin avisos · sin dato: puntas»; null si no hay nada que decir. */
  readonly principal: string | null;
  /** La línea del final del detalle, con sus motivos: «Sin dato: puntas, no las escribió»; null si todas tienen dato. */
  readonly sinDato: string | null;
}

const CIEN = 100;
const UN_DECIMAL = 1;
const DOS_DECIMALES = 2;
/** Los puntos porcentuales del texto decimal (p. ej. «2.5» es 2,5 %), con los decimales dados; sin signo (el sentido lo dice la palabra) o con él. */
const puntos = (valor: string, decimales: number, conSigno: boolean): string => porcentajeDe(new Prisma.Decimal(valor).div(CIEN), decimales, conSigno);
const sinSigno = (valor: string): string => valor.replace(/^-/, "");

/** La señal de esa clave en la lista del DTO (la lista trae exactamente las de su versión; si faltara una, es SIN_DATO sin motivo conocido, nunca un valor inventado). */
type LineaDeLista = LineaSenalDueno;
const deClave = <C extends LineaDeLista["clave"]>(lista: readonly LineaDeLista[], clave: C): Extract<LineaDeLista, { clave: C }> | undefined =>
  lista.find((x): x is Extract<LineaDeLista, { clave: C }> => x.clave === clave);

/** El orden VIGENTE (el de la v3: ocho), el del módulo hoja (una sola fuente con el DTO). El de cada fila sale de su versión: `ordenDeSenales(version)`. */
export const ORDEN_LINEAS = ORDEN_SENALES;
type ClaveLinea = (typeof ORDEN_LINEAS)[number];

type MotivoLinea = MotivoSinDatoDe<ClaveLinea>;
/** Las palabras de cada motivo de «sin dato»: exhaustivo; un motivo nuevo en MOTIVOS_SIN_DATO no compila sin su texto. `conPosicion` solo importa para SIN_DECRETO (D2). */
const PALABRAS: Readonly<Record<MotivoLinea, (clave: ClaveLinea, conPosicion: boolean) => string>> = {
  SIN_DECRETO: (_c, conPosicion) => (conPosicion ? S.SIN_DECRETO_CON_POSICION : S.SIN_DECRETO_SIN_POSICION),
  PROXIMA_EX_SIN_EFECTIVO: () => S.PROXIMA_EX_SIN_EFECTIVO,
  // la 8 sin referencia (B6a · T15: sin tarifa, o la señal 3 sin dato, o el equilibrio sin calcular; ni precio para no perder ni lo que recibe hoy): su texto es propio y distinto del de la 2, la 3 y la 4.
  TARIFA: (clave) => (clave === "ganancia-real" ? S.FALTA_TARIFA_GANANCIA : clave === "escenarios" ? S.SIN_REFERENCIA_ESCENARIOS : S.FALTA_TARIFA_TRII),
  TARIFA_INVIABLE: () => S.TARIFA_INVIABLE,
  AJUSTE_NO_CIERRA: () => S.AJUSTE_NO_CIERRA,
  COSTO: () => S.COSTO,
  CANTIDAD_SOBRE_LO_TENIDO: () => S.CANTIDAD_SOBRE_LO_TENIDO,
  // cada señal con su texto y su mínimo, sin constante compartida: la 5 mide 200 cierres en 365 días; la 6 (y la 8), 250 cierres de la serie.
  // la 8 mira el plazo de 3 meses: su mínimo sale de MINIMO_CIERRES_ESCENARIOS (nunca un literal).
  HISTORIA_INSUFICIENTE: (clave) =>
    clave === "historia" ? S.historiaInsuficienteAnual(MINIMO_CIERRES_HISTORIA, VENTANA_DIAS_HISTORIA)
      : clave === "escenarios" ? S.historiaInsuficienteEscenarios(S.plazoMeses(PLAZO_PRINCIPAL_ESCENARIOS), MINIMO_CIERRES_ESCENARIOS[PLAZO_PRINCIPAL_ESCENARIOS])
      : S.historiaInsuficiente(MINIMO_CIERRES_TENDENCIA),
  // la 5 no emite EVENTO_EN_VENTANA (spec E3b, 17-12) y no tiene texto autorizado: si llegara, se dice sin inventar.
  EVENTO_EN_VENTANA: () => S.MOTIVO_DESCONOCIDO,
  SIN_UMBRALES: () => S.SIN_UMBRALES,
  PUNTAS_NO_ESCRITAS: () => S.PUNTAS_NO_ESCRITAS,
  FALTA_UNA: () => S.FALTA_UNA,
  NO_VALIDA: () => S.NO_VALIDA,
  COMPRA_MAYOR_QUE_VENTA: () => S.COMPRA_MAYOR_QUE_VENTA,
  HORA_NO_VALIDA: () => S.HORA_NO_VALIDA,
  LIMITES_DE_BANDA: () => S.LIMITES_DE_BANDA,
  // la 8 (E3b (b) · B5): tres motivos propios
  SIN_CIERRES: () => S.SIN_CIERRES,
  OCUPADO: () => S.OCUPADO,
  NO_CALCULADA: () => S.NO_CALCULADA,
};

/** El motivo de «sin dato» de la señal, en palabras. MOTIVO_DESCONOCIDO queda solo para la señal AUSENTE de la lista (#13: `motivo` null): un motivo que no es de MOTIVOS_SIN_DATO ya degradó en `sinDatoValido`, y una prueba cruza esa lista con PALABRAS. */
function motivoEnPalabras(clave: ClaveLinea, motivo: string | null, conPosicion: boolean): string {
  return motivo !== null && Object.hasOwn(PALABRAS, motivo) ? PALABRAS[motivo as MotivoLinea](clave, conPosicion) : S.MOTIVO_DESCONOCIDO;
}

type LineaInformativa = Extract<LineaSenalDueno, { readonly estado: "INFORMATIVA" }>;
/** El texto lo parsea Prisma.Decimal (como lo hace el render) y da un número finito, y además pasa el criterio tolerante de `aCentavos`. Nada de regex: la notación con exponente vale. */
const decimalFinito = (x: unknown): boolean => {
  if (typeof x !== "string" || aCentavos(x) === null) return false;
  try { return new Prisma.Decimal(x).isFinite(); } catch { return false; }
};
const ANTES_DE_LA_EX: readonly string[] = ["LO_PIERDE_SI_VENDE_ANTES", "LO_RECIBE_SI_COMPRA_ANTES"];
const COBRA: readonly string[] = ["CUMPLE", "NO_CUMPLE", "POR_VERIFICAR"];
/** Del dividendo, además de la forma: `dias` entero no negativo y los enums cerrados (antesDeLaEx y, en pesos, cobra); la moneda ya la fija la forma (COP o USD). */
function dividendoValido(v: unknown): boolean {
  const d = v as Record<string, unknown>;
  return enteroSeguro(d.dias) && ANTES_DE_LA_EX.includes(d.antesDeLaEx as string) && (d.moneda !== "COP" || COBRA.includes(d.cobra as string));
}
/** Cada campo numérico de la señal (CAMPOS_NUMERICOS) que trae el valor es un decimal finito. La forma ya se comprobó: solo están las claves de la forma. */
const numericosValidos = (clave: string, valor: unknown): boolean => (clave !== "dividendo" || dividendoValido(valor)) && (CAMPOS_NUMERICOS[clave] ?? []).every((k) => !Object.hasOwn(valor as object, k) || decimalFinito((valor as Record<string, unknown>)[k]));
/** MEDIO 1 (React): el cliente no confía en el tipo; una INFORMATIVA solo se lee si su valor cumple su forma (la tabla de la fila, `valorCumpleForma`). */
const informativaValida = (s: LineaSenalDueno): s is LineaInformativa => s.estado === "INFORMATIVA" && s.umbral === null && s.motivoSinDato === null && valorCumpleForma(s.clave, s.valor) && numericosValidos(s.clave, s.valor);
/**
 * MEDIO 3 (React): los campos de cada señal que la vista pasa a puntos, porcentajeDe, pesos, dolares o conMiles. Cada uno es un texto que Prisma.Decimal parsea a un número finito
 * (el criterio tolerante de `aCentavos`; vale la notación con exponente). Una prueba cruza estas dos listas con las claves de FORMAS_VALOR: una clave nueva se decide aquí.
 */
export const CAMPOS_NUMERICOS: Readonly<Record<string, readonly string[]>> = {
  dividendo: ["valorPorAccion", "total", "acciones"],
  comision: ["total", "pct"],
  "no-perder": ["precio", "distanciaPct"],
  "ganancia-real": ["recibeNeto", "costoPromedio", "costoDeLoVendido", "ganancia"],
  tendencia: ["media50", "media200", "diferenciaPct", "volatilidadMensualPct"],
  puntas: ["compra", "venta", "diferencia", "diferenciaPct"],
  // la 8: la referencia (pesos con 2 decimales fijos); sus plazos son una lista de objetos que la forma (`valorCumpleForma`) ya revisa campo por campo
  escenarios: ["referencia"],
};
/** Lo que NO es numérico: fechas (`fecha()` es tolerante), enums, el booleano `aplica`, la nota y `dias` (un número ya tipado por la forma). Su contenido va a E3'. */
export const CAMPOS_NO_NUMERICOS: Readonly<Record<string, readonly string[]>> = {
  dividendo: ["fechaEx", "dias", "fechaPago", "antesDeLaEx", "moneda", "cobra"],
  comision: [],
  "no-perder": [],
  "ganancia-real": ["aplica", "nota"],
  tendencia: ["tendencia"],
  puntas: [],
  escenarios: ["lado", "plazos"],
};
/**
 * E3b (a) · la 5 (`historia`, solo con umbral, solo en la v3): sus campos por clase, como las listas de arriba. Una prueba cruza estas tres listas con la forma de la 5 (`FORMAS_VALOR_CON_UMBRAL_V3`).
 * Numéricos: las medias y las cinco distancias, textos que Prisma.Decimal parsea a un número finito. Precios: el máximo y el mínimo del año, {precio, dia}; el `precio` es decimal finito. Lo demás: el conteo de cierres (entero), el extremo y el booleano.
 */
export const CAMPOS_NUMERICOS_HISTORIA: readonly string[] = ["media50", "media200", "distanciaMaximoPct", "distanciaMinimoPct", "distanciaMedia50Pct", "distanciaMedia200Pct", "distanciaCercanaPct"];
export const PRECIOS_HISTORIA: readonly string[] = ["maximo52", "minimo52"];
export const CAMPOS_NO_NUMERICOS_HISTORIA: readonly string[] = ["cierresEnVentana", "extremoCercano", "fueraDelRango"];
const enteroSeguro = (n: unknown): boolean => typeof n === "number" && Number.isSafeInteger(n) && n >= 0;
/** La historia que usó la tendencia: `usados` y `noVerificados` enteros seguros y no negativos. */
const historiaValida = (h: unknown): boolean => typeof h === "object" && h !== null && enteroSeguro((h as Record<string, unknown>).usados) && enteroSeguro((h as Record<string, unknown>).noVerificados);
/** El umbral que trae una línea, tal cual viene (el tipo de la v5 dice null; la v6 trae también el del SIN_DATO con fila): se lee sin confiar en el tipo. */
const umbralDeLinea = (s: LineaSenalDueno): unknown => (s as { readonly umbral?: unknown }).umbral;
/**
 * La forma con umbral que corresponde a la versión de las señales de la fila: la v3 trae la 5 y la banda de las puntas; la v1 y la v2 (solo lectura) se leen con la forma de la v2, como siempre (la v1 nunca trae umbral).
 * Una versión que no es de las señales (ausente, de otro tipo o desconocida) no tiene forma: la vista no adivina y degrada.
 */
const formaDe = (version: unknown): VersionForma | undefined => (ordenDeSenales(version) === undefined ? undefined : version === "senales-v3" ? "senales-v3" : "senales-v2");
/**
 * Un SIN_DATO es válido con valor null y un motivo (texto) de la lista de SU clave (`MOTIVOS_SIN_DATO`, hoja de tipos.ts), solo para las claves de la versión de la fila (`orden`). Su umbral es null (la v5, o SIN_UMBRALES,
 * que nunca lo lleva) o, en una señal con umbral y con otro motivo, un umbral válido (la v6 con fila). La vista acepta null o válido. Lo demás degrada.
 */
function sinDatoValido(s: LineaSenalDueno, orden: readonly string[], forma: VersionForma): boolean {
  if (s.estado !== "SIN_DATO" || !orden.includes(s.clave) || s.valor !== null || typeof s.motivoSinDato !== "string") return false;
  if (!(MOTIVOS_SIN_DATO[s.clave] as readonly string[]).includes(s.motivoSinDato)) return false;
  const umbral = umbralDeLinea(s);
  if (umbral === null) return true;
  return s.motivoSinDato !== "SIN_UMBRALES" && Object.hasOwn(UNIDAD_UMBRAL, s.clave) && umbralValido(s.clave, umbral, forma);
}
/**
 * Ronda 6 y E3' · T6: la regla completa. Hay `lista` (un arreglo) e `historia` bien formada, una versión de las señales conocida, y cada línea es de esa versión y es SIN_DATO, INFORMATIVA con forma válida o con umbral (aviso o sin aviso)
 * con su umbral y su valor válidos; cualquier otro estado degrada.
 */
export function senalesCumplenForma(senales: SenalesParaVista): boolean {
  const orden = ordenDeSenales(senales.version);
  const forma = formaDe(senales.version);
  if (orden === undefined || forma === undefined) return false;
  return Array.isArray(senales.lista) && historiaValida(senales.historia)
    && senales.lista.every((s) => s !== null && typeof s === "object" && (sinDatoValido(s, orden, forma) || (orden.includes(s.clave) && (informativaValida(s) || conUmbralValida(s, forma)))));
}

// ---- E3' · T6 · las líneas v6: con aviso y sin aviso, con su umbral
/** Los estados de una línea con umbral (con aviso y sin aviso): se reconocen con los predicados de tipos.ts, nunca por su literal (estado.candado). */
type LineaConUmbral = Extract<LineaSenalDueno, { readonly estado: Exclude<EstadoSenal, "INFORMATIVA" | "SIN_DATO"> }>;
/** La unidad del umbral de cada señal con umbral del DTO (días para el dividendo, % para las demás). */
const UNIDAD_UMBRAL: Readonly<Record<string, string>> = { dividendo: "dias", comision: "%", historia: "%", puntas: "%" };
const esObjeto = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const mismasClaves = (o: Record<string, unknown>, claves: readonly string[]): boolean => Object.keys(o).length === claves.length && claves.every((k) => Object.hasOwn(o, k));
const cantidadDesdeValida = (c: unknown): boolean =>
  esObjeto(c) && ((c.tipo === "NUNCA_BAJA" && mismasClaves(c, ["tipo"])) || (c.tipo === "DESDE" && mismasClaves(c, ["tipo", "cantidad"]) && typeof c.cantidad === "string" && ENTERO_CANTIDAD_DESDE.test(c.cantidad)));
/** El umbral de una línea con fila: la misma regla con la que se guarda (`umbralCumple`, formas-valor.ts): solo `valor` y `unidad`, el valor un decimal sin signo ni exponente de hasta 24 y 24 cifras, la unidad la de su señal. */
const umbralValido = (clave: string, u: unknown, forma: VersionForma): boolean => umbralCumple(clave, u, forma);
/** El valor de la 5 con umbral: la forma exacta de la v3 (claves y hojas), y decimales finitos en cada campo que la vista pasa a puntos o a pesos, incluido el `precio` del máximo y del mínimo. */
function valorHistoriaValido(v: unknown): boolean {
  if (!valorCumpleForma("historia", v, true, "senales-v3") || !esObjeto(v)) return false;
  return CAMPOS_NUMERICOS_HISTORIA.every((k) => decimalFinito(v[k])) && PRECIOS_HISTORIA.every((k) => decimalFinito((v[k] as { readonly precio: unknown }).precio)) && enteroSeguro(v.cierresEnVentana);
}
/** El valor de una línea con umbral: las claves exactas de su señal en esa versión, con decimales finitos donde la vista los pasa a números. Las puntas de la v3 suman `banda` (REVISADA o SIN_PRECIO_TRII). */
function valorConUmbralValido(clave: string, v: unknown, forma: VersionForma): boolean {
  if (clave === "dividendo") return valorCumpleForma("dividendo", v) && numericosValidos("dividendo", v);
  if (clave === "historia") return forma === "senales-v3" && valorHistoriaValido(v);
  if (!esObjeto(v)) return false;
  if (clave === "comision") return mismasClaves(v, ["total", "pct", "cantidadDesde"]) && decimalFinito(v.total) && decimalFinito(v.pct) && cantidadDesdeValida(v.cantidadDesde);
  const conBanda = forma === "senales-v3";
  return clave === "puntas" && mismasClaves(v, conBanda ? [...CLAVES_PUNTAS_V2, "banda"] : CLAVES_PUNTAS_V2)
    && ["compra", "venta", "diferencia", "medio", "diferenciaPct"].every((k) => decimalFinito(v[k])) && (v.hora === null || typeof v.hora === "string")
    && (!conBanda || (ESTADOS_BANDA as readonly unknown[]).includes(v.banda));
}
const CLAVES_PUNTAS_V2: readonly string[] = ["compra", "venta", "diferencia", "medio", "diferenciaPct", "hora"];
/** Línea con umbral válida (aviso o sin aviso): señal con umbral, sin motivo, con su umbral en su unidad y su valor completo. */
const conUmbralValida = (s: LineaSenalDueno, forma: VersionForma): s is LineaConUmbral =>
  esEstadoConUmbral(s.estado) && Object.hasOwn(UNIDAD_UMBRAL, s.clave) && s.motivoSinDato === null && umbralValido(s.clave, s.umbral, forma) && valorConUmbralValido(s.clave, s.valor, forma);

/** El sufijo del umbral de una línea con fila: «· avisa con 15 días o menos» (dividendo), «· avisa a menos de 10 %» (historia) o «· avisa sobre 1 %». */
const sufijoUmbral = (clave: string, umbral: { readonly valor: string }): string =>
  clave === "dividendo" ? S.AVISA_DIAS(new Prisma.Decimal(umbral.valor).toFixed()) : clave === "historia" ? S.AVISA_A_MENOS_DE(puntosLimpios(umbral.valor)) : S.AVISA_SOBRE(puntosLimpios(umbral.valor));
/** «1 %», «0,5 %»: el UMBRAL como se configuró, sin ceros a la derecha. Las cifras calculadas van con 2 decimales fijos, como la zona. */
const puntosLimpios = (valor: string): string => puntos(valor, DOS_DECIMALES, false).replace(/,(\d*?)0* %$/, (_t, d: string) => (d === "" ? " %" : `,${d} %`));
type ValorDividendoVista = Extract<LineaInformativa, { readonly clave: "dividendo" }>["valor"];
const dineroDividendo = (v: ValorDividendoVista) => (x: string): string => (v.moneda === "USD" ? dolares(x) : pesos(x));
/** La línea larga del dividendo (señal 1), con o sin umbral. */
function textoDividendo(v: ValorDividendoVista): string {
  const usd = v.moneda === "USD";
  const dinero = dineroDividendo(v);
  const antes = v.antesDeLaEx === "LO_PIERDE_SI_VENDE_ANTES" ? S.DIVIDENDO_VENDE_ANTES : S.DIVIDENDO_COMPRA_ANTES;
  const base = S.dividendo(v.dias, fecha(v.fechaEx), fecha(v.fechaPago), dinero(v.valorPorAccion), dinero(v.total), conMiles(v.acciones), usd, antes);
  return v.moneda === "COP" && v.cobra === "POR_VERIFICAR" ? `${base} ${S.DIVIDENDO_POR_VERIFICAR}` : base;
}
/** El texto de una línea con umbral: el aviso (igual en la vista principal y en el detalle salvo el dividendo, que en el detalle es la línea larga) o el detalle de lo que no pasa. */
function textoConUmbral(s: LineaConUmbral, paraAviso: boolean): string {
  const aviso = esEstadoAviso(s.estado);
  switch (s.clave) {
    case "dividendo": {
      if (paraAviso) return S.avisoDividendo(s.valor.dias, fecha(s.valor.fechaEx), dineroDividendo(s.valor)(s.valor.valorPorAccion), s.valor.antesDeLaEx === "LO_PIERDE_SI_VENDE_ANTES");
      return `${textoDividendo(s.valor)}${sufijoUmbral(s.clave, s.umbral)}`;
    }
    case "comision": {
      const umbral = puntosLimpios(s.umbral.valor);
      const porcentaje = puntos(s.valor.pct, DOS_DECIMALES, false);
      if (!aviso) return S.comisionSinAviso(pesos(s.valor.total), porcentaje, umbral);
      const desde = s.valor.cantidadDesde;
      return desde.tipo === "DESDE" ? S.avisoComisionDesde(porcentaje, conMiles(desde.cantidad), umbral) : S.avisoComisionNunca(porcentaje, umbral);
    }
    case "historia": return textoHistoria(s.valor, s.umbral, paraAviso);
    case "puntas": {
      const base = S.puntas(pesos(s.valor.compra), pesos(s.valor.venta), pesos(s.valor.diferencia), puntos(s.valor.diferenciaPct, DOS_DECIMALES, false));
      const umbral = puntosLimpios(s.umbral.valor);
      // E3b (a) · la banda del precio de trii: solo SIN_PRECIO_TRII agrega texto, con aviso o sin él; REVISADA (y las filas de la v2, que no la traen) no agregan nada.
      const banda = s.valor.banda === "SIN_PRECIO_TRII" ? S.SIN_PRECIO_TRII : "";
      return `${base}${aviso ? S.PASA_DEL(umbral) : S.AVISA_SOBRE(umbral)}${banda}`;
    }
  }
}
type ValorHistoriaVista = Extract<LineaConUmbral, { readonly clave: "historia" }>["valor"];
/**
 * La distancia como se dice en el texto: el VALOR ABSOLUTO (el sentido lo dicen las palabras) con coma decimal, a lo más dos decimales y sin ceros a la derecha («2,5 %», «31 %»).
 * Un «a 10 %» junto a «avisa a menos de 10 %» se contradice: si el redondeo mostraría EXACTAMENTE el umbral y el valor real está por debajo de él, se muestra TRUNCADO a dos decimales (9,996 es «9,99 %»).
 * Un valor en el umbral o sobre él, o que el redondeo no confunde con el umbral, se redondea como siempre.
 */
function distanciaAbs(distanciaPct: string, umbralValor: string): string {
  const distancia = new Prisma.Decimal(distanciaPct).abs();
  const redondeada = puntosLimpios(distancia.toFixed());
  if (redondeada !== puntosLimpios(umbralValor) || !distancia.lt(new Prisma.Decimal(umbralValor))) return redondeada;
  return puntosLimpios(distancia.toDecimalPlaces(DOS_DECIMALES, Prisma.Decimal.ROUND_DOWN).toFixed());
}
/**
 * La 5 (E3b (a), textos autorizados por Fábrica Inv, 17-12). El aviso de la vista principal dice el extremo más cercano («Precio: a 2,5 % del máximo del año») o, con el precio fuera del rango, «sobre el máximo» / «bajo el mínimo» sin cifra.
 * El detalle es siempre la línea larga, con las dos distancias, los cierres usados, las medias y el umbral; las medias salen solo aquí y no avisan (el estado de aviso viene del DTO, nunca de ellas).
 */
function textoHistoria(v: ValorHistoriaVista, umbral: { readonly valor: string }, paraAviso: boolean): string {
  const sobreElMaximo = v.fueraDelRango && v.extremoCercano === "MAXIMO";
  const bajoElMinimo = v.fueraDelRango && v.extremoCercano === "MINIMO";
  if (paraAviso) return sobreElMaximo ? S.AVISO_SOBRE_EL_MAXIMO : bajoElMinimo ? S.AVISO_BAJO_EL_MINIMO : S.avisoHistoria(distanciaAbs(v.distanciaCercanaPct, umbral.valor), v.extremoCercano);
  const delMaximo = sobreElMaximo ? S.SOBRE_EL_MAXIMO : S.aDelMaximo(distanciaAbs(v.distanciaMaximoPct, umbral.valor));
  const delMinimo = bajoElMinimo ? S.BAJO_EL_MINIMO : S.aDelMinimo(distanciaAbs(v.distanciaMinimoPct, umbral.valor));
  return `${S.historia(pesos(v.maximo52.precio), pesos(v.minimo52.precio), delMaximo, delMinimo, v.cierresEnVentana, pesos(v.media50), pesos(v.media200))}${sufijoUmbral("historia", umbral)}`;
}

/** El texto de una señal con valor (INFORMATIVA). */
function textoConValor(s: LineaInformativa): string {
  switch (s.clave) {
    case "dividendo": return textoDividendo(s.valor);
    case "comision": return S.comision(pesos(s.valor.total), puntos(s.valor.pct, DOS_DECIMALES, false));
    case "no-perder": return S.noPerder(pesos(s.valor.precio), puntos(s.valor.distanciaPct, UN_DECIMAL, true));
    case "ganancia-real": {
      const v = s.valor;
      if (!v.aplica) return S.NO_APLICA_EN_COMPRA;
      const costo = pesos(v.costoPromedio);
      const signo = signoDe(v.ganancia);
      if (signo === 0) return S.SIN_GANANCIA_NI_PERDIDA(costo);
      return signo > 0 ? S.gananciaReal(pesosAbs(v.ganancia), costo) : S.perdidaReal(pesosAbs(v.ganancia), costo);
    }
    case "tendencia": return S.tendencia(s.valor.tendencia, puntos(sinSigno(s.valor.diferenciaPct), UN_DECIMAL, false), puntos(sinSigno(s.valor.volatilidadMensualPct), UN_DECIMAL, false));
    case "puntas": return S.puntas(pesos(s.valor.compra), pesos(s.valor.venta), pesos(s.valor.diferencia), puntos(s.valor.diferenciaPct, DOS_DECIMALES, false));
    case "escenarios": return textoEscenarios(s.valor);
  }
}

/** El 5 % de los casos más bajos de un plazo, con su signo en palabras (nunca «peor» ni «mejor»): en una compra, ganancia o pérdida (o ninguna de las dos); en una venta, más, menos o igual que hoy. El signo es el de la cifra redondeada a centavos. */
function cincoPorCiento(lado: ValorEscenariosV3["lado"], p5: string): string {
  const signo = signoDe(p5);
  const monto = pesosAbs(p5);
  if (lado === "COMPRA") return signo === 0 ? S.SIN_GANANCIA_NI_PERDIDA_EN_5 : signo > 0 ? S.gananciaEn5(monto) : S.perdidaEn5(monto);
  return signo === 0 ? S.IGUAL_QUE_HOY_EN_5 : signo > 0 ? S.masQueHoyEn5(monto) : S.menosQueHoyEn5(monto);
}
/** «historia insuficiente (410 de 500 cierres)» sin el plazo: los cierres y el mínimo salen del valor, con puntos de mil. */
export const insuficienteDe = (p: Extract<PlazoEscenarioV3, { readonly estado: "INSUFICIENTE" }>): string => S.historiaInsuficientePlazo(conMiles(String(p.cierres)), conMiles(String(p.minimo)));
function textoPlazoEscenario(lado: ValorEscenariosV3["lado"], p: PlazoEscenarioV3): string {
  const plazo = S.plazoMeses(p.meses);
  return p.estado === "OK" ? S.plazoEscenario(plazo, pctEscenario(p.probabilidadPct), cincoPorCiento(lado, p.p5)) : S.plazoInsuficiente(plazo, conMiles(String(p.cierres)), conMiles(String(p.minimo)));
}
/** La línea de la 8 (una sola, con los plazos en el orden 1, 3, 6 y 12 que trae el valor; la forma ya lo exigió): el comienzo con su referencia y los 4 plazos unidos con « · ». */
function textoEscenarios(v: ValorEscenariosV3): string {
  const referencia = pesos(v.referencia);
  return S.unirEscenarios([v.lado === "COMPRA" ? S.escenariosCompra(referencia) : S.escenariosVenta(referencia), ...v.plazos.map((p) => textoPlazoEscenario(v.lado, p))]);
}

/** Un entero escrito con puntos de mil: «1237» es «1.237». */
const conMiles = (entero: string): string => entero.replace(/\B(?=(\d{3})+(?!\d))/g, ".");

const INFORMATIVAS: ReadonlySet<string> = new Set(["no-perder", "ganancia-real", "tendencia", "escenarios"]);

/** «Dividendo: sin dato», y con el umbral de su fila (v6) «Dividendo: sin dato · avisa con 15 días o menos». Ya validado: el umbral es null o válido. */
function sinDatoLinea(clave: ClaveLinea, s?: LineaSenalDueno): LineaSenal {
  const umbral = s === undefined ? null : umbralDeLinea(s);
  const sufijo = umbral === null ? "" : sufijoUmbral(clave, umbral as { readonly valor: string });
  return { clave, estado: "SIN_DATO", texto: `${S.NOMBRE[clave][0]!.toUpperCase()}${S.NOMBRE[clave].slice(1)}: ${S.SIN_DATO}${sufijo}`, informativa: false, aviso: false };
}

/** La palabra con la que empieza la línea de detalle de un aviso: la del aviso de la vista principal, salvo la 5, cuyo detalle empieza por «Historia:» (el aviso, por «Precio:»). El texto de la línea siempre empieza por ella. */
const palabraDeLinea = (clave: LineaConUmbral["clave"]): string => (clave === "historia" ? S.PALABRA_DETALLE_HISTORIA : S.PALABRA_AVISO[clave]);

/** La línea de una señal; `s` ausente (la lista no la trae, #13) es un caso propio: «Sin dato», nunca omitida. */
function lineaDe(clave: ClaveLinea, s: LineaSenalDueno | undefined, historia: SenalesDueno["historia"]): LineaSenal {
  if (s === undefined || s.estado === "SIN_DATO") return sinDatoLinea(clave, s);
  if (s.estado !== "INFORMATIVA") return { clave, estado: s.estado, texto: textoConUmbral(s, false), informativa: false, aviso: esEstadoAviso(s.estado), ...(esEstadoAviso(s.estado) ? { palabra: palabraDeLinea(s.clave) } : {}) };
  const marca = s.clave === "tendencia" && historia.noVerificados > 0 ? { noVerificados: S.noVerificados(historia.noVerificados, historia.usados) } : {};
  return { clave, estado: s.estado, texto: textoConValor(s), informativa: INFORMATIVAS.has(s.clave), aviso: false, ...marca };
}

/** Las señales con umbral, en su orden: en la v3 son cuatro (1, 2, 5 y 7); en la v1 y la v2, las tres de siempre (se filtran por el orden de la versión de la fila). */
const CON_UMBRAL = ["dividendo", "comision", "historia", "puntas"] as const;
/** Los avisos de la vista principal: las señales en aviso, en el orden de las señales, con su palabra en negrita al comienzo. */
const avisosDe = (halladas: readonly { readonly clave: ClaveLinea; readonly s: LineaSenalDueno | undefined }[]): readonly AvisoSenal[] =>
  halladas.flatMap(({ clave, s }) => (s !== undefined && s.estado !== "INFORMATIVA" && s.estado !== "SIN_DATO" && esEstadoAviso(s.estado) ? [{ clave, palabra: S.PALABRA_AVISO[s.clave], texto: textoConUmbral(s, true) }] : []));
/**
 * «Sin avisos» solo con la tabla a la vista (GATE #3): ningún aviso, las señales con umbral de la versión presentes y miradas o sin dato por otra causa que SIN_UMBRALES, y al menos una con su umbral (sin aviso).
 * Con alguna señal sin dato, la línea nunca es «Sin avisos» a secas: lleva «· sin dato: …» (`aVistaSenales`).
 */
function hayTablaSinAvisos(lista: readonly LineaSenalDueno[], avisos: readonly AvisoSenal[], orden: readonly string[]): boolean {
  if (avisos.length > 0) return false;
  const conUmbral = CON_UMBRAL.filter((c) => orden.includes(c)).map((c) => deClave(lista, c));
  const miradaOSinOtroMotivo = (s: LineaSenalDueno | undefined): boolean =>
    s !== undefined && (esEstadoConUmbral(s.estado) || (s.estado === "SIN_DATO" && s.motivoSinDato !== "SIN_UMBRALES"));
  return conUmbral.every(miradaOSinOtroMotivo) && conUmbral.some((s) => s !== undefined && esEstadoConUmbral(s.estado));
}

/** Lo que la zona lee de la 8: su valor (INFORMATIVA, del lado que se pide) o, si no hay valor, la línea que lo dice («Sin dato: escenarios, <motivo>»). */
export type OchoLeida = { readonly tipo: "VALOR"; readonly valor: ValorEscenariosV3 } | { readonly tipo: "SIN_DATO"; readonly texto: string };
/**
 * B5 · D4 y D-B5-2: la línea principal de probabilidad y la sección «Probabilidad» salen SOLO de la 8, nunca del motor. `senales` ya cumple su forma (null si no: las degradadas dicen «Sin dato: las señales»);
 * la 8 ausente de la lista (v1 y v2, solo lectura) o SIN_DATO dice su motivo; una 8 de otro lado que la orden no se lee (el cruce de la referencia con lo que la zona muestra lo hace vista.ts).
 */
export function leerOcho(senales: SenalesParaVista | null, lado: ValorEscenariosV3["lado"]): OchoLeida {
  if (senales === null) return { tipo: "SIN_DATO", texto: S.DEGRADADAS };
  const s = deClave(senales.lista, "escenarios");
  if (s !== undefined && s.estado === "INFORMATIVA") return s.valor.lado === lado ? { tipo: "VALOR", valor: s.valor } : { tipo: "SIN_DATO", texto: S.sinDato([S.NOMBRE.escenarios]) };
  const motivo = s === undefined || s.estado !== "SIN_DATO" ? null : s.motivoSinDato;
  return { tipo: "SIN_DATO", texto: S.sinDato([S.conMotivo(S.NOMBRE.escenarios, motivoEnPalabras("escenarios", motivo, false))]) };
}

/** `conPosicion`: si la orden es sobre una especie que se tiene (D2); solo cambia el motivo de SIN_DECRETO. */
export function aVistaSenales(senales: SenalesParaVista | null, conPosicion = false): VistaSenales | null {
  if (senales === null) return null;
  // #13: una señal que falta en la lista no se omite en silencio: sale «Sin dato» con el motivo desconocido.
  // MEDIO 1: si cualquier línea no cumple su forma, las señales se degradan todas (la misma línea de `senales` null): o salen todas las de la versión bien o sale la degradada.
  const orden = ordenDeSenales(senales.version);
  if (orden === undefined || !senalesCumplenForma(senales)) return null;
  const halladas = orden.map((clave) => ({ clave, s: deClave(senales.lista, clave) }));
  const lineas = halladas.map(({ clave, s }) => lineaDe(clave, s, senales.historia));
  const sin = halladas.filter(({ s }) => s === undefined || s.estado === "SIN_DATO");
  const avisos = avisosDe(halladas);
  const sinAvisos = hayTablaSinAvisos(senales.lista, avisos, orden);
  const nombres = sin.map(({ clave }) => S.NOMBRE[clave]);
  const principal = sinAvisos ? (sin.length === 0 ? S.SIN_AVISOS : S.sinAvisosConSinDato(nombres)) : sin.length === 0 ? null : S.sinDato(nombres);
  return {
    lineas,
    avisos,
    sinAvisos,
    principal,
    sinDato: sin.length === 0 ? null : S.sinDato(sin.map(({ clave, s }) => S.conMotivo(S.NOMBRE[clave], motivoEnPalabras(clave, s?.motivoSinDato ?? null, conPosicion)))),
  };
}

