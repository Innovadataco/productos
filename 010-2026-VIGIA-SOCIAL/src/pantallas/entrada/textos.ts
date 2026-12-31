/** Textos literales de las pantallas de entrada. Los que cambian entre celular y computador son funciones. */
import type { Equipo } from "./contrato";

const segun =
  (celular: string, computador: string) =>
  (equipo: Equipo): string =>
    equipo === "computador" ? computador : celular;

export const BOTONES = {
  registrar: segun("Registrar este celular", "Registrar este equipo"),
  queGuarda: "¿Qué guarda Vigía?",
  volver: "Volver",
  continuar: "Entrar",
  reintentar: "Intentar de nuevo",
  yaRegistrado: segun("Ya tengo este celular registrado", "Ya tengo este equipo registrado"),
  entrar: segun("Entrar con mi cara o huella", "Entrar con este equipo"),
  // Quien perdió el celular puede estar en su computador: estos dos no cambian.
  perdi: "Perdí mi celular",
  perdiOCambie: "Perdí o cambié de celular",
  probar: "Probar otra vez",
  salir: "Salir",
} as const;

export const PRIMERA = {
  titulo: "Hola. Soy Vigía. Cuido lo que dicen de usted.",
  texto: segun(
    "Para entrar solo necesita su cara o su huella. Sin claves.",
    "Para entrar solo necesita su cara, su huella o la contraseña de este equipo.",
  ),
} as const;

export const QUE_GUARDA = {
  titulo: segun("Su cara y su huella no salen de su celular.", "Su cara y su huella no salen de su equipo."),
  // Sin prometer que la llave no sale del aparato: suele copiarse a la cuenta de Apple o Google.
  texto: "Vigía guarda una llave para abrirle. No recibe ninguna foto ni huella.",
} as const;

export const REGISTRADO = {
  titulo: segun("Listo. Este celular ya abre Vigía.", "Listo. Este equipo ya abre Vigía."),
  texto: "Registre otro equipo por si pierde este. Pídale a IDC el enlace.",
} as const;

export const REGISTRO_FALLIDO = {
  titulo: segun("No se registró el celular.", "No se registró el equipo."),
  texto: "No pasó nada. Puede intentarlo de nuevo con el mismo enlace.",
} as const;

export const ENLACE_NO_SIRVE = {
  titulo: "Este enlace ya no sirve.",
  texto: "Dura 30 minutos y se usa una sola vez. Pídale a IDC uno nuevo.",
} as const;

export const ENTRAR = { titulo: "Soy Vigía. Cuido lo que dicen de usted." } as const;

export const ENTRADA_FALLIDA = {
  titulo: "No pude confirmar que es usted.",
  texto: segun(
    "Intente otra vez. Su celular también le deja usar el PIN.",
    "Intente otra vez. Su equipo también le deja usar el PIN o su contraseña.",
  ),
} as const;

export const CELULAR_PERDIDO = {
  titulo: "Llame a IDC. Lo resolvemos con usted.",
  texto: "Confirmamos que es usted, le quitamos la entrada al celular perdido y le enviamos un enlace para el nuevo.",
} as const;

export const SESION_CERRADA = {
  titulo: "Cerré la sesión por seguridad.",
  inactividad: "Pasaron 30 minutos sin uso.",
  leyendo: "Pasaron 30 minutos sin uso. Vigía sigue leyendo.",
  sinMotivo: "Entre otra vez para seguir.",
} as const;

export const EQUIPO_NO_SIRVE = {
  titulo: segun("Este celular no puede guardar su llave.", "Este equipo no puede guardar su llave."),
  texto:
    "Actualícelo o abra el enlace en otro equipo. Mientras no se registre, el enlace sigue sirviendo hasta que venza.",
} as const;

export const SIN_CONEXION = {
  titulo: "No tengo conexión.",
  texto: "Revise su internet. Nada se perdió.",
} as const;

export const DENTRO = { titulo: "Es usted. Un momento." } as const;

/** Provisional. Desde aquí no se puede volver a leer el enlace: el botón lleva a entrar. */
export const ENLACE_SIN_CODIGO = { titulo: "Abra otra vez el enlace que le envió IDC." } as const;

export const NO_RESPONDE = {
  titulo: "Vigía no responde en este momento.",
  texto: "Espere un minuto y pruebe otra vez. Nada se perdió.",
} as const;

export const YA_REGISTRADO = {
  titulo: segun("Este celular ya está registrado.", "Este equipo ya está registrado."),
  texto: "Entre con él. El enlace le sirve para registrar otro.",
} as const;

export const SIN_CLIENTE = {
  titulo: "Su cuenta todavía no tiene acceso.",
  texto: "Llame a IDC. Lo resolvemos con usted.",
} as const;

export const VARIOS_CLIENTES = {
  titulo: "Su cuenta tiene varios clientes.",
  texto: "Aquí todavía no se puede elegir uno. Llame a IDC.",
} as const;

export const REGISTRO_INCIERTO = {
  titulo: NO_RESPONDE.titulo,
  texto: segun(
    "No sé si este celular quedó registrado. Espere un minuto y pruebe a entrar. Si no puede, abra otra vez el enlace.",
    "No sé si este equipo quedó registrado. Espere un minuto y pruebe a entrar. Si no puede, abra otra vez el enlace.",
  ),
} as const;

/** No se ve: lo oye quien usa lector de pantalla mientras el sistema muestra su ventana. */
export const ESPERANDO_EQUIPO = "Esperando a su equipo.";

/** Mientras llegan las opciones para abrir la ventana del equipo. Se ven y se anuncian. */
export const PREPARACION = {
  lenta: "Un momento, estoy preparando la entrada.",
  fallo: "No pude prepararme. Toque el botón para intentar de nuevo.",
  lista: "Ya está listo. Toque el botón.",
} as const;
