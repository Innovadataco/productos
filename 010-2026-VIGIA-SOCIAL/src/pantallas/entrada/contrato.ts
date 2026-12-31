/** Lo que las pantallas de entrada reciben y avisan. El 3b las conecta; aquí no hay rutas ni llamadas. */

export type Equipo = "celular" | "computador";

/** Mientras el equipo muestra su ventana. Quien usa la pantalla lo enciende en el mismo toque. */
interface ConEspera {
  readonly esperando: boolean;
}

export type EstadoEntrada =
  | ({ readonly tipo: "primera" } & ConEspera)
  | ({ readonly tipo: "que_guarda" } & ConEspera)
  | { readonly tipo: "registrado" }
  | ({ readonly tipo: "registro_fallido" } & ConEspera)
  /** Vencido, usado, reemplazado o inventado: no se distingue. */
  | { readonly tipo: "enlace_no_sirve" }
  | ({ readonly tipo: "entrar" } & ConEspera)
  /** Cualquier entrada que falla: no se distingue. */
  | ({ readonly tipo: "entrada_fallida" } & ConEspera)
  | { readonly tipo: "celular_perdido" }
  | ({
      readonly tipo: "sesion_cerrada";
      readonly motivo: "inactividad";
      /** Solo `true` si la lectura está activa de verdad. */
      readonly leyendo?: boolean;
    } & ConEspera)
  /**
   * Los demás casos. No dice si fue por baja o por llave revocada. `leyendo?: undefined` es a propósito: sin él,
   * TypeScript aceptaría `leyendo: true` sin motivo.
   */
  | ({ readonly tipo: "sesion_cerrada"; readonly motivo?: undefined; readonly leyendo?: undefined } & ConEspera)
  | { readonly tipo: "equipo_no_sirve" }
  | { readonly tipo: "sin_conexion" }
  /** Paso a «Ahora». Sin botones. */
  | { readonly tipo: "dentro" };

export type DestinoEntrada = "primera" | "que_guarda" | "entrar" | "celular_perdido";

/**
 * Después de `onRegistrar` u `onEntrar` la pantalla queda con candado hasta recibir otro objeto `estado`. El padre
 * DEBE pasar siempre uno nuevo, también si la ventana del sistema falla o se cancela (aunque diga lo mismo que antes):
 * si no, esos botones no vuelven a responder.
 */
export interface AccionesEntrada {
  readonly onRegistrar: () => void;
  readonly onEntrar: () => void;
  /** «Entrar» después de registrar. El 3b decide si pide otra vez la cara o la huella. */
  readonly onContinuar: () => void;
  /** «Intentar de nuevo» sin conexión. El 3b decide a dónde vuelve, sin perder el enlace. */
  readonly onReintentar: () => void;
  readonly onIr: (destino: DestinoEntrada) => void;
}

export interface PropsPantallaEntrada extends AccionesEntrada {
  readonly estado: EstadoEntrada;
  readonly equipo: Equipo;
}
