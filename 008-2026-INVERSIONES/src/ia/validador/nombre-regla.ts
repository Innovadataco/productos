/**
 * REGLAS-SUJETO H1 (validador-v8 a v10): cómo nombra el CÓDIGO una regla cuando su especie (o el portafolio) tiene varias. Se nombra por su propio dato,
 * nunca por su posición en el paquete (que cambia con la prioridad y no es la numeración de /plan). Decisión de Fábrica (v10): el nivel se muestra como lo pinta /plan
 * (`precio`, src/app/plan/Plan.tsx:57: «$ 2.713,9»), pero una frase nunca lleva dos formas de la misma cifra (el hecho se presenta «$ 2.714»):
 * - la frase NO cita el REGLA_NIVEL de su regla: «del nivel $ 2.713,9» (texto de /plan); si dos reglas tienen el mismo texto, a esas se les agrega el plazo;
 *   la regla sin nivel se nombra por su plazo;
 * - la frase SÍ cita el REGLA_NIVEL de su regla: el prefijo no lleva cifra (devuelve «»: «De la regla de la especie X,»), porque la cifra citada ya identifica la regla;
 *   si esa cifra, como la ve el lector (`presentacion`), la tiene otra regla de la especie (9,5 y 10 se ven «$ 10»), se distingue por el plazo, o no se distingue (null);
 * - el plazo: «con plazo hasta el 23-sep-2027» o «cuyo plazo venció el …» (las palabras de /plan: `textoPlazo`); /plan y el hecho presentan la fecha igual (`fecha`).
 * Sin ningún dato que distinga la regla: null («De una de las reglas…»). Nunca se inventa un nombre. El resultado no depende del orden del paquete.
 * La condición de la regla (cierre bajo o sobre) no es un hecho del paquete (el armador no la pone): no se dice. Todo sale de hechos del grupo de la regla, nunca del modelo.
 */
import { precio } from "../../app/_plan/formato";
import type { Hecho, PaqueteHechos } from "../contrato";

const CLAVE_NIVEL = "REGLA_NIVEL";
const CLAVE_PLAZO = "REGLA_PLAZO";
const SIN_PRECIO = "—";

interface Partes {
  /** «del nivel $ 2.713,9»: el nivel como lo pinta /plan. */
  readonly nivelPlan: string | null;
  /** El nivel como lo cita el modelo (`presentacion` del hecho): «$ 2.714». */
  readonly nivelVisto: string | null;
  readonly plazo: string | null;
}

/** El hecho de esa clave cuyo sujeto es el ancla (el primero), o undefined. */
const hechoDe = (paquete: PaqueteHechos, ancla: string, clave: string): Hecho | undefined =>
  (paquete.hechos as readonly Hecho[]).find((h) => h.clave === clave && h.sujeto === ancla);

function partesDe(paquete: PaqueteHechos, ancla: string): Partes {
  const nivel = hechoDe(paquete, ancla, CLAVE_NIVEL);
  const plazo = hechoDe(paquete, ancla, CLAVE_PLAZO);
  const delPlan = nivel === undefined ? SIN_PRECIO : precio(nivel.valor);
  const vencido = plazo !== undefined && plazo.valor < paquete.hoy;
  return {
    nivelPlan: delPlan === SIN_PRECIO ? null : `del nivel ${delPlan}`,
    nivelVisto: nivel?.presentacion ?? null,
    plazo: plazo === undefined ? null : vencido ? `cuyo plazo venció el ${plazo.presentacion}` : `con plazo hasta el ${plazo.presentacion}`,
  };
}

const unir = (...partes: readonly (string | null)[]): string => partes.filter((p): p is string => p !== null).join(" ");
const repetidos = (nombres: readonly string[], nombre: string): number => nombres.filter((n) => n === nombre).length;

/** El nombre cuando la frase NO cita el nivel de la regla: sobre el texto de /plan. */
function nombreSinCita(propia: Partes, todas: readonly Partes[]): string | null {
  const simple = (p: Partes): string => p.nivelPlan ?? p.plazo ?? "";
  const completo = (p: Partes): string => unir(p.nivelPlan, p.plazo);
  if (simple(propia) !== "" && repetidos(todas.map(simple), simple(propia)) === 1) return simple(propia);
  if (completo(propia) !== "" && repetidos(todas.map(completo), completo(propia)) === 1) return completo(propia);
  return null;
}

/** El nombre cuando la frase SÍ cita el nivel de la regla: «» si la cifra citada ya la identifica; si no, su plazo; si no, null. */
function nombreConCita(propia: Partes, todas: readonly Partes[]): string | null {
  if (propia.nivelVisto === null) return null;
  const conLaMismaCifra = todas.filter((p) => p.nivelVisto === propia.nivelVisto);
  if (conLaMismaCifra.length === 1) return "";
  if (propia.plazo !== null && repetidos(conLaMismaCifra.map((p) => p.plazo ?? ""), propia.plazo) === 1) return propia.plazo;
  return null;
}

/**
 * El nombre de la regla `ancla` entre las `anclas` de su especie (o del portafolio): «del nivel $ 2.713,9», «con plazo hasta el …», «del nivel … con plazo …»,
 * «» (sin cifra: la frase ya cita el nivel y lo identifica) o null (no hay con qué distinguirla). `citaNivel`: la frase cita el REGLA_NIVEL de esa regla.
 */
export function nombreDeRegla(paquete: PaqueteHechos, anclas: readonly string[], ancla: string, citaNivel: boolean): string | null {
  const todas = anclas.map((a) => partesDe(paquete, a));
  const propia = partesDe(paquete, ancla);
  return citaNivel ? nombreConCita(propia, todas) : nombreSinCita(propia, todas);
}
