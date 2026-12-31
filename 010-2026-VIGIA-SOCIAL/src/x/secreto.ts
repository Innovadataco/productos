/** Envuelve un token o un código para que no salga por JSON, plantillas, `inspect` ni el registro. */
import { ErrorXConfiguracion } from "./errores";

const OCULTO = "[secreto]";

export class Secreto {
  // Campo privado de verdad: no lo ven `Object.keys`, JSON ni `inspect`.
  readonly #valor: string;

  constructor(valor: string) {
    if (typeof valor !== "string" || valor === "") throw new ErrorXConfiguracion();
    this.#valor = valor;
  }

  revelar(): string {
    return this.#valor;
  }

  toJSON(): string {
    return OCULTO;
  }

  toString(): string {
    return OCULTO;
  }

  [Symbol.for("nodejs.util.inspect.custom")](): string {
    return OCULTO;
  }
}
