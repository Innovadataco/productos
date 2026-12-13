/**
 * Armador SIMULACION (frente C, C1): de los cambios de puntos que RECALCULA el servidor (`PuntoCambio`, paso 1 del
 * simulador), el paquete `hechos-v2` de lo que describe la IA: cómo queda el portafolio DESPUÉS de la operación. Puro: sin
 * base, sin red y sin reloj (`hoy` entra como parámetro), y su entrada es SOLO `{cambios, nombres, vigencias, hoy}` (las vigencias son datos del plan): nada de la orden
 * (el lado, la cantidad, el precio límite) ni de la caja o la comisión llega aquí (lo fija
 * `tests/unit/ia/hechos/simulacion.pureza.candado.test.ts`).
 * - Solo entran los puntos presentes en el después (APARECE, SUBE y BAJA), con el rango y la importancia del después; no entra
 *   el tipo de cambio, ni el antes, ni la dirección. DESAPARECE no pasa por la IA: está en la lista del paso 1, que siempre se ve.
 * - Un `ESPECIE_NOMBRE` por especie; el nivel de una regla cita al ancla `REGLA_DEL_PLAN` de su regla, y el ancla a la especie.
 *   El valor del ancla es la vigencia REAL de su regla (`vigencias`): si falta o no es un día válido hasta hoy, ese punto no entra
 *   (falla cerrada, con el aviso REGLA_SIN_VIGENCIA); nunca con la fecha de hoy.
 *   De varios puntos de la misma regla (tocada, en el nivel, distancia) queda el más grave.
 * - Las presentaciones son las de `presentar` con la unidad del catálogo. `obligatorio` es la importancia ALTA, hasta tantos
 *   como caben en lo que la IA escribe (4 frases y 2 ítems); los demás ALTA siguen, sin obligación.
 * - Orden: los nombres, las anclas y los puntos de ALTA a BAJA. Tope de `MAX_HECHOS_SIMULACION` hechos contando los nombres y
 *   las anclas: lo que no cabe se salta, con los avisos HECHOS_RECORTADOS y, si era ALTA o se quitó la obligación,
 *   OBLIGATORIOS_RECORTADOS. Sin puntos del después, null.
 * - Determinista: el mismo conjunto de cambios, en cualquier orden, da el mismo paquete (y el mismo hash).
 */
import { CLAVES_PUNTO, VERSION_PUNTOS, type ClavePunto, type PuntoCambio } from "../../analisis/puntos/tipos";
import { entradaDeCatalogo, type ClaveSimulacion } from "../catalogo";
import type { DiaIso, EntradaHecho, IdHecho, Importancia, PaqueteHechos } from "../contrato";
import { esDiaIso, esNombreEspecie } from "../formas";
import { construirPaquete, idDeHecho } from "../paquete";
import { presentar } from "../presentar";
import { LIMITES_SIMULACION } from "../validador/codigos";
import { FUENTES, ordenarAvisos, type CodigoAvisoArmado } from "./constantes";
import { deNumero } from "./decimal";
import { ErrorArmado } from "./errores";

/** Cambia si cambia cómo se arma un hecho de SIMULACION: dos paquetes de versiones distintas no son comparables. */
export const VERSION_ARMADOR_SIMULACION = "armador-simulacion-v1";
/** El tope de hechos del paquete (con los nombres y las anclas): cabe en el contexto de la puerta local y en los 16 KiB de la ruta. */
export const MAX_HECHOS_SIMULACION = 20;
/** Cuántos obligatorios caben en lo que escribe la IA: una cita por frase y por ítem. */
export const MAX_OBLIGATORIOS_SIMULACION = LIMITES_SIMULACION.maxFrases + LIMITES_SIMULACION.maxRevisar;

/** Lo ÚNICO que recibe el armador. */
export interface EntradaArmadorSimulacion {
  /** Los cambios de puntos de la simulación recalculada en el servidor. */
  readonly cambios: readonly PuntoCambio[];
  /** Los nombres de las especies por su id (para el hecho del nombre; nunca van a la vista del modelo). */
  readonly nombres: ReadonlyMap<string, string>;
  /** La vigencia REAL de cada regla (reglaId → «vigente desde», AAAA-MM-DD), del plan que usó la simulación: datos del plan, no de la operación. */
  readonly vigencias: ReadonlyMap<string, string>;
  /** El día de hoy en Bogotá. */
  readonly hoy: DiaIso;
}

const CLAVE_DE: Readonly<Record<ClavePunto, ClaveSimulacion>> = Object.freeze({
  PESO_ESPECIE: "PESO_ESPECIE",
  PUNTO_CONCENTRACION: "PUNTO_CONCENTRACION",
  PUNTO_CONTRIBUCION_RIESGO: "PUNTO_CONTRIBUCION_RIESGO",
  PUNTO_EFECTO_CAIDA: "PUNTO_EFECTO_CAIDA",
  PROBABILIDAD_BAJO_APORTADO: "PROBABILIDAD_BAJO_APORTADO",
  REGLA_TOCADA: "PUNTO_NIVEL_REGLA",
  REGLA_EN_EL_NIVEL: "PUNTO_NIVEL_REGLA",
  REGLA_DISTANCIA: "PUNTO_NIVEL_REGLA",
});

const CIEN = 100;
const DECIMALES_PORCENTAJE = 4;
const DECIMALES_HHI = 6;
const DECIMALES_VECES = 4;
/** El valor del paquete de cada punto, en la unidad del catálogo (los pesos y las probabilidades llegan como fracción). */
const VALOR_DE: Readonly<Record<ClavePunto, (medido: number) => string>> = Object.freeze({
  PESO_ESPECIE: (m) => deNumero(m * CIEN, DECIMALES_PORCENTAJE),
  PUNTO_CONCENTRACION: (m) => deNumero(m, DECIMALES_HHI),
  PUNTO_CONTRIBUCION_RIESGO: (m) => deNumero(m, DECIMALES_VECES),
  PUNTO_EFECTO_CAIDA: (m) => deNumero(m * CIEN, DECIMALES_PORCENTAJE),
  PROBABILIDAD_BAJO_APORTADO: (m) => deNumero(m * CIEN, DECIMALES_PORCENTAJE),
  REGLA_TOCADA: (m) => deNumero(m, DECIMALES_PORCENTAJE),
  REGLA_EN_EL_NIVEL: (m) => deNumero(m, DECIMALES_PORCENTAJE),
  REGLA_DISTANCIA: (m) => deNumero(m, DECIMALES_PORCENTAJE),
});

/** De más grave a menos (el nivel de una regla: tocada, en el nivel y las distancias). */
const GRAVEDAD_NIVEL: readonly string[] = ["TOCADA", "EN_EL_NIVEL", "MUY_CERCA", "CERCA", "EN_RANGO"];
const RANGO_IMPORTANCIA: Readonly<Record<Importancia, number>> = Object.freeze({ ALTA: 0, MEDIA: 1, BAJA: 2 });

/** Un punto presente en el después, ya traducido a la clave de SIMULACION. */
interface Punto {
  readonly clave: ClaveSimulacion;
  readonly origen: ClavePunto;
  readonly rango: string;
  readonly importancia: Importancia;
  readonly medido: number;
  /** El id de la especie de la que habla; null en los puntos del portafolio. */
  readonly especie: string | null;
  /** El id de la regla (solo el nivel de una regla; no entra al paquete, solo agrupa). */
  readonly regla: string | null;
}

/** ¿El sujeto del cambio es el que pide su clave? Una especie, el portafolio o una orden con su especie. */
function sujetoDe(c: PuntoCambio): { readonly especie: string | null; readonly regla: string | null } | null {
  const s = c.sujeto;
  if (c.clave === "PUNTO_CONCENTRACION" || c.clave === "PROBABILIDAD_BAJO_APORTADO") return s.tipo === "PORTAFOLIO" ? { especie: null, regla: null } : null;
  if (c.clave.startsWith("REGLA_")) return s.tipo === "ORDEN" ? { especie: s.instrumentoId, regla: s.reglaId } : null;
  return s.tipo === "ESPECIE" ? { especie: s.instrumentoId, regla: null } : null;
}

/** El punto del después que se puede explicar, o null (desaparece, no está el después, la clave o el sujeto no cuadran). */
function puntoDe(c: PuntoCambio): Punto | null {
  if (c.cambio === "DESAPARECE" || c.despues === null || !Object.hasOwn(CLAVE_DE, c.clave)) return null;
  const sujeto = sujetoDe(c);
  if (sujeto === null) return null;
  return { clave: CLAVE_DE[c.clave], origen: c.clave, rango: c.despues.rango, importancia: c.despues.importancia, medido: c.despues.medido, ...sujeto };
}

/** La vigencia de una regla, si es un día válido que no pasa de hoy; null si no. */
const vigenciaValida = (vigencia: string | undefined, hoy: DiaIso): string | null => (vigencia !== undefined && esDiaIso(vigencia) && vigencia <= hoy ? vigencia : null);

/** La vigencia de la regla del punto, ya filtrada: si faltara (no debería), cierra en fallo en vez de inventar una fecha. */
function vigenciaReal(vigencias: ReadonlyMap<string, string>, regla: string | null, hoy: DiaIso): string {
  const v = regla === null ? null : vigenciaValida(vigencias.get(regla), hoy);
  if (v === null) throw new ErrorArmado("VALOR_INVALIDO", "REGLA_DEL_PLAN");
  return v;
}

/**
 * El predicado ÚNICO de «hay algo que explicar»: la pantalla (`puedeExplicar`) y la ruta lo usan; `armarSimulacion` da null
 * justo cuando es falso, salvo un borde casi inalcanzable: si el único punto es el nivel de una regla sin vigencia en el plan
 * (todas las reglas de la versión vigente la comparten), el predicado dice sí y el armador, con falla cerrada, da null
 * (la ruta responde SIN_PUNTOS). El predicado no mira vigencias a propósito: solo depende de los cambios. */
export function puntosExplicables(cambios: readonly PuntoCambio[]): boolean {
  return cambios.some((c) => puntoDe(c) !== null);
}

const ordenClave = (origen: ClavePunto): number => CLAVES_PUNTO.indexOf(origen);
const comparar = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** Entre dos puntos de la misma llave, el más grave: mayor importancia, y en el nivel de una regla, el más cercano. */
function masGrave(a: Punto, b: Punto): Punto {
  const porImportancia = RANGO_IMPORTANCIA[a.importancia] - RANGO_IMPORTANCIA[b.importancia];
  if (porImportancia !== 0) return porImportancia < 0 ? a : b;
  const porNivel = GRAVEDAD_NIVEL.indexOf(a.rango) - GRAVEDAD_NIVEL.indexOf(b.rango);
  if (porNivel !== 0) return porNivel < 0 ? a : b;
  return ordenClave(a.origen) <= ordenClave(b.origen) ? a : b;
}

/** Un punto por (clave, especie) y uno por regla: el nivel de la regla junta tocada, en el nivel y distancia. */
function sinRepetidos(puntos: readonly Punto[]): readonly Punto[] {
  const porLlave = new Map<string, Punto>();
  for (const p of puntos) {
    const llave = p.regla === null ? `${p.clave}|${p.especie ?? ""}` : `${p.clave}|${p.especie ?? ""}|${p.regla}`;
    const previo = porLlave.get(llave);
    porLlave.set(llave, previo === undefined ? p : masGrave(previo, p));
  }
  return [...porLlave.values()];
}

/** ALTA, MEDIA y BAJA; dentro de cada una, el orden de las claves del paso 1 y después la especie y la regla (no depende del orden de entrada). */
function ordenar(puntos: readonly Punto[]): readonly Punto[] {
  return [...puntos].sort((a, b) =>
    RANGO_IMPORTANCIA[a.importancia] - RANGO_IMPORTANCIA[b.importancia] || ordenClave(a.origen) - ordenClave(b.origen)
    || comparar(a.especie ?? "", b.especie ?? "") || comparar(a.regla ?? "", b.regla ?? "") || comparar(a.rango, b.rango));
}

interface Elegidos {
  readonly puntos: readonly Punto[];
  readonly especies: readonly string[];
  readonly reglas: readonly Punto[];
  readonly recortados: boolean;
  readonly altaFuera: boolean;
}

/** Los puntos que caben en el tope, con los nombres y las anclas que arrastran; el que no cabe se salta. */
function elegir(ordenados: readonly Punto[]): Elegidos {
  const puntos: Punto[] = [];
  const especies: string[] = [];
  const reglas: Punto[] = [];
  let total = 0;
  let recortados = false;
  let altaFuera = false;
  for (const p of ordenados) {
    const traeNombre = p.especie !== null && !especies.includes(p.especie);
    const traeAncla = p.regla !== null && !reglas.some((r) => r.regla === p.regla);
    const costo = 1 + (traeNombre ? 1 : 0) + (traeAncla ? 1 : 0);
    if (total + costo > MAX_HECHOS_SIMULACION) {
      recortados = true;
      altaFuera = altaFuera || p.importancia === "ALTA";
      continue;
    }
    total += costo;
    puntos.push(p);
    if (traeNombre && p.especie !== null) especies.push(p.especie);
    if (traeAncla) reglas.push(p);
  }
  return { puntos, especies, reglas, recortados, altaFuera };
}

type Entrada = EntradaHecho<ClaveSimulacion>;

function hecho(id: IdHecho, clave: ClaveSimulacion, valor: string, hoy: DiaIso, extra: Partial<Entrada>): Entrada {
  const catalogo = entradaDeCatalogo("SIMULACION", clave);
  if (catalogo === null) throw new ErrorArmado("CLAVE_FUERA_DE_CATALOGO", clave);
  return {
    id, clave, valor, presentacion: presentar(valor, catalogo.unidad), fuente: FUENTES.SIMULACION, fecha: hoy, calidad: "CALCULADO",
    direccion: "NO_APLICA", cercania: "NO_APLICA", frescura: "HOY", obligatorio: false, ...extra,
  };
}

/** El nombre de la especie, revisado: sin nombre o con una forma que no es de un nombre, ErrorArmado (sin repetir lo recibido). */
function nombreDe(nombres: ReadonlyMap<string, string>, id: string): string {
  const nombre = nombres.get(id);
  if (!esNombreEspecie(nombre)) throw new ErrorArmado("VALOR_INVALIDO", "ESPECIE_NOMBRE");
  return nombre;
}

/** El paquete de SIMULACION de los cambios de puntos, o null si no hay ningún punto presente en el después. */
export function armarSimulacion(entrada: EntradaArmadorSimulacion): PaqueteHechos<"SIMULACION"> | null {
  const { cambios, nombres, vigencias, hoy } = entrada;
  const conPunto = cambios.flatMap((c) => {
    const p = puntoDe(c);
    return p === null ? [] : [p];
  });
  // Falla cerrada: el nivel de una regla sin su vigencia real no entra (ni consume lugar), y se avisa.
  const presentes = conPunto.filter((p) => p.regla === null || vigenciaValida(vigencias.get(p.regla), hoy) !== null);
  const sinVigencia = presentes.length < conPunto.length;
  if (presentes.length === 0) return null;
  const elegidos = elegir(ordenar(sinRepetidos(presentes)));
  const hechos: Entrada[] = [];
  const idNombre = new Map<string, IdHecho>();
  const idAncla = new Map<string, IdHecho>();
  const siguiente = (): IdHecho => idDeHecho(hechos.length + 1);
  for (const especie of elegidos.especies) {
    const id = siguiente();
    idNombre.set(especie, id);
    hechos.push(hecho(id, "ESPECIE_NOMBRE", nombreDe(nombres, especie), hoy, { fuente: FUENTES.REGISTRO, calidad: "VERIFICADO" }));
  }
  for (const p of elegidos.reglas) {
    const id = siguiente();
    idAncla.set(p.regla ?? "", id);
    hechos.push(hecho(id, "REGLA_DEL_PLAN", vigenciaReal(vigencias, p.regla, hoy), hoy, { fuente: FUENTES.PLAN, calidad: "VERIFICADO", ...(p.especie === null ? {} : { sujeto: idNombre.get(p.especie) as IdHecho }) }));
  }
  let altas = 0;
  let sinObligacion = false;
  for (const p of elegidos.puntos) {
    const obligatorio = p.importancia === "ALTA" && altas < MAX_OBLIGATORIOS_SIMULACION;
    if (p.importancia === "ALTA") altas += 1;
    sinObligacion = sinObligacion || (p.importancia === "ALTA" && !obligatorio);
    const sujeto = p.regla !== null ? idAncla.get(p.regla) : p.especie !== null ? idNombre.get(p.especie) : undefined;
    hechos.push(hecho(siguiente(), p.clave, VALOR_DE[p.origen](p.medido), hoy, { obligatorio, rango: p.rango, importancia: p.importancia, ...(sujeto === undefined ? {} : { sujeto }) }));
  }
  const avisos: CodigoAvisoArmado[] = [
    ...(elegidos.recortados ? (["HECHOS_RECORTADOS"] as const) : []),
    ...(elegidos.altaFuera || sinObligacion ? (["OBLIGATORIOS_RECORTADOS"] as const) : []),
    ...(sinVigencia ? (["REGLA_SIN_VIGENCIA"] as const) : []),
  ];
  return construirPaquete({ tipo: "SIMULACION", hoy, versionesCalculo: { puntos: VERSION_PUNTOS, armador: VERSION_ARMADOR_SIMULACION }, avisos: ordenarAvisos(avisos), hechos });
}
