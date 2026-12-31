/** Lo que las pantallas de entrada reciben y avisan. El 3b las conecta; aquí no hay rutas ni llamadas. */

export type Equipo = "celular" | "computador";

/** Mientras una acción está en curso. Quien usa la pantalla lo enciende en el mismo toque. */
interface ConEspera {
  readonly esperando: boolean;
  /** Solo mientras el sistema muestra su ventana: se anuncia al lector de pantalla. */
  readonly ventanaAbierta?: boolean;
  /**
   * Faltan las opciones: se bloquea el botón que abre la ventana del equipo (`todo`: también los demás, tras un fallo).
   * No es `esperando`: la esfera no cambia y el foco no se mueve.
   */
  readonly preparando?: "ventana" | "todo";
  /** Lo que se dice de la preparación: tarda, falló, o ya está tras haber fallado. */
  readonly preparacion?: "lenta" | "fallo" | "lista";
}

export type EstadoEntrada =
  | ({ readonly tipo: "primera" } & ConEspera)
  | ({ readonly tipo: "que_guarda" } & ConEspera)
  | ({ readonly tipo: "registrado" } & ConEspera)
  | ({ readonly tipo: "registro_fallido" } & ConEspera)
  /** Vencido, usado, reemplazado o inventado: no se distingue. */
  | { readonly tipo: "enlace_no_sirve" }
  /** /primera-vez sin código, por ejemplo al recargar. El enlace puede seguir sirviendo. */
  | { readonly tipo: "enlace_sin_codigo" }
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
  | ({ readonly tipo: "sin_conexion" } & ConEspera)
  /** El servidor contestó, pero no pudo atender. */
  | ({ readonly tipo: "no_responde" } & ConEspera)
  | ({ readonly tipo: "ya_registrado" } & ConEspera)
  | ({ readonly tipo: "sin_cliente" } & ConEspera)
  | ({ readonly tipo: "varios_clientes" } & ConEspera)
  /** No se sabe si el equipo quedó registrado: nunca se dice que nada se perdió. */
  | ({ readonly tipo: "registro_incierto" } & ConEspera)
  /** Paso a «Ahora». Sin botones. */
  | { readonly tipo: "dentro" };

export type DestinoEntrada = "primera" | "que_guarda" | "entrar" | "celular_perdido";

/**
 * Reglas para quien conecte la pantalla:
 * - `estado` se guarda (`useState` o `useMemo`) y no se crea en cada pintada: otro objeto suelta el candado.
 * - `onRegistrar`, `onEntrar`, `onContinuar`, `onReintentar` y `onSalir` dejan candado hasta recibir otro objeto `estado`. Tras
 *   cada una llega SIEMPRE uno nuevo, también si falla o se cancela y dice lo mismo: si no, el botón no responde más.
 * - El código del enlace vive solo en memoria: nunca en el almacenamiento del navegador ni de vuelta en la dirección.
 * - La pantalla se mantiene montada y solo cambia `estado`: si se monta una nueva en cada paso, el foco no pasa al
 *   título. En la primera carga no se mueve.
 */
export interface AccionesEntrada {
  readonly onRegistrar: () => void;
  readonly onEntrar: () => void;
  /** «Entrar» después de registrar. El 3b decide si pide otra vez la cara o la huella. */
  readonly onContinuar: () => void;
  /** «Intentar de nuevo» sin conexión. El 3b decide a dónde vuelve, sin perder el enlace. */
  readonly onReintentar: () => void;
  /** «Salir», cuando la cuenta no puede pasar de la entrada. */
  readonly onSalir: () => void;
  readonly onIr: (destino: DestinoEntrada) => void;
}

export interface PropsPantallaEntrada extends AccionesEntrada {
  readonly estado: EstadoEntrada;
  readonly equipo: Equipo;
}
