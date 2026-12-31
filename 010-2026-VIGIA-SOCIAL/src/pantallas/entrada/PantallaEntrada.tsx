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
  // La página puede llegar ya en espera: terminar esa carga tampoco mueve el foco.
  const cargando = useRef(esperando);

  useEffect(() => {
    const antes = anterior.current;
    anterior.current = { tipo, esperando };
    const termino = antes.esperando && !esperando;
    if (antes.tipo !== tipo || (termino && !cargando.current)) titulo.current?.focus();
    if (antes.tipo !== tipo || termino) cargando.current = false;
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
function Aviso({ texto, aLaVista }: { readonly texto: string | null; readonly aLaVista: boolean }) {
  return (
    <div role="status" className={aLaVista ? estilos.aviso : estilos.oculto}>
      {texto}
    </div>
  );
}

/** Toda acción que espera respuesta toma el candado; «ir» solo cambia de pantalla. */
function useToque(estado: EstadoEntrada, acciones: AccionesEntrada) {
  const tomar = useCandado(estado);
  return (accion: Accion) => {
    if (accion.tipo !== "ir" && !tomar()) return;
    hacer(accion, acciones);
  };
}

export function PantallaEntrada({ estado, equipo, ...acciones }: PropsPantallaEntrada) {
  const idTexto = useId();
  const vista = calcularVista(estado, equipo);
  const titulo = useFocoEnElTitulo(estado.tipo, vista.esperando);
  const { area, bloque, velado } = useVelo();
  const tocar = useToque(estado, acciones);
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
            <Aviso texto={vista.aviso} aLaVista={vista.avisoALaVista} />
            <Botones
              botones={vista.botones}
              esperando={vista.esperando}
              preparando={vista.preparando}
              tarda={vista.tarda}
              onTocar={tocar}
            />
          </div>
        </div>
      </div>
    </main>
  );
}
