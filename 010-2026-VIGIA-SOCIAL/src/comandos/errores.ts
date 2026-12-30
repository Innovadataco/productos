/** Un fallo previsto de un comando: su mensaje se puede mostrar tal cual (sin datos ni claves). */
export class ErrorComando extends Error {
  constructor(mensaje: string) {
    super(mensaje);
    this.name = "ErrorComando";
  }
}
