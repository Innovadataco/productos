/**
 * E2' · D-039 fase 2 · la vista de las señales del dueño: de `SenalesDueno` (DTO cerrado, sin color) a las líneas de «Ver detalle», a la línea de lo que no tiene dato (vista
 * principal y final del detalle) y a la marca de cierres no verificados. Puro y determinista; todo texto sale de textos-senales.ts. E3' · T6: las líneas con aviso y sin aviso (v6, con su
 * umbral) se leen si cumplen su forma; el color no viaja: «aviso» sale del estado de aviso y solo de él, y «Sin avisos» solo con la tabla a la vista (ninguna con umbral en SIN_UMBRALES,
 * GATE #3). `null` = las señales se degradaron (D9).
 */
import { Prisma } from "@prisma/client";
import { dolares } from "@/datos-oficiales/decretos/moneda";
import type { LineaSenalDueno, SenalesDueno } from "@/operar/guardadas/dto-dueno";
import { ENTERO_CANTIDAD_DESDE, umbralCumple, valorCumpleForma } from "@/operar/guardadas/formas-valor";
import { MINIMO_CIERRES_TENDENCIA } from "@/operar/senales/minimo-cierres";
import { ORDEN_SENALES } from "@/operar/senales/orden-senales";
import { esEstadoAviso, esEstadoConUmbral, MOTIVOS_SIN_DATO, type ClaveSenal, type EstadoSenal, type MotivoSinDatoDe } from "@/operar/senales/tipos";
import { fecha } from "../../tablero/formato";
import { aCentavos, pesos, pesosAbs, porcentajeDe, signoDe } from "./formato";
import { TEXTOS_SENALES as S } from "./textos-senales";

/**
 * Lo que la vista lee de las señales: las del DTO (`lista` en v5) o la lista ancha, con las variantes v6 (con aviso y sin aviso). `SenalesDueno` es asignable a este tipo; la vista no
 * confía en el tipo (`senalesCumplenForma`).
 */
export type SenalesParaVista = Omit<SenalesDueno, "lista"> & { readonly lista: readonly LineaSenalDueno[] };

/** Una línea de «Ver detalle»: una por señal (1, 2, 3, 4, 6, 7), en ese orden. */
export interface LineaSenal {
  readonly clave: ClaveSenal;
  readonly estado: EstadoSenal;
  readonly texto: string;
  /** Solo en un aviso: la línea va en rojo. */
  readonly aviso: boolean;
  /** Solo en un aviso: la palabra con la que empieza el texto («Comisión:»), que el detalle pone en negrita (el color no es el único indicador). */
  readonly palabra?: string;
  /** Solo las señales sin umbral (3, 4 y 6) llevan la palabra «Informativa». */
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
  /** «Sin avisos» solo con la tabla a la vista: ningún aviso y las tres señales con umbral miradas (GATE #3). Entonces `principal` empieza por «Sin avisos». */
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

/** La señal de esa clave en la lista del DTO (la lista trae exactamente las 6; si faltara una, es SIN_DATO sin motivo conocido, nunca un valor inventado). */
type LineaDeLista = LineaSenalDueno;
const deClave = <C extends LineaDeLista["clave"]>(lista: readonly LineaDeLista[], clave: C): Extract<LineaDeLista, { clave: C }> | undefined =>
  lista.find((x): x is Extract<LineaDeLista, { clave: C }> => x.clave === clave);

/** El orden de las seis: el del módulo hoja (una sola fuente con el DTO). */
export const ORDEN_LINEAS = ORDEN_SENALES;
type ClaveLinea = (typeof ORDEN_LINEAS)[number];

type MotivoLinea = MotivoSinDatoDe<ClaveLinea>;
/** Las palabras de cada motivo de «sin dato»: exhaustivo; un motivo nuevo en MOTIVOS_SIN_DATO no compila sin su texto. `conPosicion` solo importa para SIN_DECRETO (D2). */
const PALABRAS: Readonly<Record<MotivoLinea, (clave: ClaveLinea, conPosicion: boolean) => string>> = {
  SIN_DECRETO: (_c, conPosicion) => (conPosicion ? S.SIN_DECRETO_CON_POSICION : S.SIN_DECRETO_SIN_POSICION),
  PROXIMA_EX_SIN_EFECTIVO: () => S.PROXIMA_EX_SIN_EFECTIVO,
  TARIFA: (clave) => (clave === "ganancia-real" ? S.FALTA_TARIFA_GANANCIA : S.FALTA_TARIFA_TRII),
  TARIFA_INVIABLE: () => S.TARIFA_INVIABLE,
  AJUSTE_NO_CIERRA: () => S.AJUSTE_NO_CIERRA,
  COSTO: () => S.COSTO,
  CANTIDAD_SOBRE_LO_TENIDO: () => S.CANTIDAD_SOBRE_LO_TENIDO,
  HISTORIA_INSUFICIENTE: () => S.historiaInsuficiente(MINIMO_CIERRES_TENDENCIA),
  SIN_UMBRALES: () => S.SIN_UMBRALES,
  PUNTAS_NO_ESCRITAS: () => S.PUNTAS_NO_ESCRITAS,
  FALTA_UNA: () => S.FALTA_UNA,
  NO_VALIDA: () => S.NO_VALIDA,
  COMPRA_MAYOR_QUE_VENTA: () => S.COMPRA_MAYOR_QUE_VENTA,
  HORA_NO_VALIDA: () => S.HORA_NO_VALIDA,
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
};
/** Lo que NO es numérico: fechas (`fecha()` es tolerante), enums, el booleano `aplica`, la nota y `dias` (un número ya tipado por la forma). Su contenido va a E3'. */
export const CAMPOS_NO_NUMERICOS: Readonly<Record<string, readonly string[]>> = {
  dividendo: ["fechaEx", "dias", "fechaPago", "antesDeLaEx", "moneda", "cobra"],
  comision: [],
  "no-perder": [],
  "ganancia-real": ["aplica", "nota"],
  tendencia: ["tendencia"],
  puntas: [],
};
const enteroSeguro = (n: unknown): boolean => typeof n === "number" && Number.isSafeInteger(n) && n >= 0;
/** La historia que usó la tendencia: `usados` y `noVerificados` enteros seguros y no negativos. */
const historiaValida = (h: unknown): boolean => typeof h === "object" && h !== null && enteroSeguro((h as Record<string, unknown>).usados) && enteroSeguro((h as Record<string, unknown>).noVerificados);
/** El umbral que trae una línea, tal cual viene (el tipo de la v5 dice null; la v6 trae también el del SIN_DATO con fila): se lee sin confiar en el tipo. */
const umbralDeLinea = (s: LineaSenalDueno): unknown => (s as { readonly umbral?: unknown }).umbral;
/**
 * Un SIN_DATO es válido con valor null y un motivo (texto) de la lista de SU clave (`MOTIVOS_SIN_DATO`, hoja de tipos.ts), solo para las seis claves del DTO. Su umbral es null (la v5, o SIN_UMBRALES,
 * que nunca lo lleva) o, en una señal con umbral y con otro motivo, un umbral válido (la v6 con fila). La vista no conoce la versión de la lista: acepta null o válido. Lo demás degrada.
 */
function sinDatoValido(s: LineaSenalDueno): boolean {
  if (s.estado !== "SIN_DATO" || !ORDEN_LINEAS.includes(s.clave) || s.valor !== null || typeof s.motivoSinDato !== "string") return false;
  if (!(MOTIVOS_SIN_DATO[s.clave] as readonly string[]).includes(s.motivoSinDato)) return false;
  const umbral = umbralDeLinea(s);
  if (umbral === null) return true;
  return s.motivoSinDato !== "SIN_UMBRALES" && Object.hasOwn(UNIDAD_UMBRAL, s.clave) && umbralValido(s.clave, umbral);
}
/** Ronda 6 y E3' · T6: la regla completa. Hay `lista` (un arreglo) e `historia` bien formada, y cada línea es SIN_DATO, INFORMATIVA con forma válida o con umbral (aviso o sin aviso) con su umbral y su valor válidos; cualquier otro estado degrada. */
export const senalesCumplenForma = (senales: SenalesParaVista): boolean =>
  Array.isArray(senales.lista) && historiaValida(senales.historia) && senales.lista.every((s) => s !== null && typeof s === "object" && (sinDatoValido(s) || informativaValida(s) || conUmbralValida(s)));

// ---- E3' · T6 · las líneas v6: con aviso y sin aviso, con su umbral
/** Los estados de una línea con umbral (con aviso y sin aviso): se reconocen con los predicados de tipos.ts, nunca por su literal (estado.candado). */
type LineaConUmbral = Extract<LineaSenalDueno, { readonly estado: Exclude<EstadoSenal, "INFORMATIVA" | "SIN_DATO"> }>;
/** La unidad del umbral de cada señal con umbral del DTO (días para el dividendo, % para las demás). */
const UNIDAD_UMBRAL: Readonly<Record<string, string>> = { dividendo: "dias", comision: "%", puntas: "%" };
const esObjeto = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const mismasClaves = (o: Record<string, unknown>, claves: readonly string[]): boolean => Object.keys(o).length === claves.length && claves.every((k) => Object.hasOwn(o, k));
const cantidadDesdeValida = (c: unknown): boolean =>
  esObjeto(c) && ((c.tipo === "NUNCA_BAJA" && mismasClaves(c, ["tipo"])) || (c.tipo === "DESDE" && mismasClaves(c, ["tipo", "cantidad"]) && typeof c.cantidad === "string" && ENTERO_CANTIDAD_DESDE.test(c.cantidad)));
/** El umbral de una línea con fila: la misma regla con la que se guarda (`umbralCumple`, formas-valor.ts): solo `valor` y `unidad`, el valor un decimal sin signo ni exponente de hasta 24 y 24 cifras, la unidad la de su señal. */
const umbralValido = (clave: string, u: unknown): boolean => umbralCumple(clave, u);
/** El valor de una línea con umbral: las claves exactas de su señal, con decimales finitos donde la vista los pasa a números. */
function valorConUmbralValido(clave: string, v: unknown): boolean {
  if (clave === "dividendo") return valorCumpleForma("dividendo", v) && numericosValidos("dividendo", v);
  if (!esObjeto(v)) return false;
  if (clave === "comision") return mismasClaves(v, ["total", "pct", "cantidadDesde"]) && decimalFinito(v.total) && decimalFinito(v.pct) && cantidadDesdeValida(v.cantidadDesde);
  return clave === "puntas" && mismasClaves(v, ["compra", "venta", "diferencia", "medio", "diferenciaPct", "hora"])
    && ["compra", "venta", "diferencia", "medio", "diferenciaPct"].every((k) => decimalFinito(v[k])) && (v.hora === null || typeof v.hora === "string");
}
/** Línea con umbral válida (aviso o sin aviso): señal con umbral, sin motivo, con su umbral en su unidad y su valor completo. */
const conUmbralValida = (s: LineaSenalDueno): s is LineaConUmbral =>
  esEstadoConUmbral(s.estado) && Object.hasOwn(UNIDAD_UMBRAL, s.clave) && s.motivoSinDato === null && umbralValido(s.clave, s.umbral) && valorConUmbralValido(s.clave, s.valor);

/** El sufijo del umbral de una línea con fila: «· avisa con 15 días o menos» (dividendo) o «· avisa sobre 1 %». */
const sufijoUmbral = (clave: string, umbral: { readonly valor: string }): string =>
  clave === "dividendo" ? S.AVISA_DIAS(new Prisma.Decimal(umbral.valor).toFixed()) : S.AVISA_SOBRE(puntosLimpios(umbral.valor));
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
    case "puntas": {
      const base = S.puntas(pesos(s.valor.compra), pesos(s.valor.venta), pesos(s.valor.diferencia), puntos(s.valor.diferenciaPct, DOS_DECIMALES, false));
      const umbral = puntosLimpios(s.umbral.valor);
      return `${base}${aviso ? S.PASA_DEL(umbral) : S.AVISA_SOBRE(umbral)}`;
    }
  }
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
  }
}

/** Un entero escrito con puntos de mil: «1237» es «1.237». */
const conMiles = (entero: string): string => entero.replace(/\B(?=(\d{3})+(?!\d))/g, ".");

const INFORMATIVAS: ReadonlySet<string> = new Set(["no-perder", "ganancia-real", "tendencia"]);

/** «Dividendo: sin dato», y con el umbral de su fila (v6) «Dividendo: sin dato · avisa con 15 días o menos». Ya validado: el umbral es null o válido. */
function sinDatoLinea(clave: ClaveLinea, s?: LineaSenalDueno): LineaSenal {
  const umbral = s === undefined ? null : umbralDeLinea(s);
  const sufijo = umbral === null ? "" : sufijoUmbral(clave, umbral as { readonly valor: string });
  return { clave, estado: "SIN_DATO", texto: `${S.NOMBRE[clave][0]!.toUpperCase()}${S.NOMBRE[clave].slice(1)}: ${S.SIN_DATO}${sufijo}`, informativa: false, aviso: false };
}

/** La línea de una señal; `s` ausente (la lista no la trae, #13) es un caso propio: «Sin dato», nunca omitida. */
function lineaDe(clave: ClaveLinea, s: LineaSenalDueno | undefined, historia: SenalesDueno["historia"]): LineaSenal {
  if (s === undefined || s.estado === "SIN_DATO") return sinDatoLinea(clave, s);
  if (s.estado !== "INFORMATIVA") return { clave, estado: s.estado, texto: textoConUmbral(s, false), informativa: false, aviso: esEstadoAviso(s.estado), ...(esEstadoAviso(s.estado) ? { palabra: S.PALABRA_AVISO[s.clave] } : {}) };
  const marca = s.clave === "tendencia" && historia.noVerificados > 0 ? { noVerificados: S.noVerificados(historia.noVerificados, historia.usados) } : {};
  return { clave, estado: s.estado, texto: textoConValor(s), informativa: INFORMATIVAS.has(s.clave), aviso: false, ...marca };
}

const CON_UMBRAL = ["dividendo", "comision", "puntas"] as const;
/** Los avisos de la vista principal: las señales en aviso, en el orden de las señales, con su palabra en negrita al comienzo. */
const avisosDe = (halladas: readonly { readonly clave: ClaveLinea; readonly s: LineaSenalDueno | undefined }[]): readonly AvisoSenal[] =>
  halladas.flatMap(({ clave, s }) => (s !== undefined && s.estado !== "INFORMATIVA" && s.estado !== "SIN_DATO" && esEstadoAviso(s.estado) ? [{ clave, palabra: S.PALABRA_AVISO[s.clave], texto: textoConUmbral(s, true) }] : []));
/** «Sin avisos» solo con la tabla a la vista (GATE #3): ningún aviso, las tres señales con umbral presentes y miradas o sin dato por otra causa que SIN_UMBRALES, y al menos una con su umbral (SIN_AVISO). */
function hayTablaSinAvisos(lista: readonly LineaSenalDueno[], avisos: readonly AvisoSenal[]): boolean {
  if (avisos.length > 0) return false;
  const tres = CON_UMBRAL.map((c) => deClave(lista, c));
  const miradaOSinOtroMotivo = (s: LineaSenalDueno | undefined): boolean =>
    s !== undefined && (esEstadoConUmbral(s.estado) || (s.estado === "SIN_DATO" && s.motivoSinDato !== "SIN_UMBRALES"));
  return tres.every(miradaOSinOtroMotivo) && tres.some((s) => s !== undefined && esEstadoConUmbral(s.estado));
}

/** `conPosicion`: si la orden es sobre una especie que se tiene (D2); solo cambia el motivo de SIN_DECRETO. */
export function aVistaSenales(senales: SenalesParaVista | null, conPosicion = false): VistaSenales | null {
  if (senales === null) return null;
  // #13: una señal que falta en la lista no se omite en silencio: sale «Sin dato» con el motivo desconocido.
  // MEDIO 1: si cualquier INFORMATIVA no cumple su forma, las señales se degradan todas (la misma línea de `senales` null): o salen las seis bien o sale la degradada.
  if (!senalesCumplenForma(senales)) return null;
  const halladas = ORDEN_LINEAS.map((clave) => ({ clave, s: deClave(senales.lista, clave) }));
  const lineas = halladas.map(({ clave, s }) => lineaDe(clave, s, senales.historia));
  const sin = halladas.filter(({ s }) => s === undefined || s.estado === "SIN_DATO");
  const avisos = avisosDe(halladas);
  const sinAvisos = hayTablaSinAvisos(senales.lista, avisos);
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

