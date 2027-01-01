/** Errores del cifrado. El mensaje nunca trae la clave, el texto en claro, el sobre ni la causa de Node. */
export class ErrorCifrado extends Error {
  constructor(mensaje: string) {
    super(mensaje);
    this.name = "ErrorCifrado";
  }
}

/** Falta en el llavero la clave que el sobre pide: es de configuración, y el sobre puede estar bien. */
export class ErrorClaveMaestraAusente extends ErrorCifrado {
  constructor(mensaje: string) {
    super(mensaje);
    this.name = "ErrorClaveMaestraAusente";
  }
}
