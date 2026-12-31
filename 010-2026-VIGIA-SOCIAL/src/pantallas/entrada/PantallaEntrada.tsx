"use client";

import { useEffect, useId, useRef } from "react";
import { BotonPausa, usePausa } from "../esfera/BotonPausa";
import { Esfera } from "../esfera/Esfera";
import { Botones } from "./Botones";
import { useCandado } from "./candado";
import type { AccionesEntrada, EstadoEntrada, PropsPantallaEntrada } from "./contrato";
import { type Accion, calcularVista } from "./vista";
import { useVelo } from "./velo";
import estilos from "./entrada.module.css";

/**
 * El foco va al título al cambiar de pantalla y al terminar una espera (fallar dos veces seguidas no cambia de
 * pantalla). En la primera carga no se mueve: se compara con lo anterior, que en `StrictMode` es igual.
 */
function useFocoEnElTitulo(tipo: EstadoEntrada["tipo"], esperando: boolean) {
  const titulo = useRef<HTMLHeadingElement>(null);
  const anterior = useRef({ tipo, esperando });

  useEffect(() => {
    const antes = anterior.current;
    anterior.current = { tipo, esperando };
    if (antes.tipo !== tipo || (antes.esperando && !esperando)) titulo.current?.focus();
  }, [tipo, esperando]);

  return titulo;
}

function hacer(accion: Accion, acciones: AccionesEntrada): void {
  switch (accion.tipo) {
    case "registrar":
      return acciones.onRegistrar();
    case "entrar":
      return acciones.onEntrar();
    case "continuar":
      return acciones.onContinuar();
    case "reintentar":
      return acciones.onReintentar();
    case "salir":
      return acciones.onSalir();
    case "ir":
      return acciones.onIr(accion.destino);
  }
}

/** Siempre montado: el lector de pantalla solo oye lo que cambia dentro de una región que ya estaba. */
function Aviso({ texto }: { readonly texto: string | null }) {
  return (
    <div role="status" className={estilos.oculto}>
      {texto}
    </div>
  );
}

export function PantallaEntrada({ estado, equipo, ...acciones }: PropsPantallaEntrada) {
  const idTexto = useId();
  const vista = calcularVista(estado, equipo);
  const titulo = useFocoEnElTitulo(estado.tipo, vista.esperando);
  const { area, bloque, velado } = useVelo();
  const tomar = useCandado(estado);
  const tocar = (accion: Accion) => {
    // Toda acción que espera respuesta toma el candado; «ir» solo cambia de pantalla.
    if (accion.tipo !== "ir" && !tomar()) return;
    hacer(accion, acciones);
  };
  const [pausada, setPausada] = usePausa();

  return (
    <main className={estilos.pantalla}>
      <Esfera
        estado={vista.esperando ? "pensando" : "calma"}
        tono={vista.tono}
        recogida={vista.recogida}
        quieta={pausada}
      />
      <BotonPausa pausada={pausada} onCambiar={setPausada} />
      <Aviso texto={vista.aviso} />
      {/* Solo esto se desplaza: la franja del botón queda fuera y nada pasa por debajo. */}
      <div ref={area} className={estilos.desplazable} data-desplazable="">
        <div className={estilos.columna}>
          <div ref={bloque} className={estilos.bloque} data-velo={velado ? "" : undefined}>
            {/* `key`: un título nuevo en cada pantalla repite su entrada animada. */}
            <h1
              key={estado.tipo}
              ref={titulo}
              className={estilos.titulo}
              tabIndex={-1}
              aria-describedby={vista.texto === null ? undefined : idTexto}
            >
              {vista.titulo}
            </h1>
            {vista.texto !== null && (
              <p id={idTexto} className={estilos.texto}>
                {vista.texto}
              </p>
            )}
            <Botones botones={vista.botones} esperando={vista.esperando} onTocar={tocar} />
          </div>
        </div>
      </div>
    </main>
  );
}
