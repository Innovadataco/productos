/**
 * Clasifica una mención con una sola llamada: limpia, reserva, pide, liquida y lee. Sin reintentos y sin registro.
 * Lo que no sale «clasificada» no lleva etiqueta alguna: quien guarda no puede contarlo como «baja» ni «sin_postura».
 */
import { esquemaDe, leerClasificacion } from "@/clasificador/esquema";
import type { Clasificacion, Contexto } from "@/clasificador/etiquetas";
import { armarDato, instruccionesDe, VERSION_INSTRUCCIONES } from "@/clasificador/instrucciones";
import { limpiarTexto, type Persona, type TextoLimpio } from "@/clasificador/limpiar";
import { esListaTemas, type ListaTemas } from "@/clasificador/temas";
import { ErrorMostrable } from "@/errores";
import { esContador, type ContadorGasto } from "@/ia/contador";
import type { NanoUsd, Peticion, Proveedor } from "@/ia/contrato";
import { ErrorIa, type CodigoFallo } from "@/ia/fallos";

export interface Dependencias {
  readonly proveedor: Proveedor;
  readonly contador: ContadorGasto;
  readonly temas: ListaTemas;
  readonly persona: Persona;
  /** Reloj en milisegundos; por omisión, `performance.now`. */
  readonly ahora?: () => number;
}

export interface Mencion {
  /**
   * El texto ORIGINAL, sin quitarle nada antes. La lectura entrega también una versión sin los «@usuario» iniciales:
   * con esa se pierde de quién se habla, así que aquí va la original.
   */
  readonly texto: string;
  readonly contexto?: Contexto;
}

export type MotivoDescarte = "cortada" | "fuera_de_esquema";
export type MotivoSinAnalizar = CodigoFallo | "SIN_TEXTO";
/** Qué hacer con lo que quedó sin analizar; «revisar» es que lo vea una persona. */
export type Siguiente = "reintentar" | "revisar" | "ninguno";

/** Por el tipo, un código nuevo no compila hasta que aquí se diga qué hacer con él. */
const SIGUIENTE: Readonly<Record<MotivoSinAnalizar, Siguiente>> = Object.freeze({
  TIEMPO_AGOTADO: "reintentar",
  SIN_CONEXION: "reintentar",
  ERROR_DEL_SERVIDOR: "reintentar",
  SIN_TEXTO: "ninguno",
  CANCELADA: "ninguno",
  PETICION_MUY_LARGA: "revisar",
  DIRECCION_NO_PERMITIDA: "revisar",
  CONFIG_INVALIDA: "revisar",
  PROXY_NO_PERMITIDO: "revisar",
  MODELO_NO_ENCONTRADO: "revisar",
  PEDIDO_RECHAZADO: "revisar",
  RESPUESTA_INVALIDA: "revisar",
  RESPUESTA_DEMASIADO_GRANDE: "revisar",
  MONTO_INVALIDO: "revisar",
  RESERVA_DESCONOCIDA: "revisar",
});

/** Tope de entrada antes de normalizar nada: limpiar cuesta, y esto ya no cabe en el modelo. */
const LARGO_MAXIMO = 25_000;
const SOLO_MARCAS = /\[(?:persona|cuenta|enlace)\]|[\s.,;:…]/g;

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
        | { readonly estado: "sin_analizar"; readonly motivo: MotivoSinAnalizar; readonly siguiente: Siguiente }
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
  siguiente: SIGUIENTE[motivo],
});

/** Un error ajeno puede traer texto del tercero o del servidor: sale uno nuevo, sin nada del original. */
function codigoDelProveedor(error: unknown): CodigoFallo {
  if (error instanceof ErrorIa) return error.codigo;
  throw new ErrorIa("RESPUESTA_INVALIDA");
}

/** Nada que opinar: solo quedan marcas y puntuación. Un emoji sí dice algo. */
const sinContenido = (limpio: string) => limpio.replace(SOLO_MARCAS, "") === "";

function armarPeticion(fijo: Fijo, limpio: TextoLimpio, contexto: Contexto | undefined, previo: string): Peticion {
  const dato = armarDato({
    texto: limpio.texto,
    mencionanALaPersona: limpio.mencionaALaPersona,
    ...(contexto && previo ? { contexto: { tipo: contexto.tipo, autor: contexto.autor, texto: previo } } : {}),
  });
  return Object.freeze({ ...fijo, dato });
}

/**
 * Los fallos del contador no se atrapan: sin cuentas claras no se sigue. Una llamada que falla se liquida con el máximo
 * reservado, que sigue cobrado entero, y con su duración medida aquí, para que el tiempo conste.
 */
async function llamar(
  { proveedor, contador, temas }: Dependencias,
  peticion: Peticion,
  senal: AbortSignal,
  ahora: () => number,
): Promise<Desenlace> {
  let maximo: NanoUsd;
  try {
    maximo = proveedor.costoMaximo(peticion);
  } catch (error) {
    return sinAnalizar(codigoDelProveedor(error));
  }
  // Ya cancelada: reservar cobraría y anotaría una llamada que no va a salir.
  if (senal.aborted) return sinAnalizar("CANCELADA");
  const reserva = await contador.reservar(maximo);
  if (!reserva.ok) return { estado: "sin_saldo" };
  const antes = ahora();
  let salida: Awaited<ReturnType<Proveedor["pedir"]>>;
  try {
    salida = await proveedor.pedir(peticion, senal);
  } catch (error) {
    await contador.liquidar(reserva.id, { costo: maximo, duracionMs: transcurrido(ahora, antes) });
    return sinAnalizar(codigoDelProveedor(error));
  }
  const { respuesta, medida } = salida;
  await contador.liquidar(reserva.id, medida);
  if (!respuesta.terminada) return { estado: "descartada", motivo: "cortada", costo: medida.costo };
  const clasificacion = leerClasificacion(respuesta.texto, temas);
  if (!clasificacion) return { estado: "descartada", motivo: "fuera_de_esquema", costo: medida.costo };
  return { estado: "clasificada", clasificacion, costo: medida.costo };
}

const transcurrido = (ahora: () => number, desde: number) => Math.max(0, Math.round(ahora() - desde));

const SIN_LIMPIAR: TextoLimpio = Object.freeze({
  texto: "",
  usuariosIniciales: Object.freeze([]),
  mencionaALaPersona: false,
});

export function crearClasificador(dependencias: Dependencias): Clasificador {
  const { proveedor, contador, temas, persona, ahora = () => performance.now() } = dependencias;
  if (!esContador(contador)) throw new ErrorMostrable("El clasificador necesita un contador de gasto.");
  if (!esListaTemas(temas)) throw new ErrorMostrable("Los temas del clasificador salen de crearTemas.");
  const fijo: Fijo = Object.freeze({
    sistema: instruccionesDe(temas),
    esquema: Object.freeze({ ...esquemaDe(temas) }),
  });

  return Object.freeze({
    async clasificar({ texto, contexto }: Mencion, senal: AbortSignal): Promise<Resultado> {
      const inicio = ahora();
      const cabe = texto.length <= LARGO_MAXIMO && (contexto?.texto.length ?? 0) <= LARGO_MAXIMO;
      const limpio = cabe ? limpiarTexto(texto, persona) : SIN_LIMPIAR;
      const limpiado = cabe && contexto ? limpiarTexto(contexto.texto, persona).texto : "";
      const previo = sinContenido(limpiado) ? "" : limpiado;
      let desenlace: Desenlace;
      if (!cabe) desenlace = sinAnalizar("PETICION_MUY_LARGA");
      else if (limpio.texto === "" || (sinContenido(limpio.texto) && !previo)) desenlace = sinAnalizar("SIN_TEXTO");
      else desenlace = await llamar(dependencias, armarPeticion(fijo, limpio, contexto, previo), senal, ahora);
      return Object.freeze({
        ...desenlace,
        versionInstrucciones: VERSION_INSTRUCCIONES,
        modelo: proveedor.modelo,
        usuariosIniciales: limpio.usuariosIniciales,
        duracionMs: transcurrido(ahora, inicio),
      });
    },
  });
}
