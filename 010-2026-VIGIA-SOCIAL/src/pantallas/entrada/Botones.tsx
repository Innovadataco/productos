import type { Accion, Boton } from "./vista";
import estilos from "./entrada.module.css";

interface PropsBotones {
  readonly botones: readonly Boton[];
  readonly esperando: boolean;
  readonly onTocar: (accion: Accion) => void;
}

/** En espera se usa `aria-disabled`: `disabled` quitaría el foco del botón tocado. */
export function Botones({ botones, esperando, onTocar }: PropsBotones) {
  const tocar = (accion: Accion) => {
    if (!esperando) onTocar(accion);
  };

  return (
    <div className={estilos.botones}>
      {botones.map((boton, i) => (
        <button
          key={boton.nombre}
          type="button"
          className={i === 0 ? estilos.principal : estilos.boton}
          aria-disabled={esperando || undefined}
          onClick={() => tocar(boton.accion)}
        >
          {boton.nombre}
        </button>
      ))}
    </div>
  );
}
