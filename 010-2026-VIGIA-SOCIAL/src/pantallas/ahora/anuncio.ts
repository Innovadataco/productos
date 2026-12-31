import { useState } from "react";
import type { EstadoAhora } from "../contrato/ahora";
import { anunciar, type Vista } from "./vista";

/** Lo que ya cierra una frase: no lleva otro punto. */
const YA_CIERRA = /[.?!\u2026]$/;

const unir = (partes: readonly (string | null | undefined)[]): string =>
  partes.flatMap((parte) => (parte ? [YA_CIERRA.test(parte) ? parte : `${parte}.`] : [])).join(" ");

/** Las cifras y las horas cambian a cada minuto: por ellas solas no se repite la frase. Otra de gravedad alta sí. */
const sinCifras = (texto: string) => texto.replaceAll(/\b\d+\b(?! menci(?:ón|ones) de gravedad alta)/g, "#");

/** Por qué falta algo. La hora de la última lectura y las cantidades cambian a cada rato: no se dicen solas. */
const motivosDe = ({ detalles }: Vista) => detalles.filter(({ motivo }) => motivo).map(({ texto }) => texto);

/**
 * El texto de la región de estado. Solo cambia cuando cambia lo que hay que decir; al cargar va vacío, y actualizar de
 * fondo no se dice, salvo que lo haya pedido el usuario. Tras un error, volver al mismo mensaje sí se dice: así se oye
 * que la información volvió a estar bien.
 */
export function useAnuncio(estado: EstadoAhora, vista: Vista) {
  const actualizando = estado.tipo === "cargando" && estado.datos !== undefined;
  // Mientras actualiza, lo que hay que decir sigue siendo el mensaje.
  const actual = anunciar(actualizando ? { ...vista, aviso: null } : vista);
  const [memoria, setMemoria] = useState({ estado, sabido: actual, frase: vista.frase, respuesta: vista.respuesta?.id, motivos: motivosDe(vista), pedido: false, texto: "" });
  if (memoria.estado !== estado) {
    const { frase } = vista;
    const respuesta = vista.respuesta?.id;
    const contesta = respuesta !== undefined && respuesta !== memoria.respuesta;
    const nueva = sinCifras(frase) !== sinCifras(memoria.frase);
    const motivos = motivosDe(vista);
    const motivosNuevos = motivos.filter((motivo) => !memoria.motivos.includes(motivo));
    const siguiente = { estado, pedido: false };
    if (actualizando) {
      setMemoria({ ...memoria, ...siguiente, texto: memoria.pedido ? anunciar(vista) : memoria.texto });
    } else if (sinCifras(actual) === sinCifras(memoria.sabido) && !nueva && !contesta) {
      setMemoria({ ...memoria, ...siguiente, motivos, texto: motivosNuevos.length > 0 ? unir(motivosNuevos) : memoria.texto });
    } else {
      // Con una respuesta ya oída a la vista, lo que hay que decir es el mensaje.
      const conFrase = nueva || (respuesta !== undefined && !contesta && !vista.aviso);
      const extra = vista.aviso ?? (contesta ? vista.respuesta?.texto : null);
      const base = conFrase && extra !== frase ? unir([vista.etiquetaNivel, frase, extra]) : actual;
      const texto = motivosNuevos.length > 0 ? unir([base, ...motivosNuevos]) : base;
      setMemoria({ ...siguiente, sabido: actual, frase, respuesta: respuesta ?? memoria.respuesta, motivos, texto });
    }
  }

  /** Quien pide reintentar quiere oír que se está haciendo y el resultado, aunque sea el mismo fallo. */
  const olvidar = () => setMemoria((antes) => ({ ...antes, sabido: "", texto: "", pedido: true }));

  return { texto: memoria.texto, olvidar };
}
