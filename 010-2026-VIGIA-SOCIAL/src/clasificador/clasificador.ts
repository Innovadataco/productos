/**
 * Clasifica una mención con una sola llamada: limpia, reserva, pide, liquida y lee. Sin reintentos y sin registro.
 * Lo que no sale «clasificada» no lleva etiqueta alguna: quien guarda no puede contarlo como «baja» ni «sin_postura».
 */
import { esquemaDe, leerClasificacion } from "@/clasificador/esquema";
import type { Clasificacion, Contexto } from "@/clasificador/etiquetas";
import { armarDato, instruccionesDe, VERSION_INSTRUCCIONES } from "@/clasificador/instrucciones";
import { limpiarTexto, type Persona, type TextoLimpio } from "@/clasificador/limpiar";
import type { ListaTemas } from "@/clasificador/temas";
import { ErrorMostrable } from "@/errores";
import { esContador, type ContadorGasto } from "@/ia/contador";
import type { NanoUsd, Peticion, Proveedor } from "@/ia/contrato";
import { CODIGOS_REINTENTABLES, ErrorIa, type CodigoFallo } from "@/ia/fallos";

export interface Dependencias {
  readonly proveedor: Proveedor;
  readonly contador: ContadorGasto;
  readonly temas: ListaTemas;
  readonly persona: Persona;
  /** Reloj en milisegundos; por omisión, `performance.now`. */
  readonly ahora?: () => number;
}

export interface Mencion {
  readonly texto: string;
  readonly contexto?: Contexto;
}

export type MotivoDescarte = "cortada" | "fuera_de_esquema";
export type MotivoSinAnalizar = CodigoFallo | "SIN_TEXTO";

interface SinEtiquetas {
  readonly clasificacion?: never;
  readonly postura?: never;
  readonly gravedad?: never;
}

type Desenlace =
  | { readonly estado: "clasificada"; readonly clasificacion: Clasificacion; readonly costo: NanoUsd }
  | (SinEtiquetas &
      (
        | { readonly estado: "descartada"; readonly motivo: MotivoDescarte; readonly costo: NanoUsd }
        | { readonly estado: "sin_saldo" }
        | { readonly estado: "sin_analizar"; readonly motivo: MotivoSinAnalizar; readonly reintentable: boolean }
      ));

export type Resultado = Desenlace & {
  readonly versionInstrucciones: string;
  readonly modelo: string;
  readonly usuariosIniciales: readonly string[];
  readonly duracionMs: number;
};

export interface Clasificador {
  clasificar(mencion: Mencion, senal: AbortSignal): Promise<Resultado>;
}

type Fijo = Pick<Peticion, "sistema" | "esquema">;

const sinAnalizar = (motivo: MotivoSinAnalizar): Desenlace => ({
  estado: "sin_analizar",
  motivo,
  reintentable: (CODIGOS_REINTENTABLES as readonly string[]).includes(motivo),
});

/** Un error ajeno puede traer texto del tercero o del servidor: sale uno nuevo, sin nada del original. */
function codigoDelProveedor(error: unknown): CodigoFallo {
  if (error instanceof ErrorIa) return error.codigo;
  throw new ErrorIa("RESPUESTA_INVALIDA");
}

function armarPeticion(fijo: Fijo, limpio: TextoLimpio, contexto: Contexto | undefined, persona: Persona): Peticion {
  const previo = contexto && limpiarTexto(contexto.texto, persona).texto;
  const dato = armarDato({
    texto: limpio.texto,
    mencionanALaPersona: limpio.mencionaALaPersona,
    ...(contexto && previo ? { contexto: { tipo: contexto.tipo, autor: contexto.autor, texto: previo } } : {}),
  });
  return Object.freeze({ ...fijo, dato });
}

/** Los fallos del contador no se atrapan: sin cuentas claras no se sigue. Si `pedir` falla, la reserva queda cobrada. */
async function llamar(
  { proveedor, contador, temas }: Dependencias,
  peticion: Peticion,
  senal: AbortSignal,
): Promise<Desenlace> {
  let maximo: NanoUsd;
  try {
    maximo = proveedor.costoMaximo(peticion);
  } catch (error) {
    return sinAnalizar(codigoDelProveedor(error));
  }
  const reserva = await contador.reservar(maximo);
  if (!reserva.ok) return { estado: "sin_saldo" };
  let salida: Awaited<ReturnType<Proveedor["pedir"]>>;
  try {
    salida = await proveedor.pedir(peticion, senal);
  } catch (error) {
    return sinAnalizar(codigoDelProveedor(error));
  }
  const { respuesta, medida } = salida;
  await contador.liquidar(reserva.id, medida);
  if (!respuesta.terminada) return { estado: "descartada", motivo: "cortada", costo: medida.costo };
  const clasificacion = leerClasificacion(respuesta.texto, temas);
  if (!clasificacion) return { estado: "descartada", motivo: "fuera_de_esquema", costo: medida.costo };
  return { estado: "clasificada", clasificacion, costo: medida.costo };
}

export function crearClasificador(dependencias: Dependencias): Clasificador {
  const { proveedor, contador, temas, persona, ahora = () => performance.now() } = dependencias;
  if (!esContador(contador)) throw new ErrorMostrable("El clasificador necesita un contador de gasto.");
  const fijo: Fijo = Object.freeze({
    sistema: instruccionesDe(temas),
    esquema: Object.freeze({ ...esquemaDe(temas) }),
  });

  return Object.freeze({
    async clasificar({ texto, contexto }: Mencion, senal: AbortSignal): Promise<Resultado> {
      const inicio = ahora();
      const limpio = limpiarTexto(texto, persona);
      const desenlace =
        limpio.texto === ""
          ? sinAnalizar("SIN_TEXTO")
          : await llamar(dependencias, armarPeticion(fijo, limpio, contexto, persona), senal);
      return Object.freeze({
        ...desenlace,
        versionInstrucciones: VERSION_INSTRUCCIONES,
        modelo: proveedor.modelo,
        usuariosIniciales: limpio.usuariosIniciales,
        duracionMs: Math.max(0, Math.round(ahora() - inicio)),
      });
    },
  });
}
