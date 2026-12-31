import { describe, expect, it } from "vitest";
import { ErrorMostrable } from "@/errores";
import { CODIGOS_FALLO, CODIGOS_REINTENTABLES, ErrorIa, type CodigoFallo } from "@/ia/fallos";

describe("fallos del modelo", () => {
  it("la lista de códigos es cerrada y está congelada", () => {
    expect([...CODIGOS_FALLO]).toEqual([
      "DIRECCION_NO_PERMITIDA", "CONFIG_INVALIDA", "PETICION_MUY_LARGA", "TIEMPO_AGOTADO", "CANCELADA",
      "SIN_CONEXION", "MODELO_NO_ENCONTRADO", "PEDIDO_RECHAZADO", "ERROR_DEL_SERVIDOR", "RESPUESTA_INVALIDA",
      "RESPUESTA_DEMASIADO_GRANDE", "MONTO_INVALIDO", "RESERVA_DESCONOCIDA",
      "PROXY_NO_PERMITIDO",
    ]);
    expect(Object.isFrozen(CODIGOS_FALLO)).toBe(true);
  });

  it("solo se reintentan con el mismo pedido los fallos pasajeros", () => {
    expect([...CODIGOS_REINTENTABLES]).toEqual(["TIEMPO_AGOTADO", "SIN_CONEXION", "ERROR_DEL_SERVIDOR"]);
    expect(Object.isFrozen(CODIGOS_REINTENTABLES)).toBe(true);
  });

  it("el error lleva su código, un mensaje propio y ninguna causa", () => {
    const error = new ErrorIa("TIEMPO_AGOTADO");
    expect(error).toBeInstanceOf(ErrorMostrable);
    expect([error.name, error.codigo, error.message]).toEqual(["ErrorIa", "TIEMPO_AGOTADO", "Fallo del modelo: TIEMPO_AGOTADO."]);
    expect(error.cause).toBeUndefined();
  });

  it("puede nombrar la variable de configuración", () => {
    expect(new ErrorIa("CONFIG_INVALIDA", "VIGIA_IA_MODELO").message).toBe(
      "Fallo del modelo: CONFIG_INVALIDA (VIGIA_IA_MODELO).",
    );
  });

  it("no repite un código ni una variable de fuera", () => {
    const error = new ErrorIa("dato de fuera" as CodigoFallo, "otro dato" as "VIGIA_IA_MODELO");
    expect(error.codigo).toBe("RESPUESTA_INVALIDA");
    expect(error.message).toBe("Fallo del modelo: RESPUESTA_INVALIDA.");
  });
});
