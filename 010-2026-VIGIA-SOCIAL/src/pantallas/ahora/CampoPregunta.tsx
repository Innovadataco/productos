import { type FormEvent, useId } from "react";
import { LARGO_MAXIMO_PREGUNTA } from "./pregunta";
import { ENVIAR, ETIQUETA_CAMPO } from "./textos";
import estilos from "./ahora.module.css";

interface PropsCampoPregunta {
  readonly valor: string;
  readonly ocupado: boolean;
  readonly onCambiar: (valor: string) => void;
  readonly onEnviar: () => void;
}

function Flecha() {
  return (
    <svg
      aria-hidden="true"
      width="1.375rem"
      height="1.375rem"
      viewBox="0 0 22 22"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.6"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M11 18V4M5 10l6-6 6 6" />
    </svg>
  );
}

/** Ocupado, el campo queda de solo lectura y no deshabilitado: así no pierde el foco del teclado. */
export function CampoPregunta({ valor, ocupado, onCambiar, onEnviar }: PropsCampoPregunta) {
  const id = useId();

  const enviar = (evento: FormEvent<HTMLFormElement>) => {
    evento.preventDefault();
    onEnviar();
  };

  return (
    <form className={estilos.formulario} onSubmit={enviar}>
      <label className={estilos.etiquetaCampo} htmlFor={id}>
        {ETIQUETA_CAMPO}
      </label>
      <div className={estilos.filaCampo}>
        <input
          id={id}
          className={estilos.campo}
          type="text"
          value={valor}
          maxLength={LARGO_MAXIMO_PREGUNTA}
          placeholder={ETIQUETA_CAMPO}
          autoComplete="off"
          enterKeyHint="send"
          readOnly={ocupado}
          onChange={(evento) => onCambiar(evento.target.value)}
        />
        <button type="submit" className={estilos.enviar} aria-label={ENVIAR} aria-disabled={ocupado || undefined}>
          <Flecha />
        </button>
      </div>
    </form>
  );
}
