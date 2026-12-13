/**
 * Las frases que escribe el código en REGLAS (validador-v6): la etiqueta del catálogo y la cita de cada dato, SIN el nombre de la especie
 * (lo antepone `validarSalida` con el mismo sujeto que a las frases del modelo: `sujeto-reglas.ts`). Los datos de un mismo sujeto (la misma
 * especie o la misma regla) se juntan con «; » en una frase; los de otro sujeto abren otra: así cada frase habla de una sola especie y de una sola
 * regla, y dos reglas de una especie salen cada una con su nombre (su nivel o plazo; si no se distinguen, en frases separadas aunque el prefijo sea igual). Dentro de los límites de la salida, medidos con el sujeto puesto; lo que no cabe se
 * queda sin escribir (el obligatorio lo rechaza HECHO_NO_CITADO). Un nombre de especie obligatorio que ningún dato de esas frases precede (un paquete
 * que el armador no produce) va en una frase propia, «Nombre de la especie X.», al final. Las usan la plantilla sin IA y la composición de los obligatorios.
 */
import type { Hecho, PaqueteHechos } from "../contrato";
import { LIMITES_SALIDA } from "./codigos";
import { renderizarFrase } from "./render";
import { conSujetoPuesto, sujetoDeDatos, type SujetoDelCodigo } from "./sujeto-reglas";

interface FraseDeReglas {
  /** El sujeto de sus datos (lo que `validarSalida` le antepone). */
  readonly prefijo: string;
  /** Las ids de la especie y de la regla de sus datos (`SujetoDelCodigo.grupo`): dos reglas con el mismo prefijo no se juntan. */
  readonly grupo: string;
  /** Sus datos: el prefijo se calcula con TODOS (validador-v10: si alguno es el nivel de la regla, el prefijo no lleva cifra del nivel). */
  readonly datos: readonly Hecho[];
  readonly partes: readonly string[];
}

const mayusculaInicial = (texto: string): string => texto.charAt(0).toLocaleUpperCase("es-CO") + texto.slice(1);
const textoDe = (f: FraseDeReglas): string => `${mayusculaInicial(f.partes.join("; "))}.`;

/** El largo de la frase final: el sujeto delante y el texto con las presentaciones puestas. */
const largoDe = (f: FraseDeReglas, paquete: PaqueteHechos): number => {
  const sujeto: SujetoDelCodigo = { prefijo: f.prefijo, nombre: null, patrones: [], soloNombres: false };
  return [...conSujetoPuesto(sujeto, renderizarFrase(textoDe(f), paquete))].length;
};

/**
 * Las frases (con citas `{Hnn}`, sin el nombre de la especie) de esos datos, en orden: los de un mismo sujeto, seguidos, en una frase mientras
 * quepa. Los nombres y las anclas no son datos: no se escriben.
 */
export function frasesDeReglas(paquete: PaqueteHechos, datos: readonly Hecho[], nombresSueltos: readonly Hecho[] = []): readonly string[] {
  const { maxFrases, maxLargoFrase, maxLargoTotal } = LIMITES_SALIDA;
  let frases: readonly FraseDeReglas[] = [];
  let total = 0;
  for (const dato of datos) {
    const sujeto = sujetoDeDatos(paquete, [dato]);
    const grupo = sujeto?.grupo ?? "";
    const parte = `${dato.etiqueta} {${dato.id}}`;
    const ultima = frases.at(-1);
    if (ultima !== undefined && ultima.grupo === grupo) {
      const juntos = [...ultima.datos, dato];
      const ampliada: FraseDeReglas = { prefijo: sujetoDeDatos(paquete, juntos)?.prefijo ?? "", grupo, datos: juntos, partes: [...ultima.partes, parte] };
      const conAmpliada = total - largoDe(ultima, paquete) + largoDe(ampliada, paquete);
      if (largoDe(ampliada, paquete) <= maxLargoFrase && conAmpliada <= maxLargoTotal) {
        frases = [...frases.slice(0, -1), ampliada];
        total = conAmpliada;
        continue;
      }
    }
    const nueva: FraseDeReglas = { prefijo: sujeto?.prefijo ?? "", grupo, datos: [dato], partes: [parte] };
    if (frases.length >= maxFrases || largoDe(nueva, paquete) > maxLargoFrase || total + largoDe(nueva, paquete) > maxLargoTotal) continue;
    frases = [...frases, nueva];
    total += largoDe(nueva, paquete);
  }
  for (const nombre of nombresSueltos) {
    const nueva: FraseDeReglas = { prefijo: "", grupo: "", datos: [], partes: [`${nombre.etiqueta} {${nombre.id}}`] };
    if (frases.length >= maxFrases || largoDe(nueva, paquete) > maxLargoFrase || total + largoDe(nueva, paquete) > maxLargoTotal) continue;
    frases = [...frases, nueva];
    total += largoDe(nueva, paquete);
  }
  return frases.map(textoDe);
}
