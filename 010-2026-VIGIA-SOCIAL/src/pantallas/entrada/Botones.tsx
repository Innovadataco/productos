import type { Accion, Boton } from "./vista";
import estilos from "./entrada.module.css";

interface PropsBotones {
  readonly botones: readonly Boton[];
  readonly esperando: boolean;
  readonly preparando: "ventana" | "todo" | null;
  readonly tarda: boolean;
  readonly onTocar: (accion: Accion) => void;
}

const abreVentana = ({ accion }: Boton) => accion.tipo === "registrar" || accion.tipo === "entrar";

/** En espera se usa `aria-disabled`: `disabled` quitaría el foco del botón tocado. */
export function Botones({ botones, esperando, preparando, tarda, onTocar }: PropsBotones) {
  const bloqueado = (boton: Boton) => esperando || preparando === "todo" || (preparando !== null && abreVentana(boton));

  return (
    <div className={estilos.botones}>
      {botones.map((boton, i) => (
        <button
          key={boton.nombre}
          type="button"
          className={i === 0 ? estilos.principal : estilos.boton}
          aria-disabled={bloqueado(boton) || undefined}
          // Mientras no tarde se ve igual que siempre: nada parpadea.
          data-breve={!esperando && !tarda && bloqueado(boton) ? "" : undefined}
          // El de la ventana avisa aunque se esté preparando: el controlador contesta sin abrir nada.
          onClick={() => !esperando && (!bloqueado(boton) || abreVentana(boton)) && onTocar(boton.accion)}
        >
          {boton.nombre}
        </button>
      ))}
    </div>
  );
}
