/** Vitrina de la esfera (solo con VIGIA_VITRINA=1): /vitrina/esfera?estado=calma|alerta|pensando. Sin datos. */
import { GeistSans } from "geist/font/sans";
import Link from "next/link";
import { Esfera } from "@/pantallas/esfera/Esfera";
import type { EstadoEsfera } from "@/pantallas/esfera/tipos";
import { ESTADOS_DE_VITRINA, estadoDeVitrina } from "./estado-de-vitrina";
import estilos from "./vitrina.module.css";

const TEXTOS: Readonly<Record<EstadoEsfera, { readonly dicho: string; readonly boton: string }>> = {
  calma: { dicho: "En calma", boton: "Calma" },
  alerta: { dicho: "En alerta", boton: "Alerta" },
  pensando: { dicho: "Pensando", boton: "Pensar" },
};

interface Props {
  readonly searchParams: Promise<{ readonly estado?: string | string[] }>;
}

export default async function VitrinaEsfera({ searchParams }: Props) {
  const estado = estadoDeVitrina((await searchParams).estado);
  return (
    <div className={`${GeistSans.variable} ${estilos.contenedor}`}>
      <Esfera estado={estado} />
      <main className={estilos.principal}>
        <h1>Esfera de Vigía</h1>
        <p role="status">{TEXTOS[estado].dicho}</p>
        <nav aria-label="Estados de la esfera" className={estilos.estados}>
          {ESTADOS_DE_VITRINA.map((opcion) => (
            <Link
              key={opcion}
              href={{ query: { estado: opcion } }}
              aria-current={opcion === estado ? "true" : undefined}
              className={estilos.boton}
            >
              {TEXTOS[opcion].boton}
            </Link>
          ))}
        </nav>
      </main>
    </div>
  );
}
