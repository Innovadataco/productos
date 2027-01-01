/**
 * Lo único de esta carpeta que importa el navegador: rutas, estados, motivos y avisos. Sin textos de pantalla.
 * No importa nada del servidor.
 */
export const RUTA_CONEXION_X = "/conectar-x";
export const PAGINA_APPS_X = "https://x.com/settings/connected_apps";

/** Lista cerrada: la columna `motivo` de la base admite estos y ninguno más. */
export const MOTIVOS_X = Object.freeze([
  "codigo_rechazado",
  "x_no_disponible",
  "configuracion",
  "permisos",
  "canje_incompleto",
  "canje_incierto",
  "sin_saldo",
  "sin_configurar",
  "no_se_supo_la_cuenta",
  "cuenta_distinta",
  "sin_respuesta",
  "pedido",
  "rechazada",
  "renovacion_incierta",
  "renovacion_incompleta",
  "caducada",
  "baja",
] as const);
export type MotivoX = (typeof MOTIVOS_X)[number];

export type CuerpoEmpezarX =
  | { estado: "listo"; url: string }
  | { estado: "ya_conectada" }
  | { estado: "por_confirmar" }
  | { estado: "comprobando" }
  | { estado: "sin_configurar" }
  | { estado: "demasiados" }
  | { estado: "sin_sesion" };
export type PedidoSobreConexion = { id: string };
export type CuerpoConfirmarX = { estado: "conectada" } | { estado: "no_vale" } | { estado: "sin_sesion" };
export type CuerpoRetirarX = { estado: "retirando" } | { estado: "no_vale" } | { estado: "sin_sesion" };

export type CuentaMostrada = { usuario: string; nombre: string };
/**
 * `revisarEnX` es del cliente desde su última conexión confirmada. `conectada` no lo lleva: quien quitara la app
 * en X después de reconectar podría tumbar la conexión nueva.
 */
export type ConexionMostradaX =
  | { situacion: "sin_conectar" }
  | { situacion: "comprobando"; id: string; puedeRechazar: boolean; revisarEnX: boolean }
  | {
      situacion: "por_confirmar";
      id: string;
      cuenta: CuentaMostrada;
      venceEn: string;
      puedeConfirmar: boolean;
      revisarEnX: boolean;
    }
  | { situacion: "conectada"; id: string; cuenta: CuentaMostrada; desde: string }
  | { situacion: "retirando"; motivo: MotivoX; revisarEnX: boolean }
  | { situacion: "desconectada"; motivo: MotivoX; revisarEnX: boolean };
export type CuerpoEstadoX = { estado: "conexion"; conexion: ConexionMostradaX } | { estado: "sin_sesion" };
export type CuerpoDeX = CuerpoEmpezarX | CuerpoConfirmarX | CuerpoRetirarX | CuerpoEstadoX;
/** Lista cerrada de lo que el retorno pone en `?aviso=`. */
export const AVISOS_RETORNO = Object.freeze(["denegada", "no_vale", "sin_sesion", "ocupada", "fallo"] as const);
export type AvisoRetorno = (typeof AVISOS_RETORNO)[number];
