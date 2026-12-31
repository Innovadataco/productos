"use client";

/** Si se cae hasta el armazón de la app, reemplaza el documento entero: por eso trae su propio `html`. */
import { GeistSans } from "geist/font/sans";
import { ErrorGeneral } from "@/pantallas/aviso/ErrorGeneral";

export default function ErrorDelArmazon() {
  return (
    <html lang="es-CO">
      <head>
        <title>Vigía Social</title>
        <meta name="robots" content="noindex, nofollow" />
      </head>
      <body className={GeistSans.variable}>
        <ErrorGeneral />
      </body>
    </html>
  );
}
