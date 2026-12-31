import { useState } from "react";
import type { EstadoAhora } from "../contrato/ahora";
import { anunciar, type Vista } from "./vista";

/** Lo que ya cierra una frase: no lleva otro punto. */
const YA_CIERRA = /[.?!\u2026]$/;

/** Con un aviso a la vista, un mensaje nuevo también se oye: nivel, frase y aviso. */
function conFraseNueva({ etiquetaNivel, aviso, frase }: Vista): string {
  const cerrada = YA_CIERRA.test(frase) ? frase : `${frase}.`;
  return [etiquetaNivel && `${etiquetaNivel}.`, cerrada, aviso].filter(Boolean).join(" ");
}

/**
 * El texto de la región de estado. Solo cambia cuando cambia lo que hay que decir; al cargar va vacío, y actualizar de
 * fondo no se dice, salvo que lo haya pedido el usuario. Tras un error, volver al mismo mensaje sí se dice: así se oye
 * que la información volvió a estar bien.
 */
export function useAnuncio(estado: EstadoAhora, vista: Vista) {
  const actualizando = estado.tipo === "cargando" && estado.datos !== undefined;
  // Mientras actualiza, lo que hay que decir sigue siendo el mensaje.
  const actual = anunciar(actualizando ? { ...vista, aviso: null } : vista);
  const [memoria, setMemoria] = useState({ estado, sabido: actual, frase: vista.frase, respuesta: vista.respuesta?.id, pedido: false, texto: "" });
  if (memoria.estado !== estado) {
    const { frase } = vista;
    const respuesta = vista.respuesta?.id;
    const contesta = respuesta !== undefined && respuesta !== memoria.respuesta;
    const nueva = frase !== memoria.frase;
    const siguiente = { estado, pedido: false };
    if (actualizando) {
      setMemoria({ ...memoria, ...siguiente, texto: memoria.pedido ? anunciar(vista) : memoria.texto });
    } else if (actual === memoria.sabido && !nueva && !contesta) {
      setMemoria({ ...memoria, ...siguiente });
    } else {
      const texto = nueva && !contesta && (vista.aviso || respuesta) ? conFraseNueva(vista) : actual;
      setMemoria({ ...siguiente, sabido: actual, frase, respuesta: respuesta ?? memoria.respuesta, texto });
    }
  }

  /** Quien pide reintentar quiere oír que se está haciendo y el resultado, aunque sea el mismo fallo. */
  const olvidar = () => setMemoria((antes) => ({ ...antes, sabido: "", texto: "", pedido: true }));

  return { texto: memoria.texto, olvidar };
}
