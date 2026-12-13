/**
 * El plegable «Su plan» de la hoja de vida (HOJA-DP), puro: la regla vigente de la especie, el historial de sus cambios entre
 * versiones del plan y las decisiones de la especie con su resultado a 30 y 90 días. Nada se calcula aquí que ya exista:
 * - la regla vigente es la del renglón «Su plan» (`armarRenglonPlan`): la misma versión y las mismas reglas;
 * - los resultados son los de `resultadosDeDecisiones` (src/plan/resultados-lote.ts) y su veredicto es el de src/plan/resultado.ts:
 *   funcionó, no funcionó o neutro, o «pendiente» mientras no pasan los días; sin precio, sin orden o sin resultado, lo dice;
 * - las versiones y las reglas son las de `leerVersiones` y `leerReglas` (src/plan/lectura.ts).
 * Lo propio es el cambio entre dos versiones consecutivas. Las reglas no tienen un id estable de una versión a otra (cada versión
 * trae filas nuevas), así que se emparejan por su CONDICIÓN: las idénticas son «iguales»; entre las que quedan de la misma condición,
 * la pareja es un «cambia» (de nivel, de acción, de plazo o de cantidad); lo que sobra «aparece» o «desaparece». Una regla que cambia
 * de condición es una que desaparece y otra que aparece: no se adivina que sea la misma. Solo cuentan las versiones que ya rigen
 * (vigentes desde hoy o antes). Informa lo que el plan decía y cómo salió cada decisión; no dice qué hacer.
 */
import type { ReglaLeida } from "../../plan/lectura";
import type { ResultadoHorizonte } from "../../plan/resultado";
import { armarRenglonPlan } from "./renglones";
import type {
  CambioDeRegla, CambiosEntreVersiones, CampoCambiado, DatosEspecie, DecisionConResultado, PlanEspecie, ResultadoPlazo, Seccion, VersionDeEspecie,
} from "./tipos";

const comparar = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

const mismoNivel = (a: ReglaLeida, b: ReglaLeida): boolean => (a.nivel === null || b.nivel === null ? a.nivel === b.nivel : a.nivel.equals(b.nivel));
const mismoPlazo = (a: ReglaLeida, b: ReglaLeida): boolean => (a.plazoHasta === null || b.plazoHasta === null ? a.plazoHasta === b.plazoHasta : a.plazoHasta.getTime() === b.plazoHasta.getTime());

/** Los campos en que dos reglas de la misma condición se distinguen; vacío si son idénticas. */
function camposQueCambian(a: ReglaLeida, b: ReglaLeida): CampoCambiado[] {
  return [
    ...(mismoNivel(a, b) ? [] : (["nivel"] as const)),
    ...(a.accion === b.accion ? [] : (["accion"] as const)),
    ...(mismoPlazo(a, b) ? [] : (["plazo"] as const)),
    ...(a.cantidad === b.cantidad ? [] : (["cantidad"] as const)),
  ];
}

const porNivel = (a: ReglaLeida, b: ReglaLeida): number =>
  (a.nivel === null ? -1 : b.nivel === null ? 1 : a.nivel.cmp(b.nivel)) || comparar(a.id, b.id);

/** Los cambios de una condición: primero se quitan las idénticas; las que quedan se emparejan en orden de nivel. */
function cambiosDeCondicion(antes: readonly ReglaLeida[], despues: readonly ReglaLeida[]): { readonly cambios: CambioDeRegla[]; readonly iguales: number } {
  const quedanAntes = [...antes];
  const quedanDespues: ReglaLeida[] = [];
  let iguales = 0;
  for (const b of [...despues].sort(porNivel)) {
    const i = quedanAntes.findIndex((a) => camposQueCambian(a, b).length === 0);
    if (i >= 0) {
      quedanAntes.splice(i, 1);
      iguales += 1;
    } else quedanDespues.push(b);
  }
  quedanAntes.sort(porNivel);
  const parejas = Math.min(quedanAntes.length, quedanDespues.length);
  const cambios: CambioDeRegla[] = [
    ...quedanAntes.slice(0, parejas).map((a, i): CambioDeRegla => ({ tipo: "CAMBIA", antes: a, despues: quedanDespues[i]!, campos: camposQueCambian(a, quedanDespues[i]!) })),
    ...quedanDespues.slice(parejas).map((regla): CambioDeRegla => ({ tipo: "APARECE", regla })),
    ...quedanAntes.slice(parejas).map((regla): CambioDeRegla => ({ tipo: "DESAPARECE", regla })),
  ];
  return { cambios, iguales };
}

function agrupar(reglas: readonly ReglaLeida[]): Map<string, ReglaLeida[]> {
  const m = new Map<string, ReglaLeida[]>();
  for (const r of reglas) m.set(r.condicion, [...(m.get(r.condicion) ?? []), r]);
  return m;
}

function cambiosEntre(anterior: VersionDeEspecie, nueva: VersionDeEspecie, instrumentoId: string): CambiosEntreVersiones {
  const antes = agrupar(anterior.reglas.filter((r) => r.instrumentoId === instrumentoId));
  const despues = agrupar(nueva.reglas.filter((r) => r.instrumentoId === instrumentoId));
  const condiciones = [...new Set([...antes.keys(), ...despues.keys()])].sort(comparar);
  const porCondicion = condiciones.map((c) => cambiosDeCondicion(antes.get(c) ?? [], despues.get(c) ?? []));
  return {
    desde: anterior.version, hasta: nueva.version, vigenteDesde: nueva.vigenteDesde, motivo: nueva.motivo,
    cambios: porCondicion.flatMap((x) => x.cambios), iguales: porCondicion.reduce((s, x) => s + x.iguales, 0),
  };
}

function plazoDe(h: ResultadoHorizonte | undefined): ResultadoPlazo {
  if (h === undefined) return { estado: "SIN_RESULTADO" };
  switch (h.estado) {
    case "PENDIENTE": return { estado: "PENDIENTE" };
    case "SIN_PRECIO": return { estado: "SIN_PRECIO" };
    case "SIN_ORDEN": return { estado: "SIN_ORDEN" };
    case "CALCULADO": return { estado: "MEDIDO", veredicto: h.veredicto, resultadoPesos: h.resultadoPesos, escisionEnVentana: h.escisionEnVentana };
  }
}

function decisionesDe(d: DatosEspecie): DecisionConResultado[] {
  return d.decisiones
    .filter((x) => x.reemplazadaPor === null)
    .sort((a, b) => b.fechaDecision.getTime() - a.fechaDecision.getTime() || b.registradaEn.getTime() - a.registradaEn.getTime() || comparar(b.id, a.id))
    .map((x): DecisionConResultado => {
      const r = d.resultadosDecisiones.get(x.id);
      return {
        id: x.id, fecha: x.fechaDecision, accion: x.accion, cantidad: x.cantidad, excepcion: x.excepcion, motivo: x.motivo, reglaId: x.regla?.id ?? null,
        d30: plazoDe(r?.d30), d90: plazoDe(r?.d90),
      };
    });
}

export function armarPlan(d: DatosEspecie): Seccion<PlanEspecie> {
  const id = d.instrumento.id;
  const rigen = d.versionesPlan.filter((v) => v.vigenteDesde.getTime() <= d.hoy.getTime()).sort((a, b) => a.version - b.version);
  const cambios = rigen
    .slice(1)
    .map((nueva, i) => cambiosEntre(rigen[i]!, nueva, id))
    .filter((c) => c.cambios.length > 0)
    .reverse();
  const decisiones = decisionesDe(d);
  const renglon = armarRenglonPlan(d);
  const hayReglas = rigen.some((v) => v.reglas.some((r) => r.instrumentoId === id)) || renglon.tipo === "OK";
  if (!hayReglas && decisiones.length === 0) return { tipo: "DATOS_INSUFICIENTES", motivo: "SIN_REGLA" };
  const vigente = renglon.tipo === "OK"
    ? { version: renglon.valor.version, vigenteDesde: rigen.find((v) => v.version === renglon.valor.version)?.vigenteDesde ?? null, reglas: renglon.valor.reglas }
    : null;
  return { tipo: "OK", valor: { vigente, cambios, decisiones, decisionesCortadas: d.decisionesCortadas } };
}
