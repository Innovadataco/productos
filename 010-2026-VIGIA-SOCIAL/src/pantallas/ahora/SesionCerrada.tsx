/** Lo que queda al cerrarse la sesión, mientras llega la entrada o si no hay red para traerla. Sin ningún dato. */
import { useEffect, useRef } from "react";
import { SESION_CERRADA, VOLVER_A_ENTRAR } from "./textos";
import estilos from "./ahora.module.css";

export function SesionCerrada() {
  const titulo = useRef<HTMLHeadingElement>(null);
  // Lo que tenía el foco ya no existe. Al recibirlo el título, además, se oye.
  useEffect(() => titulo.current?.focus(), []);
  return (
    <main className={`${estilos.pantalla} ${estilos.cerrada}`}>
      <h1 ref={titulo} className={estilos.frase} tabIndex={-1}>
        {SESION_CERRADA}
      </h1>
      {/* Una carga completa, a propósito: la página nueva no hereda nada de esta. */}
      <a className={estilos.reintentar} href="/">
        {VOLVER_A_ENTRAR}
      </a>
    </main>
  );
}
