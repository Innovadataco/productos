/** Un fallo previsto, con un mensaje propio que se puede mostrar tal cual: sin datos de fuera ni claves. */
export class ErrorMostrable extends Error {
  constructor(mensaje: string) {
    super(mensaje);
    this.name = "ErrorMostrable";
  }
}
