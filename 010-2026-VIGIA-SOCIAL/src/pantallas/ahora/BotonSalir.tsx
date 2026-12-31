import { NO_SALIO, SALIENDO, SALIR } from "./textos";
import estilos from "./ahora.module.css";

export interface Salida {
  readonly onSalir: () => void;
  readonly saliendo: boolean;
  /** No se supo si cerró: pudo fallar o perderse la respuesta, y hay que decirlo. */
  readonly fallo: boolean;
}

export function BotonSalir({ onSalir, saliendo }: Salida) {
  return (
    <button type="button" className={estilos.salir} aria-disabled={saliendo || undefined} onClick={onSalir}>
      {saliendo ? SALIENDO : SALIR}
    </button>
  );
}

/** La región está desde el inicio, vacía: así el lector de pantalla oye que está saliendo y si falla. */
export function AvisoDeSalida({ saliendo, fallo }: Pick<Salida, "saliendo" | "fallo">) {
  return (
    <p className={estilos.noSalio} role="alert">
      {fallo && NO_SALIO}
      {/* A la vista ya lo dice el botón. */}
      {saliendo && <span className={estilos.anuncio}>{SALIENDO}</span>}
    </p>
  );
}
