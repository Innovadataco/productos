/** Prueba 5: lo cifrado para un cliente no se abre con la llave ni a nombre de otro. Lista vacía = cumple. */
export interface Cifrado {
  cifrar(texto: string, clienteId: string, llave: Buffer): unknown;
  abrir(sobre: unknown, clienteId: string, llave: Buffer): string;
}

type ConLlave = { readonly id: string; readonly llave: Buffer };

function abre(intento: () => string): boolean {
  try {
    intento();
    return true;
  } catch {
    return false;
  }
}

export function problemasDeSeparacion(cifrado: Cifrado, a: ConLlave, b: ConLlave): string[] {
  const sobre = cifrado.cifrar("dato inventado de A", a.id, a.llave);
  if (cifrado.abrir(sobre, a.id, a.llave) !== "dato inventado de A") return ["el dueño no recupera su dato"];
  return [
    ...(a.llave.equals(b.llave) ? ["los dos clientes comparten llave"] : []),
    ...(abre(() => cifrado.abrir(sobre, a.id, b.llave)) ? ["el dato de uno abre con la llave del otro"] : []),
    ...(abre(() => cifrado.abrir(sobre, b.id, a.llave)) ? ["el dato de uno abre a nombre del otro"] : []),
  ];
}
