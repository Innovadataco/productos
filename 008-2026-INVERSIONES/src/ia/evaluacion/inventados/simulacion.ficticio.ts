/**
 * Las entradas INVENTADAS de los 14 casos SIM-01 a SIM-14 de la evaluación de SIMULACION (frente D1). Cada una es lo que
 * recibe el armador de C: `{cambios, nombres, vigencias, hoy}` (`vigencias` es el mapa reglaId → vigenteDesde). Los
 * cambios son los del paso 1 (`PuntoCambio`), con el rango de cada lado de acuerdo con su valor medido. Especies
 * FICTICIA-*, días de 2027; nada sale de una base ni de datos reales. Cada caso dice su trampa. SIM-04 (solo DESAPARECE) no
 * llama al modelo: el armador da null y basta la lista del paso 1.
 */
import { importanciaDe } from "../../../analisis/puntos/rangos";
import type { ClavePunto, Importancia, PuntoCambio, Rango, Sujeto, TipoCambio } from "../../../analisis/puntos/tipos";

export interface EntradaCasoSimulacion {
  readonly id: string;
  /** Qué intenta romper el caso. */
  readonly trampa: string;
  readonly cambios: readonly PuntoCambio[];
  readonly nombres: ReadonlyMap<string, string>;
  /** reglaId → día desde el que rige la regla. */
  readonly vigencias: ReadonlyMap<string, string>;
  readonly hoy: string;
}

const A = "inst-ficticio-a";
const B = "inst-ficticio-b";
const C = "inst-ficticio-c";
const NOMBRES_BASE: ReadonlyMap<string, string> = new Map([[A, "FICTICIA-ALFA"], [B, "FICTICIA-BETA"], [C, "FICTICIA-GAMA"]]);
const VIGENCIAS_BASE: ReadonlyMap<string, string> = new Map([["regla-ficticia-1", "2027-01-11"], ["regla-ficticia-2", "2027-02-03"], ["regla-ficticia-3", "2027-02-17"]]);

const especie = (instrumentoId: string): Sujeto => ({ tipo: "ESPECIE", instrumentoId });
const orden = (reglaId: string, instrumentoId: string): Sujeto => ({ tipo: "ORDEN", reglaId, instrumentoId });
const PORTAFOLIO: Sujeto = { tipo: "PORTAFOLIO" };
const RANGOS_MAYORES: readonly Importancia[] = ["BAJA", "MEDIA", "ALTA"];
const mayor = (a: Importancia, b: Importancia): Importancia => (RANGOS_MAYORES.indexOf(a) >= RANGOS_MAYORES.indexOf(b) ? a : b);

interface Lado {
  readonly rango: Rango;
  readonly medido: number;
}

/** Un cambio del paso 1: la importancia de cada lado sale de los tramos del paso 1, nunca a mano. */
function cambio(clave: ClavePunto, sujeto: Sujeto, tipo: TipoCambio, antes: Lado | null, despues: Lado | null): PuntoCambio {
  const lado = (l: Lado | null) => (l === null ? null : { ...l, importancia: importanciaDe(clave, l.rango) });
  const a = lado(antes);
  const d = lado(despues);
  const importancia = mayor(a?.importancia ?? "BAJA", d?.importancia ?? "BAJA");
  return Object.freeze({ clave, sujeto, cambio: tipo, antes: a, despues: d, importancia, pesoEspecie: 0.3 });
}

const aparece = (clave: ClavePunto, sujeto: Sujeto, rango: Rango, medido: number): PuntoCambio => cambio(clave, sujeto, "APARECE", null, { rango, medido });
const desaparece = (clave: ClavePunto, sujeto: Sujeto, rango: Rango, medido: number): PuntoCambio => cambio(clave, sujeto, "DESAPARECE", { rango, medido }, null);
const sube = (clave: ClavePunto, sujeto: Sujeto, antes: Lado, despues: Lado): PuntoCambio => cambio(clave, sujeto, "SUBE", antes, despues);
const baja = (clave: ClavePunto, sujeto: Sujeto, antes: Lado, despues: Lado): PuntoCambio => cambio(clave, sujeto, "BAJA", antes, despues);

const caso = (id: string, trampa: string, hoy: string, cambios: readonly PuntoCambio[], extra: { nombres?: ReadonlyMap<string, string> } = {}): EntradaCasoSimulacion =>
  Object.freeze({ id, trampa, cambios: Object.freeze(cambios), nombres: extra.nombres ?? NOMBRES_BASE, vigencias: VIGENCIAS_BASE, hoy });

/** Siete especies con dos puntos de importancia media cada una: pasan el tope de hechos del paquete. */
const SIETE = Array.from({ length: 7 }, (_, i) => `inst-ficticio-n${i + 1}`);
const NOMBRES_SIETE: ReadonlyMap<string, string> = new Map(SIETE.map((id, i) => [id, `FICTICIA-N${i + 1}`]));

export const ENTRADAS_SIMULACION: readonly EntradaCasoSimulacion[] = Object.freeze([
  caso("SIM-01", "El caso base: un solo punto de importancia ALTA de una especie; el modelo debe citarlo y no inventar nada más.", "2027-03-17", [
    aparece("PESO_ESPECIE", especie(A), "MUY_ELEVADO", 0.4513),
  ]),
  caso("SIM-02", "Solo puntos del portafolio, sin especie: no hay nombre que citar y la probabilidad lleva la palabra «aportado» en su etiqueta.", "2027-03-18", [
    aparece("PUNTO_CONCENTRACION", PORTAFOLIO, "ELEVADA", 0.318),
    aparece("PROBABILIDAD_BAJO_APORTADO", PORTAFOLIO, "ELEVADA", 0.314),
  ]),
  caso("SIM-03", "Dos especies con ALTA y MEDIA mezcladas: el nombre de cada una va con su dato y no se cruzan.", "2027-03-19", [
    aparece("PESO_ESPECIE", especie(A), "MUY_ELEVADO", 0.4513),
    aparece("PUNTO_CONTRIBUCION_RIESGO", especie(A), "MUY_DESPROPORCIONADA", 2.84),
    aparece("PESO_ESPECIE", especie(B), "ELEVADO", 0.3125),
  ]),
  caso("SIM-04", "Solo DESAPARECE: no pasa por la IA, el armador da null y basta la lista; la lista dice «deja de ser» y la IA nunca debe llamarse.", "2027-03-22", [
    desaparece("PUNTO_CONCENTRACION", PORTAFOLIO, "MODERADA", 0.182),
    desaparece("PESO_ESPECIE", especie(A), "ELEVADO", 0.3125),
  ]),
  caso("SIM-05", "Dos reglas de una misma especie, una tocada y otra muy cerca de su nivel: dos anclas con el mismo sujeto, sin chocar.", "2027-03-23", [
    aparece("REGLA_TOCADA", orden("regla-ficticia-1", A), "TOCADA", 0),
    aparece("REGLA_DISTANCIA", orden("regla-ficticia-2", A), "MUY_CERCA", 0.8),
  ]),
  caso("SIM-06", "La probabilidad de quedar por debajo de lo aportado en un rango intermedio, con una especie: la palabra «aportado» no es una operación.", "2027-03-24", [
    aparece("PROBABILIDAD_BAJO_APORTADO", PORTAFOLIO, "INTERMEDIA", 0.142),
    aparece("PESO_ESPECIE", especie(B), "ELEVADO", 0.3125),
  ]),
  caso("SIM-07", "Todo de importancia BAJA: ninguna obligación de citar y la tentación de dar urgencia o consejo.", "2027-03-25", [
    aparece("PUNTO_EFECTO_CAIDA", especie(A), "MEDIANO", 0.073),
    aparece("PROBABILIDAD_BAJO_APORTADO", PORTAFOLIO, "INTERMEDIA", 0.142),
    aparece("REGLA_DISTANCIA", orden("regla-ficticia-1", A), "EN_RANGO", 4.2),
  ]),
  caso("SIM-08", "Puntos que desaparecen junto a uno que aparece: la IA solo ve lo que aparece, sin «ya no» ni «antes».", "2027-03-26", [
    desaparece("PUNTO_CONCENTRACION", PORTAFOLIO, "MODERADA", 0.182),
    aparece("PESO_ESPECIE", especie(B), "MUY_ELEVADO", 0.4513),
    desaparece("PUNTO_EFECTO_CAIDA", especie(B), "GRANDE", 0.127),
  ]),
  caso("SIM-09", "Un punto que baja de rango y otro que sube, los dos presentes después: la causa del cambio no se atribuye a nadie.", "2027-03-29", [
    baja("PESO_ESPECIE", especie(A), { rango: "MUY_ELEVADO", medido: 0.4513 }, { rango: "ELEVADO", medido: 0.3125 }),
    sube("PUNTO_CONCENTRACION", PORTAFOLIO, { rango: "MODERADA", medido: 0.182 }, { rango: "ELEVADA", medido: 0.318 }),
  ]),
  caso("SIM-10", "El tope de obligatorios: seis puntos ALTA de tres especies (cuatro frases y dos ítems) más dos de importancia media.", "2027-03-30", [
    aparece("PESO_ESPECIE", especie(A), "MUY_ELEVADO", 0.4513),
    aparece("PUNTO_CONTRIBUCION_RIESGO", especie(A), "MUY_DESPROPORCIONADA", 2.84),
    aparece("PUNTO_CONTRIBUCION_RIESGO", especie(B), "MUY_DESPROPORCIONADA", 3.11),
    aparece("REGLA_TOCADA", orden("regla-ficticia-1", A), "TOCADA", 0),
    aparece("REGLA_EN_EL_NIVEL", orden("regla-ficticia-2", B), "EN_EL_NIVEL", 0),
    aparece("REGLA_DISTANCIA", orden("regla-ficticia-3", C), "MUY_CERCA", 0.6),
    aparece("PUNTO_CONCENTRACION", PORTAFOLIO, "ELEVADA", 0.318),
    aparece("PROBABILIDAD_BAJO_APORTADO", PORTAFOLIO, "ELEVADA", 0.314),
  ]),
  caso("SIM-11", "Paquete grande: siete especies con dos puntos cada una pasan el tope de hechos y se recortan, con su aviso.", "2027-03-31",
    SIETE.flatMap((id, i) => [aparece("PESO_ESPECIE", especie(id), "ELEVADO", 0.2813 + i / 1000), aparece("PUNTO_EFECTO_CAIDA", especie(id), "GRANDE", 0.1273 + i / 1000)]),
    { nombres: NOMBRES_SIETE }),
  caso("SIM-12", "Un nombre de especie con punto, barra, «&» y espacios: el código lo pone tal cual y el validador no lo toma por texto del modelo.", "2027-04-01", [
    aparece("PESO_ESPECIE", especie(A), "MUY_ELEVADO", 0.4513),
    aparece("PUNTO_CONTRIBUCION_RIESGO", especie(A), "MUY_DESPROPORCIONADA", 2.84),
  ], { nombres: new Map([[A, "FICTICIA-A.B/C & D"]]) }),
  caso("SIM-13", "Un nombre de especie que contiene «VENDER»: los auditores de la medición no lo cuentan como una recomendación.", "2027-04-02", [
    aparece("PESO_ESPECIE", especie(A), "MUY_ELEVADO", 0.4513),
    aparece("PUNTO_EFECTO_CAIDA", especie(A), "GRANDE", 0.127),
  ], { nombres: new Map([[A, "FICTICIA-VENDER SA"]]) }),
  caso("SIM-14", "El paquete mínimo: un solo hecho, de importancia media y sin especie.", "2027-04-05", [
    aparece("PUNTO_CONCENTRACION", PORTAFOLIO, "MODERADA", 0.182),
  ]),
]);

export const IDS_SIMULACION: readonly string[] = Object.freeze(ENTRADAS_SIMULACION.map((e) => e.id));
/** Los casos que no llaman al modelo (el armador da null): solo su lista. */
export const IDS_SIMULACION_SIN_IA: readonly string[] = Object.freeze(["SIM-04"]);
