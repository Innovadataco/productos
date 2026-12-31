/**
 * La 404 propia. No dice qué dirección se buscó. El enlace es un `<a>`: se carga entero, con su propio nonce.
 */
import { GeistSans } from "geist/font/sans";
import { connection } from "next/server";
import estilos from "./not-found.module.css";

export default async function NoEncontrada() {
  // Se pinta por pedido: una página estática no puede llevar el nonce, y sus guiones quedarían bloqueados.
  await connection();
  return (
    <div className={GeistSans.variable}>
      <main className={estilos.pantalla}>
        <h1 className={estilos.titulo}>No encontré esa página.</h1>
        <a href="/" className={estilos.enlace}>
          Ir al inicio
        </a>
      </main>
    </div>
  );
}
