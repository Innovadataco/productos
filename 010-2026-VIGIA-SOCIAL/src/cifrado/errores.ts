/** Errores del cifrado. El mensaje nunca trae la clave, el texto en claro, el sobre ni la causa de Node. */
export class ErrorCifrado extends Error {
  constructor(mensaje: string) {
    super(mensaje);
    this.name = "ErrorCifrado";
  }
}
