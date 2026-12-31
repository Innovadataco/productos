/** El registro con un enlace. El código va en el fragmento: aquí no llega. */
import { GeistSans } from "geist/font/sans";
import { headers } from "next/headers";
import { EntradaConectada } from "@/conexion/entrada/EntradaConectada";
import { equipoDe } from "@/conexion/entrada/equipo";

export const dynamic = "force-dynamic";

export default async function PrimeraVez() {
  const cabeceras = await headers();
  return (
    <div className={GeistSans.variable}>
      <EntradaConectada inicio={{ pagina: "primera_vez" }} equipo={equipoDe(cabeceras.get("user-agent"))} />
    </div>
  );
}
