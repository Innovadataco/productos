/**
 * Vitrina de la pantalla «Ahora»: /vitrina?estado=<escenario>. Solo existe con VIGIA_VITRINA=1 (next.config.ts).
 * Todo lo que muestra es inventado.
 */
import { GeistSans } from "geist/font/sans";
import { elegirEscenario } from "./escenario";
import { VitrinaAhora } from "./VitrinaAhora";

interface PropsPagina {
  readonly searchParams: Promise<{ readonly estado?: string | string[] }>;
}

export default async function Vitrina({ searchParams }: PropsPagina) {
  const nombre = elegirEscenario((await searchParams).estado);
  return (
    <div className={GeistSans.variable}>
      <VitrinaAhora key={nombre} inicial={nombre} />
    </div>
  );
}
