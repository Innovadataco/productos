"use client";

/** Si una pantalla se cae. Next pide que el archivo esté aquí. */
import { GeistSans } from "geist/font/sans";
import { ErrorGeneral } from "@/pantallas/aviso/ErrorGeneral";

export default function ErrorDePantalla() {
  return (
    <div className={GeistSans.variable}>
      <ErrorGeneral />
    </div>
  );
}
