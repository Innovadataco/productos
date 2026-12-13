/**
 * Constructores y validaciones comunes de las señales. Los tipos de `tipos.ts` ya cierran las combinaciones inválidas; aquí van las
 * únicas formas de armar cada estado: AVISO es siempre ROJO, solo una señal con umbral lleva umbral, el motivo es de su clave.
 * El umbral nunca nace aquí: llega de la fila de umbrales (o no llega, y la señal sale informativa).
 */
import { Prisma } from "@prisma/client";
import { CIFRAS_ORDEN } from "./cifras-orden";
import { MOTIVOS_SIN_DATO } from "./tipos";
import { esFilaDeUmbrales } from "./umbrales";
import type {
  ClaveConUmbral,
  ClaveSenal,
  ClaveSinUmbral,
  EstadoSenal,
  MotivoSinDatoDe,
  Senal,
  SenalAviso,
  SenalInformativaDe,
  SenalSinAviso,
  SenalSinDatoConUmbral,
  SenalSinFilaDe,
  SenalSinDatoSinUmbral,
  UmbralDe,
  UmbralSenal,
  UmbralesSenales,
  UnidadDe,
  ValorConUmbral,
  ValorInformativo,
} from "./tipos";

type Decimal = Prisma.Decimal;

/** Decimal a texto sin notación científica. */
export const texto = (d: Decimal): string => d.toFixed();

/** El 100 de los porcentajes: una sola constante para todas las señales. */
export const CIEN = 100;

/** Qué campo de la fila es el umbral de cada señal con umbral, y en qué unidad. La señal 7 usa la diferencia; la banda es de otra cuenta. */
const CAMPO_DE_UMBRAL = {
  dividendo: { campo: "dividendoDiasAviso", unidad: "dias" },
  comision: { campo: "comisionPctAviso", unidad: "%" },
  historia: { campo: "historiaDistanciaPctAviso", unidad: "%" },
  puntas: { campo: "puntasDiferenciaPctAviso", unidad: "%" },
} as const satisfies { readonly [C in ClaveConUmbral]: { readonly campo: keyof UmbralesSenales; readonly unidad: UnidadDe<C> } };

/**
 * El comparador de cada señal con umbral. La medida es una razón (numerador / denominador) y se compara SIN dividir:
 * numerador × escala contra umbral × denominador. `escala` es 100 cuando el umbral es un %, y 1 en días. Estricto (> o <) salvo el dividendo (≤).
 */
const REGLA = {
  dividendo: { escala: 1, avisa: (medida: Decimal, umbral: Decimal): boolean => medida.lte(umbral) },
  comision: { escala: CIEN, avisa: (medida: Decimal, umbral: Decimal): boolean => medida.gt(umbral) },
  historia: { escala: CIEN, avisa: (medida: Decimal, umbral: Decimal): boolean => medida.lt(umbral) },
  puntas: { escala: CIEN, avisa: (medida: Decimal, umbral: Decimal): boolean => medida.gt(umbral) },
} as const satisfies Record<ClaveConUmbral, { readonly escala: number; readonly avisa: (medida: Decimal, umbral: Decimal) => boolean }>;

/** ¿Es una clave que tiene umbral en la fila? (`Object.hasOwn`: «toString» y otras de la cadena de prototipos no cuentan). */
const esClaveConUmbral = (clave: ClaveSenal): clave is ClaveConUmbral => Object.hasOwn(CAMPO_DE_UMBRAL, clave);

/** Lo medido, como razón: porcentaje = numerador / denominador × 100; días = numerador / 1. */
export interface Medida {
  readonly numerador: Decimal;
  readonly denominador: Decimal;
}

/**
 * Valor de la orden y porcentaje: 40 cifras (cantidad de ≤ 20 cifras × precio de ≤ 20 cifras significativas cabe exacto en 40; ver `exigirOrden`).
 */
const Decimal40 = Prisma.Decimal.clone({ precision: 40 });
/**
 * Comparación contra el umbral: 80 cifras. La cuenta: numerador (≤ 40 cifras) × escala (100: 3 cifras) = 43; umbral (un number finito de 0 a 10.000, que
 * trae hasta 17 cifras significativas: la fila no limita sus decimales) × denominador (≤ 40 cifras) = 57. Ninguno pasa de 57, y 80 deja margen
 * para que ni el producto ni la comparación se redondeen (el borde exacto no cambia de lado).
 */
const Decimal80 = Prisma.Decimal.clone({ precision: 80 });

/** ¿La medida pasa el umbral de esa señal? (el comparador de su clave, exacto). */
export function avisaConUmbral(clave: ClaveConUmbral, medida: Medida, umbral: Decimal): boolean {
  if (!esClaveConUmbral(clave)) throw new TypeError(`Señal: «${String(clave)}» no tiene umbral.`);
  if (!medida.numerador.isFinite() || !medida.denominador.isFinite() || !medida.denominador.gt(0)) {
    throw new RangeError("Señal: la medida debe tener numerador finito y denominador finito mayor que cero.");
  }
  const { escala, avisa } = REGLA[clave];
  return avisa(new Decimal80(medida.numerador).mul(escala), new Decimal80(umbral).mul(medida.denominador));
}

/**
 * Los umbrales que salieron de `umbralDeFila`, en ejecución, con la clave para la que salieron: lo fabricado con `as`, copiado con spread o
 * emitido para otra señal no coincide y se rechaza.
 */
const MARCAS_EMITIDAS = new WeakMap<object, ClaveConUmbral>();
/** Los objetos {valor, marca} que devuelve `umbralDeFila`: otro registro, para que el objeto no se acepte donde va la marca ni al revés. */
const FILAS_EMITIDAS = new WeakMap<object, ClaveConUmbral>();
const exigirEmitido = (umbral: unknown, clave: ClaveConUmbral, registro: WeakMap<object, ClaveConUmbral>): void => {
  if (typeof umbral !== "object" || umbral === null || registro.get(umbral) !== clave) throw new TypeError("Señal: el umbral no sale de umbralDeFila para esta señal.");
};

/**
 * Las señales que salieron de un constructor de este módulo, en esta ejecución (D10: misma función y misma capa, sin `Symbol.for`). `validarSenal` solo acepta estas:
 * una copia por spread, una escrita a mano o una que vuelve de JSON no está aquí. Por eso lo guardado se recalcula y no se acepta.
 */
const SENALES_EMITIDAS = new WeakSet<object>();

/** Congela a fondo objetos y listas simples (no toca Decimal ni otras clases: las señales llevan texto y números). */
function congelarAFondo<T>(valor: T): T {
  if (typeof valor !== "object" || valor === null || Object.isFrozen(valor)) return valor;
  const proto: unknown = Object.getPrototypeOf(valor);
  if (!Array.isArray(valor) && proto !== Object.prototype && proto !== null) return valor;
  Object.freeze(valor);
  for (const hijo of Object.values(valor)) congelarAFondo(hijo);
  return valor;
}

/** ÚNICO lugar que da por emitida una señal: la congela a fondo y la registra. */
function emitir<S extends object>(senal: S): S {
  congelarAFondo(senal);
  SENALES_EMITIDAS.add(senal);
  return senal;
}

/** El umbral de una señal tal como está en la fila: el Decimal para comparar exacto y la marca que viaja en la señal. */
export interface UmbralDeFila<C extends ClaveConUmbral> {
  readonly valor: Decimal;
  readonly marca: UmbralDe<C>;
}

/** ÚNICO lugar que arma un UmbralSenal, y solo desde una fila marcada por el lector (A6). El candado `umbral.candado.test.ts` vigila que ningún otro archivo lo haga con `as`. */
export function umbralDeFila<C extends ClaveConUmbral>(fila: UmbralesSenales, clave: C): UmbralDeFila<C> {
  // A6: solo la fila que salió de `leerUmbralesSenales` (marcada en umbrales.ts). El mensaje no cita la fila ni sus valores.
  if (!esFilaDeUmbrales(fila)) throw new TypeError("Señal: la fila de umbrales no salió de leerUmbralesSenales.");
  const { campo, unidad } = CAMPO_DE_UMBRAL[clave];
  const valor = exigirUmbral(fila[campo], campo);
  const marca = Object.freeze({ clave, valor: texto(valor), unidad }) as unknown as UmbralDe<C>;
  const deFila: UmbralDeFila<C> = Object.freeze({ valor, marca });
  MARCAS_EMITIDAS.set(marca, clave);
  FILAS_EMITIDAS.set(deFila, clave);
  return deFila;
}

/**
 * Señal con umbral y con su fila: el aviso NO viene de afuera, se calcula aquí con el umbral de la fila, lo medido y el comparador de su
 * clave. AVISO (rojo) si pasa, SIN_AVISO (neutro) si no. Siempre con su umbral. Un umbral que no salió de `umbralDeFila` lanza TypeError.
 */
export function senalConUmbral<C extends ClaveConUmbral>(clave: C, valor: ValorConUmbral[C], umbral: UmbralDeFila<NoInfer<C>>, medida: Medida): SenalAviso<C> | SenalSinAviso<C> {
  if (!esClaveConUmbral(clave)) throw new TypeError(`Señal: «${String(clave)}» no tiene umbral.`);
  exigirEmitido(umbral, clave, FILAS_EMITIDAS);
  const marca = umbral.marca;
  exigirEmitido(marca, clave, MARCAS_EMITIDAS);
  return emitir(
    avisaConUmbral(clave, medida, umbral.valor)
      ? { clave, estado: "AVISO", color: "ROJO", valor, umbral: marca, motivoSinDato: null }
      : { clave, estado: "SIN_AVISO", color: "NEUTRO", valor, umbral: marca, motivoSinDato: null },
  );
}

/** Con su valor, sin color y sin umbral: solo las señales que no tienen umbral (3, 4 y 6). Las que lo tienen nunca son INFORMATIVA (GATE #3). */
export function senalInformativa<C extends ClaveSinUmbral>(clave: C, valor: ValorInformativo[C]): SenalInformativaDe<C> {
  return emitir({ clave, estado: "INFORMATIVA", color: "NEUTRO", valor, umbral: null, motivoSinDato: null });
}

/**
 * Sin dato, con el motivo de su clave. Las señales sin umbral no reciben umbral; las que lo tienen reciben el de la fila o `null` si no hay fila.
 */
export function senalSinDato<C extends ClaveSinUmbral>(clave: C, motivo: MotivoSinDatoDe<C>): SenalSinDatoSinUmbral<C>;
export function senalSinDato<C extends ClaveConUmbral>(clave: C, motivo: Exclude<MotivoSinDatoDe<C>, "SIN_UMBRALES">, umbral: UmbralDe<NoInfer<C>>): SenalSinDatoConUmbral<C>;
export function senalSinDato<C extends ClaveConUmbral>(clave: C, motivo: Extract<MotivoSinDatoDe<C>, "SIN_UMBRALES">, umbral: null): SenalSinFilaDe<C>;
export function senalSinDato(clave: ClaveSenal, motivo: MotivoSinDatoDe<ClaveSenal>, umbral: UmbralSenal | null = null): SenalSinDatoSinUmbral<ClaveSenal> | SenalSinDatoConUmbral<ClaveConUmbral> | SenalSinFilaDe<ClaveConUmbral> {
  // En ejecución el motivo tiene que ser de la clave (los tipos y las sobrecargas lo piden, pero un `as` los esquiva).
  if (!Object.hasOwn(MOTIVOS_SIN_DATO, clave) || !(MOTIVOS_SIN_DATO[clave] as readonly string[]).includes(motivo)) throw new TypeError("Señal: el motivo no es de esta señal.");
  // En las claves con umbral, «sin fila» y SIN_UMBRALES son lo mismo (las sobrecargas lo piden en los tipos; aquí, en ejecución).
  if (esClaveConUmbral(clave) && (motivo === "SIN_UMBRALES") !== (umbral === null)) throw new TypeError("Señal: SIN_UMBRALES va con umbral null, y solo con él.");
  if (umbral === null) return emitir({ clave, estado: "SIN_DATO", color: "NEUTRO", valor: null, umbral: null, motivoSinDato: motivo });
  if (!esClaveConUmbral(clave)) throw new TypeError(`Señal: «${clave}» no tiene umbral.`);
  exigirEmitido(umbral, clave, MARCAS_EMITIDAS);
  return emitir({ clave, estado: "SIN_DATO", color: "NEUTRO", valor: null, umbral: umbral as UmbralDe<ClaveConUmbral>, motivoSinDato: motivo as Exclude<MotivoSinDatoDe<ClaveConUmbral>, "SIN_UMBRALES"> });
}

const esDecimal = (v: unknown): v is Decimal => v instanceof Prisma.Decimal && v.isFinite();

/** Tope técnico de un umbral (no es un umbral): corta cifras absurdas, como 1e300, que luego se escribirían entera con `texto()`. Cubre % y días. */
export const TOPE_UMBRAL = 10_000;

/**
 * El umbral llega de la fila como number finito, entre 0 y TOPE_UMBRAL; se pasa a Decimal para comparar exacto. Cualquier otra cosa es un
 * defecto de quien llama, y el mensaje dice cuál umbral (`nombre`, el campo de la fila).
 */
export function exigirUmbral(umbral: unknown, nombre: string): Decimal {
  if (typeof umbral !== "number" || !Number.isFinite(umbral) || umbral < 0 || umbral > TOPE_UMBRAL) {
    throw new RangeError(`Señal: el umbral ${nombre} debe ser un número finito entre 0 y ${TOPE_UMBRAL}.`);
  }
  return new Prisma.Decimal(umbral);
}

/**
 * Tope de magnitud de la orden, para que `valorDeLaOrden` (cantidad × precio) quepa EXACTO en la precisión con que se calcula (40 cifras):
 * cantidad y precio traen a lo más CIFRAS_ORDEN cifras significativas (el producto, a lo más 40) y el valor no pasa de TOPE_VALOR_ORDEN
 * (así un precio de exponente enorme no se escribe con cientos de dígitos). Es un tope técnico, no de negocio.
 * La exactitud es del VALOR de la orden (y de su porcentaje); la comisión total sale de `desgloseConTarifa`, que calcula a 20 cifras: no se promete exacta.
 */
export const TOPE_VALOR_ORDEN = new Prisma.Decimal("1e18");
/** Decimales del precio: la escala con que se guarda un precio de una orden (`simulacion_guardada.precioLimite` es Decimal(20,6), schema.prisma). */
export const PRECIO_ESCALA = 6;

/** La cantidad entera con a lo más CIFRAS_ORDEN cifras: el mismo tope de `exigirOrden`, para las señales que no llevan precio (la 1). */
export function exigirMagnitudDeCantidad(cantidad: bigint): void {
  if (cantidad.toString().length > CIFRAS_ORDEN) throw new RangeError("Señal: la cantidad pasa la magnitud que se calcula exacta.");
}

/** La orden: cantidad entera mayor que cero, precio mayor que cero, y cantidad × precio dentro del tope de magnitud. */
export function exigirOrden(cantidad: unknown, precio: unknown): { readonly cantidad: bigint; readonly precio: Decimal } {
  if (typeof cantidad !== "bigint" || cantidad <= 0n) throw new RangeError("Señal: la cantidad debe ser un entero mayor que cero.");
  if (!esDecimal(precio) || !precio.gt(0)) throw new RangeError("Señal: el precio debe ser mayor que cero.");
  if (precio.dp() > PRECIO_ESCALA) throw new RangeError(`Señal: el precio tiene más decimales de los que se guardan (${PRECIO_ESCALA}).`);
  const cabe = cantidad.toString().length <= CIFRAS_ORDEN && precio.sd() <= CIFRAS_ORDEN && valorDeLaOrden(cantidad, precio).lte(TOPE_VALOR_ORDEN);
  if (!cabe) throw new RangeError("Señal: la orden pasa la magnitud que se calcula exacta (cantidad × precio).");
  return { cantidad, precio };
}

/** cantidad × precio con 40 cifras (exacto dentro del tope de `exigirOrden`), devuelto como Decimal normal. */
export const valorDeLaOrden = (cantidad: bigint, precio: Decimal): Decimal => new Prisma.Decimal(new Decimal40(cantidad.toString()).mul(precio).toFixed());

/** a / b × 100 con 40 cifras, para el texto de un porcentaje. */
export const porcentajeDe = (parte: Decimal, total: Decimal): Decimal => new Prisma.Decimal(new Decimal40(parte).mul(CIEN).div(total).toFixed());

export const aDecimal = (n: bigint): Decimal => new Prisma.Decimal(n.toString());

/** Tope de pasos del ajuste con el oráculo: la forma cerrada cae a pocos pasos del borde. */
export const TOPE_AJUSTE = 10_000;

/** El color de una señal, derivado de su estado: ÚNICO lugar que mapea estado a color (AVISO es ROJO; los demás, NEUTRO). */
export function colorDe(estado: EstadoSenal): "ROJO" | "NEUTRO" {
  return estado === "AVISO" ? "ROJO" : "NEUTRO";
}

/** El rechazo de `validarSenal`: mensaje fijo, que no cita lo recibido. */
const MENSAJE_NO_EMITIDA = "Señal: no salió de un constructor de señales.";

/** Las invariantes estado ↔ color ↔ umbral ↔ valor ↔ motivo (tipos.ts): una segunda capa sobre lo emitido. */
export function invariantesOk(s: Senal): boolean {
  if (s.color !== colorDe(s.estado)) return false;
  if (s.estado === "SIN_DATO") {
    if (s.valor !== null || s.motivoSinDato === null || !(MOTIVOS_SIN_DATO[s.clave] as readonly string[]).includes(s.motivoSinDato)) return false;
    // E3' · en las claves con umbral, «sin fila» y «sin umbral» son lo mismo: SIN_UMBRALES <=> umbral null (la segunda capa; los tipos lo dicen aparte).
    return !esClaveConUmbral(s.clave) || (s.motivoSinDato === "SIN_UMBRALES") === (s.umbral === null);
  }
  if (s.valor === null || s.motivoSinDato !== null) return false;
  // GATE #3: en las claves con umbral (1, 2, 5 y 7) nunca hay INFORMATIVA: sin fila es SIN_UMBRALES, con fila es AVISO o SIN_AVISO.
  if (s.estado === "INFORMATIVA") return s.umbral === null && !esClaveConUmbral(s.clave);
  return s.umbral !== null;
}

/** Solo pasa una señal que salió de un constructor de este módulo en esta ejecución, y que además cumple las invariantes: copias, spreads, escritas a mano y vueltas por JSON lanzan TypeError. */
export function validarSenal(x: unknown): asserts x is Senal {
  if (typeof x !== "object" || x === null || !SENALES_EMITIDAS.has(x) || !invariantesOk(x as Senal)) throw new TypeError(MENSAJE_NO_EMITIDA);
}
