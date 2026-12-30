import type { Metadata } from "next";
import type { ReactNode } from "react";

export const metadata: Metadata = {
  title: "Vigía Social",
  robots: { index: false, follow: false },
  // Icono vacío: evita que el navegador pida /favicon.ico.
  icons: { icon: "data:," },
};

export default function RootLayout({ children }: { readonly children: ReactNode }) {
  return (
    <html lang="es-CO">
      <body>{children}</body>
    </html>
  );
}
