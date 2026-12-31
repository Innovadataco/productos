/**
 * Qué publicación se guarda y cómo. De terceros se guarda lo menos posible: lo que de ellos hay en una
 * publicación propia va aparte y vence, y una republicación propia no lleva su texto.
 */
import type { PublicacionX } from "@/x/esquema";
import type { AjustesLectura, FilaPublicacion, Filtrada, Fuente, RegistroTerceros } from "./tipos";
import { huellaVenceEn, inicioDeVentana, venceEn } from "./ventana";

export interface ContextoFiltro {
  readonly fuente: Fuente;
  /** Id en X de la cuenta propia. */
  readonly cuentaId: string;
  readonly ahora: Date;
  /** Si ya se había leído, cuándo fue la primera vez. */
  readonly primeraLecturaEn: Date | null;
  readonly ajustes: AjustesLectura;
}

// Así marca X una republicación en su texto; vale aunque las referencias no lo digan.
const REPUBLICADA = /^RT @[A-Za-z0-9_]{1,15}:/;

function comunes(p: PublicacionX) {
  return { xId: p.id, tipo: p.tipo, creadaEn: p.creadaEn };
}

function mencion(p: PublicacionX, vence: Date): FilaPublicacion {
  return {
    ...comunes(p),
    origen: "mencion",
    autorXId: p.autorId,
    conversacionXId: p.conversacionId,
    respondeAXId: p.respondeA,
    venceEn: vence,
    texto: p.texto,
  };
}

/**
 * Solo consta que la conversación es propia si la empieza esta misma publicación. A quién responde no dice de
 * quién es: ambos casos se tratan como de tercero.
 */
function propia(p: PublicacionX, vence: Date): { fila: FilaPublicacion; terceros: RegistroTerceros | null } {
  const empezadaAqui = p.conversacionId === p.id;
  const ajena = empezadaAqui ? null : p.conversacionId;
  const republicada = p.tipo === "republicacion" || REPUBLICADA.test(p.texto);
  // En una respuesta, los @usuarios del comienzo los antepone X y son de otros.
  const dicho = p.tipo === "respuesta" ? p.textoSinDestinatarios : p.texto;
  const fila: FilaPublicacion = {
    ...comunes(p),
    origen: "propia",
    autorXId: null,
    conversacionXId: empezadaAqui ? p.conversacionId : null,
    respondeAXId: null,
    venceEn: null,
    tipo: republicada ? "republicacion" : p.tipo,
    // El texto de una republicación es de otro, y lo propio no vence.
    texto: republicada ? null : dicho,
  };
  if (ajena === null && p.respondeA === null) return { fila, terceros: null };
  return { fila, terceros: { xId: p.id, respondeAXId: p.respondeA, conversacionXId: ajena, venceEn: vence } };
}

export function filtrarPublicacion(p: PublicacionX, c: ContextoFiltro): Filtrada {
  const { fuente, cuentaId, ahora, ajustes } = c;
  const esPropia = p.autorId === cuentaId;
  if (fuente === "menciones" && esPropia) return { guardar: false, motivo: "mencion_propia" };
  // Entre las propias, otro autor no debe quedar como propio: no vencería.
  if (fuente === "propias" && !esPropia) return { guardar: false, motivo: "autor_ajeno" };
  // Segunda barrera: a X ya se le pide desde esa fecha.
  if (fuente === "menciones" && p.creadaEn < inicioDeVentana(ahora, ajustes)) {
    return { guardar: false, motivo: "fuera_de_ventana" };
  }
  const vence = venceEn(c.primeraLecturaEn ?? ahora, ajustes);
  const { fila, terceros } = fuente === "propias" ? propia(p, vence) : { fila: mencion(p, vence), terceros: null };
  const huella = fila.venceEn && huellaVenceEn(p.creadaEn, fila.venceEn, ajustes);
  return { guardar: true, fila, terceros, huellaVenceEn: huella };
}
