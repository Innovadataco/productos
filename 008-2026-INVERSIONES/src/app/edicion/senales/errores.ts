/** Errores al guardar una versión de umbrales de las señales del simulador: solo un código, nunca valores. */
export type CodigoErrorUmbralSenal = "UMBRAL_CAMBIO" | "AUTOR_INEXISTENTE";

export class ErrorUmbralSenal extends Error {
  override readonly name = "ErrorUmbralSenal";
  constructor(readonly codigo: CodigoErrorUmbralSenal) {
    super(codigo);
  }
}
