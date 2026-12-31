/** De un paso y su resultado a lo que se ve y a lo que sigue. Pura; cada llamada entrega objetos nuevos. */
import type { DestinoEntrada, EstadoEntrada } from "./contrato";
import type { Clase, DelEquipo, Falla, Inicio, NombreDePaso, Paso, Respuesta, ServicioEntrada } from "./puertos";

export interface Tras {
  readonly estado: EstadoEntrada;
  readonly sigue?: Paso;
  /** El servidor borró el reto: el botón espera hasta tener opciones nuevas, o hasta que ese pedido falle. */
  readonly bloquea?: true;
  /** Fallaron las opciones que alguien esperaba: se piden otra vez solo con el próximo toque. */
  readonly sinPreparar?: true;
}

type De<M extends keyof ServicioEntrada> = Awaited<ReturnType<ServicioEntrada[M]>>;
type ConBoton = "primera" | "registrado" | "registro_fallido" | "entrar" | "entrada_fallida" | "sin_conexion" | "no_responde"
  | "ya_registrado" | "sin_cliente" | "varios_clientes" | "registro_incierto";

const quieto = (tipo: ConBoton): EstadoEntrada => ({ tipo, esperando: false });
const ver = (tipo: ConBoton): Tras => ({ estado: quieto(tipo) });
const noSirve = (): Tras => ({ estado: { tipo: "enlace_no_sirve" } });

/** La misma pantalla en espera, ya sin la ventana del sistema. */
export function enEspera(actual: EstadoEntrada): EstadoEntrada {
  if (!("esperando" in actual)) return { ...actual };
  const { ventanaAbierta: _, ...resto } = actual;
  return { ...resto, esperando: true };
}

export const conVentana = (actual: EstadoEntrada): EstadoEntrada =>
  "esperando" in actual ? { ...actual, esperando: true, ventanaAbierta: true } : { ...actual };

/**
 * Al terminar el registro solo un 429 o un rechazo aseguran que nada se gastó. Todo lo demás, incluso algo que no se
 * reconozca, queda incierto.
 */
export function alFallar(paso: NombreDePaso, falla: Falla): Tras {
  if (paso === "terminarRegistro" && falla !== "ocupado" && falla !== "rechazado") return ver("registro_incierto");
  const tras = ver(falla === "sin_respuesta" ? "sin_conexion" : "no_responde");
  return paso === "empezarRegistro" || paso === "empezarEntrada" ? { ...tras, sinPreparar: true } : tras;
}

function alFallarElEquipo(ventana: "registrar" | "entrar", error: string): Tras {
  if (ventana === "entrar") return ver("entrada_fallida");
  if (error === "InvalidStateError") return ver("ya_registrado");
  if (error === "NotSupportedError" || error === "ConstraintError") return { estado: { tipo: "equipo_no_sirve" } };
  return ver("registro_fallido");
}

/** Algo lanzó: también termina en una pantalla. */
export function alLanzar(paso: NombreDePaso, error: unknown): Tras {
  if (paso !== "registrar" && paso !== "entrar") return alFallar(paso, "ilegible");
  const nombre = typeof error === "object" && error !== null && "name" in error ? String(error.name) : "";
  return alFallarElEquipo(paso, nombre);
}

export function alDelEquipo(actual: EstadoEntrada, ventana: "registrar" | "entrar", r: DelEquipo): Tras {
  if (!r.ok) return alFallarElEquipo(ventana, r.error);
  const nombre = ventana === "registrar" ? "terminarRegistro" : "terminarEntrada";
  return { estado: enEspera(actual), sigue: { nombre, respuesta: r.respuesta } };
}

export function alMirarEnlace(r: De<"mirarEnlace">): Tras {
  if (!r.ok) return alFallar("mirarEnlace", r.falla);
  if (r.estado === "sirve") return ver("primera");
  return r.estado === "no_sirve" ? noSirve() : alFallar("mirarEnlace", "ilegible");
}

export function alEmpezar(
  actual: EstadoEntrada,
  paso: "empezarRegistro" | "empezarEntrada",
  r: De<"empezarRegistro"> | De<"empezarEntrada">,
): Tras {
  if (!r.ok) return alFallar(paso, r.falla);
  if (r.estado === "no_sirve") return noSirve();
  if (r.estado !== "listo") return alFallar(paso, "ilegible");
  const nombre = paso === "empezarRegistro" ? "registrar" : "entrar";
  return { estado: conVentana(actual), sigue: { nombre, opciones: r.opciones } };
}

export function alTerminarRegistro(r: De<"terminarRegistro">): Tras {
  if (!r.ok) return alFallar("terminarRegistro", r.falla);
  switch (r.estado) {
    case "registrado":
      return ver("registrado");
    case "no_sirve":
      return noSirve();
    case "equipo_no_sirve":
      return { estado: { tipo: "equipo_no_sirve" } };
    case "fallo":
      return { ...ver("registro_fallido"), bloquea: true };
    default:
      return alFallar("terminarRegistro", "ilegible");
  }
}

export function alTerminarEntrada(r: De<"terminarEntrada">): Tras {
  if (!r.ok) return alFallar("terminarEntrada", r.falla);
  if (r.estado === "entro") return { estado: { tipo: "dentro" }, sigue: { nombre: "cliente" } };
  if (r.estado === "fallo") return { ...ver("entrada_fallida"), bloquea: true };
  return alFallar("terminarEntrada", "ilegible");
}

export function alElegirCliente(r: De<"elegirCliente">): Tras {
  if (!r.ok) return alFallar("cliente", r.falla);
  switch (r.estado) {
    case "elegido":
      return { estado: { tipo: "dentro" }, sigue: { nombre: "inicio" } };
    case "sin_cliente":
    case "varios_clientes":
      return ver(r.estado);
    case "sin_sesion":
      return { estado: { tipo: "sesion_cerrada", esperando: false } };
    case "no_se_pudo":
      return ver("no_responde");
    default:
      return alFallar("cliente", "ilegible");
  }
}

export function alSalir(r: De<"salir">): Tras {
  if (!r.ok) return alFallar("salir", r.falla);
  return r.estado === "fuera" ? ver("entrar") : alFallar("salir", "ilegible");
}

export function alAbrir(inicio: Inicio): Tras {
  if (inicio.pagina === "primera_vez") {
    return { estado: { tipo: "primera", esperando: true }, sigue: { nombre: "mirarEnlace" } };
  }
  switch (inicio.sesion) {
    case "ninguna":
      return ver("entrar");
    case "cerrada":
      return { estado: { tipo: "sesion_cerrada", motivo: "inactividad", esperando: false } };
    case "abierta_sin_cliente":
      return { estado: { tipo: "dentro" }, sigue: { nombre: "cliente" } };
    case "no_disponible":
      return ver("no_responde");
  }
}

export function alIr(destino: DestinoEntrada): EstadoEntrada {
  return destino === "celular_perdido" ? { tipo: destino } : { tipo: destino, esperando: false };
}

/** Qué hace «Intentar de nuevo». Una ventana o un envío vuelven a empezar: el reto pudo gastarse. */
export function reintentoDe(paso: Paso, estado: EstadoEntrada): Paso {
  // Con el registro incierto nunca se reenvía: solo queda entrar.
  if (estado.tipo === "registro_incierto") return { nombre: "empezarEntrada" };
  switch (paso.nombre) {
    case "registrar":
    case "terminarRegistro":
      return { nombre: "empezarRegistro" };
    case "entrar":
    case "terminarEntrada":
      return { nombre: "empezarEntrada" };
    default:
      return { nombre: paso.nombre };
  }
}

/** Qué opciones conviene tener listas: las del botón que abre la ventana del equipo. */
export function opcionesQuePide(estado: EstadoEntrada, reintento: Paso): Clase | null {
  if ("esperando" in estado && estado.esperando) return null;
  switch (estado.tipo) {
    case "primera":
    case "que_guarda":
    case "registro_fallido":
      return "registro";
    case "entrar":
    case "entrada_fallida":
    case "sesion_cerrada":
    case "ya_registrado":
    case "registro_incierto":
      return "entrada";
    case "no_responde":
    case "sin_conexion":
      if (reintento.nombre === "empezarRegistro") return "registro";
      return reintento.nombre === "empezarEntrada" ? "entrada" : null;
    default:
      return null;
  }
}
