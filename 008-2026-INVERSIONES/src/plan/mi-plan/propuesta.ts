/**
 * «Mi plan» · la propuesta: el plan vigente leído como filas. PURA: solo lee las reglas que le pasan y devuelve filas; no
 * toca la base, la red ni el reloj (`hoy` se inyecta) y nada se guarda hasta el clic del dueño (POST /api/plan/mi-plan).
 * Lo que ya está en la forma de «Mi plan» vuelve igual (GUARDADA). Lo que dejó el importador se lee con la gramática del
 * importador (src/plan/importar/filas-plan.ts, exportada, no copiada) y, si no encaja, queda «por definir»:
 *   «No tocar»    (NO_ACTUAR·NINGUNA) → Comprar No · Vender No
 *   «Mantener …»  (NO_ACTUAR·NINGUNA) → Vender No · Comprar por definir (y Hasta por definir si el plazo era un texto)
 *   «Vender …»    (VENDER·NINGUNA, sin efecto hoy) → Vender Sí con su texto como nota · Comprar por definir
 *   «Comprar …»   (COMPRAR·NINGUNA)   → Comprar Sí con su texto como nota · Vender por definir
 *   un texto que la gramática no reconoce → todo por definir y el texto como nota
 * Lo que no cabe en una fila (un mínimo propio de la especie, una compra condicionada…) se conserva tal cual.
 */
import { SEPARADOR_DETALLE, esNoTocar, leerDecisionTexto } from "../importar/filas-plan";
import type { DatosRegla } from "../validar";
import { esProhibicionLibre, formaRara, repartirConservadas } from "./conflictos";
import { filaDeReglas } from "./fila-de-reglas";
import { generalesDeReglas, reglasDeGenerales } from "./generales";
import { reglasDeFila } from "./reglas-de-fila";
import { DETALLE_NO_TOCAR, DETALLE_NO_VENDER, DETALLE_NO_COMPRAR, detalleMinimo } from "./textos";
import type { FilaEspecie, Generales } from "./tipos";

export type OrigenFila = "GUARDADA" | "PROPUESTA";

export interface EspecieLeida<R extends DatosRegla> {
  readonly fila: FilaEspecie;
  readonly origen: OrigenFila;
  /** Las reglas de la especie que la fila reemplaza al guardar. */
  readonly reclamadas: R[];
  /** Las que no caben en una fila: se copian tal cual. */
  readonly conservadas: R[];
  /**
   * La fila NO representa fielmente las reglas de la especie (formas raras, o guardar la fila tal como se lee quitaría o
   * rechazaría algo): la especie es de SOLO LECTURA. «Guardar todo» la deja intacta y guardarla sola se rechaza
   * (ESPECIE_SOLO_TECNICO). La decide esta función y la usan la propuesta, la pantalla y el servidor.
   */
  readonly tecnica: boolean;
}

export interface GeneralesPropuestos<R extends DatosRegla> {
  readonly generales: Generales;
  readonly origen: OrigenFila;
  readonly reclamadas: R[];
  readonly conservadas: R[];
  /** B1: el texto propio de la regla del mínimo (si no es el canónico ni una excepción): se muestra, porque al guardar se reemplaza. */
  readonly textoPropio: string | null;
}

export interface Propuesta {
  readonly especies: readonly { readonly fila: FilaEspecie; readonly origen: OrigenFila; readonly conservadas: number }[];
  readonly generales: Generales;
  readonly generalesOrigen: OrigenFila;
  readonly generalesConservadas: number;
  readonly generalesTextoMinimo: string | null;
}

const rigeHoy = (r: DatosRegla, hoy: Date): boolean => r.plazoHasta === null || r.plazoHasta.getTime() >= hoy.getTime();
const clave = (r: DatosRegla): string => [r.instrumentoId, r.accion, r.condicion, r.nivel, r.cantidad?.toString() ?? null, r.plazoHasta?.getTime() ?? null, r.detalle].join("|");
const mismasReglas = (a: readonly DatosRegla[], b: readonly DatosRegla[]): boolean => a.length === b.length && [...a.map(clave)].sort().join("\n") === [...b.map(clave)].sort().join("\n");
const TEXTOS_FIJOS: ReadonlySet<string> = new Set([DETALLE_NO_COMPRAR, DETALLE_NO_VENDER, DETALLE_NO_TOCAR]);

interface Sintetica<R extends DatosRegla> extends DatosRegla {
  readonly origen: R;
  readonly legado: boolean;
}

interface Pendientes {
  readonly comprar: boolean;
  readonly vender: boolean;
  readonly hasta: boolean;
}

/** Une textos sin repetir uno que ya está dicho (dentro de otro). NO corta (M1): si pasa del tope, la fila lo avisa y no se guarda así. */
function unirNotas(textos: readonly string[]): string {
  const limpios = textos.map((t) => t.trim()).filter((t) => t !== "");
  const unicos = limpios.reduce<readonly string[]>((acc, t) => (acc.some((a) => a.includes(t)) ? acc : [...acc.filter((a) => !t.includes(a)), t]), []);
  return unicos.join(" · ");
}

const SIN_PENDIENTES: Pendientes = { comprar: false, vender: false, hasta: false };
const juntarPendientes = (a: Pendientes, b: Pendientes): Pendientes => ({ comprar: a.comprar || b.comprar, vender: a.vender || b.vender, hasta: a.hasta || b.hasta });

/** Lo que una regla vigente aporta a la fila: sin mutar nada (cada aporte es nuevo y se junta con `juntar`). */
interface Aporte<R extends DatosRegla> {
  readonly reemplazadas: readonly R[];
  readonly sinteticas: readonly Sintetica<R>[];
  readonly textos: readonly string[];
  readonly restos: readonly string[];
  readonly pendiente: Pendientes;
}

const VACIO: Aporte<never> = { reemplazadas: [], sinteticas: [], textos: [], restos: [], pendiente: SIN_PENDIENTES };
const juntar = <R extends DatosRegla>(a: Aporte<R>, b: Aporte<R>): Aporte<R> => ({
  reemplazadas: [...a.reemplazadas, ...b.reemplazadas],
  sinteticas: [...a.sinteticas, ...b.sinteticas],
  textos: [...a.textos, ...b.textos],
  restos: [...a.restos, ...b.restos],
  pendiente: juntarPendientes(a.pendiente, b.pendiente),
});

const sintetica = <R extends DatosRegla>(r: R, accion: DatosRegla["accion"], detalle: string): Sintetica<R> => ({ ...r, accion, condicion: "NINGUNA", nivel: null, cantidad: null, plazoHasta: null, detalle, origen: r, legado: true });

/** El NO_ACTUAR·NINGUNA del importador: «No tocar …» o «Mantener …» (con su resto tras « — »). */
function aporteNoActuar<R extends DatosRegla>(r: R): Aporte<R> {
  const [decision = "", ...partes] = r.detalle.split(SEPARADOR_DETALLE);
  const resto = partes.join(SEPARADOR_DETALLE).trim();
  const leida = leerDecisionTexto(decision.trim());
  if (typeof leida === "string" || leida.accion !== "NO_ACTUAR") return { ...VACIO, reemplazadas: [r], textos: [r.detalle], pendiente: { comprar: true, vender: true, hasta: false } };
  const noTocar = esNoTocar(decision.trim());
  return {
    ...VACIO,
    reemplazadas: [r],
    sinteticas: [noTocar ? sintetica(r, "NO_TOCAR", DETALLE_NO_TOCAR) : sintetica(r, "NO_VENDER", DETALLE_NO_VENDER)],
    restos: resto === "" ? [] : [resto],
    pendiente: noTocar ? SIN_PENDIENTES : { comprar: true, vender: false, hasta: leida.avisos.includes("PLAZO_EN_TEXTO") },
  };
}

const esProhibicionPropia = (r: DatosRegla): boolean => (r.accion === "NO_COMPRAR" || r.accion === "NO_VENDER" || r.accion === "NO_TOCAR") && r.condicion === "NINGUNA" && !TEXTOS_FIJOS.has(r.detalle);
const FIJOS: Readonly<Record<string, string>> = { NO_COMPRAR: DETALLE_NO_COMPRAR, NO_VENDER: DETALLE_NO_VENDER, NO_TOCAR: DETALLE_NO_TOCAR };

function aporteDe<R extends DatosRegla>(r: R): Aporte<R> {
  if (r.accion === "NO_ACTUAR" && r.condicion === "NINGUNA") return aporteNoActuar(r);
  if ((r.accion === "VENDER" || r.accion === "COMPRAR") && r.condicion === "NINGUNA") return { ...VACIO, reemplazadas: [r], textos: [r.detalle], pendiente: { comprar: r.accion === "VENDER", vender: r.accion === "COMPRAR", hasta: false } };
  if (esProhibicionPropia(r)) return { ...VACIO, textos: [r.detalle], sinteticas: [{ ...r, detalle: FIJOS[r.accion]!, origen: r, legado: true }] };
  return { ...VACIO, sinteticas: [{ ...r, origen: r, legado: false }] };
}

export function leerEspecie<R extends DatosRegla>(especieId: string, reglas: readonly R[], hoy: Date): EspecieLeida<R> {
  const vigentes = reglas.filter((r) => r.instrumentoId === especieId && rigeHoy(r, hoy));
  const aporte = vigentes.map((r) => aporteDe(r)).reduce<Aporte<R>>(juntar, VACIO);
  const estricta = filaDeReglas(especieId, aporte.sinteticas.filter((s) => s.instrumentoId === especieId));
  const cond = estricta.reclamadas.find((s) => s.accion === "VENDER" && s.condicion !== "LIBRE");
  const sobrantes = estricta.conservadas.filter((s) => s.legado).map((s) => s.origen);
  // Una prohibición real que sobra (con texto propio) tiene efecto en el motor: no se borra sin avisar, se conserva (H1).
  const sueltas = sobrantes.filter((r) => !esProhibicionLibre(r));
  const reclamadas = [...new Set([...estricta.reclamadas.map((s) => s.origen), ...aporte.reemplazadas, ...sueltas])];
  const conservadas = [...estricta.conservadas.filter((s) => !s.legado).map((s) => s.origen), ...sobrantes.filter(esProhibicionLibre)];
  const detallesCond = cond ? [cond.origen.detalle, cond.detalle] : [];
  const restosUtiles = aporte.restos.filter((t) => !detallesCond.some((d) => t.includes(d) || d.includes(t)));
  const f = estricta.fila;
  const { pendiente } = aporte;
  const fila: FilaEspecie = {
    ...f,
    comprar: pendiente.comprar && f.comprar === "SI" ? null : f.comprar,
    vender: pendiente.vender && f.vender === "SI" ? null : f.vender,
    hastaPorDefinir: pendiente.hasta && f.hasta === null,
    nota: unirNotas([f.nota, ...aporte.textos, ...restosUtiles, ...sueltas.map((r) => r.detalle)]),
  };
  const re = reglasDeFila(fila);
  const canonica = reclamadas.length === 0 || (re.ok && mismasReglas(re.reglas, reclamadas));
  // Ida y vuelta: guardar la fila tal como se lee no puede quitar ni rechazar reglas de la especie que ella no escribe.
  const reparto = re.ok ? repartirConservadas(re.reglas, reclamadas, conservadas) : null;
  const tecnica = formaRara(aporte.sinteticas) || (reparto !== null && (reparto.absorbidas.length > 0 || reparto.fuera.length > 0));
  return { fila, origen: canonica ? "GUARDADA" : "PROPUESTA", reclamadas, conservadas, tecnica };
}

export function leerGeneralesPropuestos<R extends DatosRegla>(reglas: readonly R[], hoy: Date): GeneralesPropuestos<R> {
  const l = generalesDeReglas(reglas.filter((r) => rigeHoy(r, hoy)));
  const minimo = l.reclamadas.find((r) => r.condicion === "MONTO_ORDEN_BAJO");
  const conTexto = minimo && minimo.detalle !== detalleMinimo(minimo.nivel as string) && /excepci/i.test(minimo.detalle) ? [minimo.detalle] : [];
  const generales: Generales = { ...l.generales, excepciones: [...l.generales.excepciones, ...conTexto] };
  const canonica = mismasReglas(l.reclamadas, reglasDeGenerales(generales));
  const textoPropio = minimo && conTexto.length === 0 && minimo.detalle !== detalleMinimo(minimo.nivel as string) ? minimo.detalle : null;
  return { generales, origen: canonica ? "GUARDADA" : "PROPUESTA", reclamadas: l.reclamadas, conservadas: l.conservadas, textoPropio };
}

export function propuestaDesdePlan<R extends DatosRegla>(reglas: readonly R[], hoy: Date): Propuesta {
  const ids = [...new Set(reglas.filter((r) => r.instrumentoId !== null && rigeHoy(r, hoy)).map((r) => r.instrumentoId as string))].sort();
  const g = leerGeneralesPropuestos(reglas, hoy);
  return {
    especies: ids.map((id) => {
      const e = leerEspecie(id, reglas, hoy);
      return { fila: e.fila, origen: e.origen, conservadas: e.conservadas.length };
    }),
    generales: g.generales,
    generalesOrigen: g.origen,
    generalesConservadas: g.conservadas.length,
    generalesTextoMinimo: g.textoPropio,
  };
}
