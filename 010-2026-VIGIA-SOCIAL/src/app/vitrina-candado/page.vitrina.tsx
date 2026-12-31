/**
 * Página centinela de la vitrina (E1-PR0). Existe solo si el build se hace con VIGIA_VITRINA=1 (extensión `.vitrina.tsx`,
 * next.config.ts). Le da a scripts/comprobar-vitrina.mjs algo que encontrar: sin ella, el candado del build normal
 * pasaría aunque la señal quedara siempre encendida. No muestra datos.
 */
export default function CentinelaDeVitrina() {
  return (
    <main>
      <h1>Vitrina: centinela</h1>
    </main>
  );
}
