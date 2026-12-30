import { ErrorMostrable } from "@/errores";

/** Un fallo previsto de un comando: su mensaje se puede mostrar tal cual (sin datos ni claves). */
export class ErrorComando extends ErrorMostrable {
  constructor(mensaje: string) {
    super(mensaje);
    this.name = "ErrorComando";
  }
}
