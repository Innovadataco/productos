/**
 * Errores del conector con X. El mensaje es propio y fijo: nunca un token, un código, un cuerpo de X ni
 * `cause`, porque estos errores terminan en registros y en textos que alguien lee.
 */
import { ErrorMostrable } from "@/errores";

export class ErrorX extends ErrorMostrable {
  constructor(mensaje: string) {
    super(mensaje);
    this.name = new.target.name;
  }
}

export type MotivoRechazo = "denegada" | "estado_ajeno" | "retorno_invalido" | "codigo_rechazado";

export class ErrorXAutorizacionRechazada extends ErrorX {
  constructor(readonly motivo: MotivoRechazo) {
    super("La autorización en X no se completó; hay que empezar de nuevo.");
  }
}

export class ErrorXPermisosIndebidos extends ErrorX {
  constructor(readonly retirados: boolean) {
    super(
      retirados
        ? "X entregó permisos distintos de los de lectura; se rechazaron y X confirmó el retiro."
        : "X entregó permisos distintos de los de lectura y no consta su retiro.",
    );
  }
}

export class ErrorXCanjeIncompleto extends ErrorX {
  constructor(readonly retirados: boolean) {
    super(
      retirados
        ? "X respondió el canje incompleto; X confirmó el retiro de lo recibido."
        : "X respondió el canje incompleto y no consta que se haya retirado la autorización.",
    );
  }
}

export class ErrorXRenovacionIncompleta extends ErrorX {
  constructor(readonly retirados: boolean) {
    super(
      retirados
        ? "X respondió la renovación incompleta; X confirmó el retiro de lo recibido y hay que volver a autorizar."
        : "X respondió la renovación incompleta y no consta que se haya retirado lo recibido; hay que volver a autorizar.",
    );
  }
}

export class ErrorXResultadoIncierto extends ErrorX {
  constructor(readonly operacion: "canje" | "renovacion") {
    super("No se sabe si X completó la operación; no se repite y hay que volver a autorizar.");
  }
}

export class ErrorXAutorizacionCaducada extends ErrorX {
  constructor() {
    super("X ya no acepta la autorización; hay que volver a autorizar.");
  }
}

export class ErrorXConfiguracion extends ErrorX {
  constructor() {
    super("La configuración de la conexión con X no es válida.");
  }
}

export class ErrorXTokenNoAceptado extends ErrorX {
  constructor() {
    super("X no aceptó el token de acceso; hay que renovarlo.");
  }
}

export class ErrorXSinPermiso extends ErrorX {
  constructor() {
    super("X no permite esta lectura con los permisos concedidos.");
  }
}

export class ErrorXSinSaldo extends ErrorX {
  constructor() {
    super("No hay saldo para esta lectura; no se envió.");
  }
}

export class ErrorXSinCreditos extends ErrorX {
  constructor() {
    super("La cuenta de X de la aplicación no tiene créditos o llegó a su tope de uso.");
  }
}

export class ErrorXLimite extends ErrorX {
  constructor(readonly volverEn: Date) {
    super("Se llegó al límite de llamadas de X; hay que volver más tarde.");
  }
}

export class ErrorXPeticionRechazada extends ErrorX {
  constructor(readonly estado: number) {
    super("X rechazó la petición.");
  }
}

export class ErrorXNoDisponible extends ErrorX {
  constructor() {
    super("X no está disponible en este momento.");
  }
}

export class ErrorXCancelado extends ErrorX {
  constructor() {
    super("La lectura de X se canceló.");
  }
}

export class ErrorXRespuestaInvalida extends ErrorX {
  constructor() {
    super("X respondió algo que no se puede leer.");
  }
}

export class ErrorXPaginacionRepetida extends ErrorX {
  constructor() {
    super("X repitió una página; la lectura se detuvo.");
  }
}
