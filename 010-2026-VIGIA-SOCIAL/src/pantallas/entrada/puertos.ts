/**
 * Lo que la entrada necesita de fuera: el servidor, las llaves del equipo, la dirección, el reloj y si la página se ve.
 * Aquí no hay red ni navegador: la vitrina les pone un doble y la aplicación, los de verdad.
 */
import type { Equipo } from "./contrato";

/**
 * Por qué no hubo una respuesta que creer: `sin_respuesta` (no volvió o pasó el plazo), `ocupado` (429),
 * `invalido` (400), `rechazado` (403), `no_disponible` (503) e `ilegible` (cualquier otra cosa).
 */
export type Falla = "sin_respuesta" | "ocupado" | "invalido" | "rechazado" | "no_disponible" | "ilegible";

export type Respuesta<C> = Readonly<(C & { ok: true }) | { ok: false; falla: Falla }>;

/** Las opciones y la respuesta del equipo pasan sin mirarse. */
export type CuerpoOpciones = { estado: "listo"; opciones: object };

export interface ServicioEntrada {
  mirarEnlace(codigo: string, senal: AbortSignal): Promise<Respuesta<{ estado: "sirve" | "no_sirve" }>>;
  empezarRegistro(codigo: string, senal: AbortSignal): Promise<Respuesta<CuerpoOpciones | { estado: "no_sirve" }>>;
  terminarRegistro(
    respuesta: object,
    equipo: Equipo,
    senal: AbortSignal,
  ): Promise<Respuesta<{ estado: "registrado" | "no_sirve" | "equipo_no_sirve" | "fallo" }>>;
  empezarEntrada(senal: AbortSignal): Promise<Respuesta<CuerpoOpciones>>;
  terminarEntrada(respuesta: object, senal: AbortSignal): Promise<Respuesta<{ estado: "entro" | "fallo" }>>;
  elegirCliente(
    senal: AbortSignal,
  ): Promise<Respuesta<{ estado: "elegido" | "sin_cliente" | "varios_clientes" | "sin_sesion" | "no_se_pudo" }>>;
  salir(senal: AbortSignal): Promise<Respuesta<{ estado: "fuera" }>>;
}

/** `error` es el nombre del error del navegador, como «NotAllowedError». */
export type DelEquipo = Readonly<{ ok: true; respuesta: object } | { ok: false; error: string }>;

export interface LlavesDelEquipo {
  disponibles(): boolean;
  /** Abre la ventana del sistema en la misma llamada, sin esperar nada antes: Safari lo exige. */
  registrar(opciones: object, senal: AbortSignal): Promise<DelEquipo>;
  entrar(opciones: object, senal: AbortSignal): Promise<DelEquipo>;
}

export interface Navegacion {
  /** Lee el código y lo borra de la dirección. Solo lo entrega la primera vez. */
  tomarCodigo(): string | null;
  irAInicio(): void;
}

export interface Reloj {
  ahora(): number;
  /** Devuelve cómo cancelarlo. */
  programar(ms: number, hacer: () => void): () => void;
}

export interface Visibilidad {
  visible(): boolean;
  /** Avisa cada vez que la página se muestra o se oculta. Devuelve cómo dejar de oír. */
  alCambiar(avisar: () => void): () => void;
}

export interface Puertos {
  readonly servicio: ServicioEntrada;
  readonly llaves: LlavesDelEquipo;
  readonly navegacion: Navegacion;
  readonly reloj: Reloj;
  readonly visibilidad: Visibilidad;
}

/** Lo que sabe el servidor al pintar la página. Con sesión y cliente no se llega aquí: es «Ahora». */
export type Inicio =
  | { readonly pagina: "primera_vez" }
  | { readonly pagina: "raiz"; readonly sesion: "ninguna" | "cerrada" | "abierta_sin_cliente" | "no_disponible" };

export type Clase = "registro" | "entrada";

export type Paso =
  /** Pedir las opciones: nunca encadena la ventana del equipo. */
  | { readonly nombre: "empezarRegistro" | "empezarEntrada" }
  | { readonly nombre: "mirarEnlace" | "cliente" | "salir" | "inicio" }
  | { readonly nombre: "registrar" | "entrar"; readonly opciones: object }
  | { readonly nombre: "terminarRegistro" | "terminarEntrada"; readonly respuesta: object };

export type NombreDePaso = Paso["nombre"];
