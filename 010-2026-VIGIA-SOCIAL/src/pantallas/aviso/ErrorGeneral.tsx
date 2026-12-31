"use client";

/**
 * Lo que sale si una pantalla se cae. No dice qué falló: el detalle queda en el registro. El botón carga la página
 * entera, con su propio nonce, y no depende de lo que se cayó.
 */
import { useEffect, useRef } from "react";
import estilos from "./aviso.module.css";

export function ErrorGeneral() {
  const titulo = useRef<HTMLHeadingElement>(null);
  // Lo que tenía el foco ya no existe. Al recibirlo el título, además, se oye.
  useEffect(() => titulo.current?.focus(), []);
  return (
    <main className={estilos.pantalla}>
      <h1 ref={titulo} tabIndex={-1} className={estilos.titulo}>
        Algo falló de mi lado.
      </h1>
      <button type="button" className={estilos.enlace} onClick={() => window.location.reload()}>
        Intentar otra vez
      </button>
    </main>
  );
}
