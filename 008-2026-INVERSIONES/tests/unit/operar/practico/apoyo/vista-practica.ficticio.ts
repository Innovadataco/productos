// Una vista práctica INVENTADA y completa (especie FICTICIA-A, fechas de 2027, con el precio de trii Pro escrito), con el mismo formato que
// arma `aVistaPractica`, para las pruebas de la pantalla y de la forma. No es una prueba.
import type { VistaPractica } from "@/app/operar/practico/tipos";

export const VISTA_PRACTICA_FICTICIA: VistaPractica = {
  titular: "Vender 100 FICTICIA-A a $ 4.613,27",
  resumen: {
    titulo: "Resumen",
    lineas: [
      "Recibe $ 461.096,34",
      "Orden $ 461.327 − comisión $ 230,66 · comisión = 0,05 % de la orden",
      "Caja $ 37.911,47 → $ 499.007,81",
      "FICTICIA-A 1.237 → 1.137 acciones · pesa 21,13 % → 18,02 %",
    ],
    avisos: [],
    lineasAccion: ["Recibe $ 461.096,34", "Orden $ 461.327 − comisión $ 230,66 · comisión = 0,05 % de la orden", "FICTICIA-A 1.237 → 1.137 acciones"],
    avisosAccion: [],
  },
  datos: {
    titulo: "Datos al día",
    linea: "Precios al cierre del 25-mar-2027 (hace 2 días hábiles) · Caja: su saldo (no se guarda)",
    lineaAccion: "Precios al cierre del 25-mar-2027 (hace 2 días hábiles)",
    fuentes: {
      titulo: "Fuentes de los datos",
      lineas: [
        "Fuente yahoo · traído el 25-mar-2027 a las 17:05",
        "Precio de trii Pro escrito por usted a las 10:12 (no se guarda)",
        "Tarifa de Trii para venta · versión 3 · desde el 2-ene-2027",
        "Plan vigente desde el 2-ene-2027",
      ],
      lineasAccion: [
        "Fuente yahoo · traído el 25-mar-2027 a las 17:05",
        "Precio de trii Pro escrito por usted a las 10:12 (no se guarda)",
        "Tarifa de Trii para venta · versión 3 · desde el 2-ene-2027",
      ],
    },
  },
  suPlan: {
    titulo: "Su plan dice",
    lineas: ["Esta orden ($ 461.327) es menor que el mínimo por orden de su plan ($ 5.000.000). Su regla de portafolio dice: no actuar si el monto por orden es menor que $ 5.000.000."],
    alerta: true,
  },
  dondeMirar: {
    titulo: "Dónde mirar",
    items: [
      { nivel: "alta", importancia: "Importancia alta", frase: "El peso de «FICTICIA-A» en el portafolio baja de muy elevado a elevado" },
      { nivel: "media", importancia: "Importancia media", frase: "La probabilidad de quedar por debajo de lo aportado sube de intermedia a elevada" },
    ],
    mas: "y 1 más en Ver detalle",
    vacio: null,
  },
  riesgo: { titulo: "Riesgo del portafolio (volatilidad anual)", lineas: ["Disminuye: de 18,40 % a 17,90 %"] },
  limite: {
    titulo: "Su precio límite",
    lineas: [
      "+1,16 % frente al cierre del 25-mar-2027 ($ 4.560,5)",
      "+0,29 % frente al precio de trii Pro ($ 4.600)",
      "+11,89 % frente a su costo promedio ($ 4.122,88)",
    ],
  },
  sensibilidad: {
    titulo: "A otros precios, con su comisión real",
    encabezados: { precio: "Precio", comision: "Comisión", resultado: "Recibe" },
    filas: [
      { etiqueta: "−2 %", esLimite: false, superaCaja: false, precio: "$ 4.521", comision: "$ 226,05", resultado: "$ 451.873,95" },
      { etiqueta: "−1 %", esLimite: false, superaCaja: false, precio: "$ 4.567", comision: "$ 228,35", resultado: "$ 456.471,65" },
      { etiqueta: "Su límite", esLimite: true, superaCaja: false, precio: "$ 4.613,27", comision: "$ 230,66", resultado: "$ 461.096,34" },
      { etiqueta: "+1 %", esLimite: false, superaCaja: false, precio: "$ 4.659", comision: "$ 232,95", resultado: "$ 465.667,05" },
      { etiqueta: "+2 %", esLimite: false, superaCaja: false, precio: "$ 4.706", comision: "$ 235,3", resultado: "$ 470.364,7" },
    ],
    tick: { rotulo: "inferida de la historia (2025-2026), sin fuente oficial", enBorde: false },
    notas: ["Cada porcentaje es el del precio mostrado: los precios van al salto de precio más cercano."],
  },
  historia: {
    titulo: "FICTICIA-A en su historia (precio, al 25-mar-2027)",
    lineas: [
      "1 mes: −1,10 % (desde el 25-feb-2027)",
      "3 meses: −4,00 % (desde el 25-dic-2026)",
      "12 meses: +9,50 % (desde el 25-mar-2026)",
      "Mínimo de 12 meses: $ 3.900 (el 2-jun-2026) · máximo: $ 4.900 (el 11-ene-2027) · su límite queda al 71 % de ese rango",
      "Volatilidad anual del precio: 22,10 %",
      "Costo promedio: $ 4.122,88 · ganancia o pérdida sin vender: +11,57 %, con $ 4.600, el precio de trii Pro que escribió",
    ],
  },
  proyeccion: {
    titulo: "Proyección de FICTICIA-A (no es una predicción)",
    lineas: [
      "A 3 meses: p5 $ 3.800 · p50 $ 4.650 · p95 $ 5.600",
      "A 12 meses: p5 $ 3.100 · p50 $ 4.900 · p95 $ 7.200",
      "Son los percentiles 5, 50 y 95 de miles de trayectorias con su historia propia, desde $ 4.600 (el precio de trii Pro que escribió); sin reinvertir dividendos.",
    ],
  },
};
