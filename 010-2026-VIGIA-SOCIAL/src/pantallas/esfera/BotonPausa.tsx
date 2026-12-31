"use client";

/**
 * Pausa de la animación de la esfera (WCAG 2.2.2). Trae su propia franja arriba a la derecha: puesto fuera del área
 * que se desplaza, no tapa nada, y quitar su línea quita también el espacio. Con «reducir movimiento» o colores forzados
 * no aparece (CSS).
 */
import { useSyncExternalStore } from "react";
import estilos from "./boton-pausa.module.css";

export interface PropsBotonPausa {
  readonly pausada: boolean;
  readonly onCambiar: (pausada: boolean) => void;
}

// La elección vive en la memoria de la página: dura hasta que se cierre o recargue. No se guarda en el navegador.
let eleccion = false;
const oyentes = new Set<() => void>();

function escuchar(avisar: () => void) {
  oyentes.add(avisar);
  return () => void oyentes.delete(avisar);
}

function elegir(pausada: boolean): void {
  eleccion = pausada;
  for (const avisar of oyentes) avisar();
}

/** El estado del botón, compartido por las pantallas que lo usen. */
export function usePausa(): readonly [boolean, (pausada: boolean) => void] {
  const pausada = useSyncExternalStore(
    escuchar,
    () => eleccion,
    () => false,
  );
  return [pausada, elegir];
}

export function BotonPausa({ pausada, onCambiar }: PropsBotonPausa) {
  return (
    <div className={estilos.franja}>
      <button
        type="button"
        data-pausa=""
        className={estilos.boton}
        aria-label={pausada ? "Reanudar animación" : "Pausar animación"}
        onClick={() => onCambiar(!pausada)}
      >
        <svg aria-hidden="true" focusable="false" viewBox="0 0 24 24" width="20" height="20" fill="currentColor">
          <path d={pausada ? "M8 5v14l11-7z" : "M7 5h3.5v14H7zM13.5 5H17v14h-3.5z"} />
        </svg>
      </button>
    </div>
  );
}
