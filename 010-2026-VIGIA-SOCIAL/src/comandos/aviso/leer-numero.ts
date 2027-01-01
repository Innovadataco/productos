/**
 * El número no va en los argumentos: quedaría en el historial y en la lista de procesos. Llega por la entrada estándar
 * o, en una terminal, se pregunta sin mostrar lo escrito.
 */
import { createInterface } from "node:readline";
import { Writable } from "node:stream";
import { text } from "node:stream/consumers";

type Entrada = NodeJS.ReadableStream & { readonly isTTY?: boolean };

const PREGUNTA = "Número (no se muestra): ";

function preguntarSinEco(entrada: Entrada, salida: NodeJS.WritableStream): Promise<string> {
  // Lo que readline «escribe» al teclear cae aquí.
  const mudo = new Writable({ write: (_parte, _codificacion, listo) => listo() });
  const interfaz = createInterface({ input: entrada, output: mudo, terminal: true });
  salida.write(PREGUNTA);
  return new Promise((resolver) => {
    let escrito = "";
    // Cerrar sin contestar (fin de la entrada, Ctrl-C) no deja el comando esperando.
    interfaz.once("close", () => {
      salida.write("\n");
      resolver(escrito);
    });
    interfaz.question("", (linea) => {
      escrito = linea;
      interfaz.close();
    });
  });
}

export async function leerNumero(
  entrada: Entrada = process.stdin,
  salida: NodeJS.WritableStream = process.stderr,
): Promise<string> {
  if (entrada.isTTY) return preguntarSinEco(entrada, salida);
  return (await text(entrada)).replace(/\r?\n$/, "");
}
