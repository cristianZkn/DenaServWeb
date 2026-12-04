"use client";

/** Datos que el cotizador pide al servidor: precios del combustible y el cálculo del presupuesto. */
import { useCallback, useEffect, useState } from "react";
import { leerPresupuesto, type Combustible, type Presupuesto } from "./comun";

/** Precios del combustible de hoy. `cargar(true)` fuerza una nueva consulta a la CNE. */
export function useCombustibles() {
  const [lista, setLista] = useState<Combustible[]>([]);
  const [error, setError] = useState("");
  const [actualizando, setActualizando] = useState(false);

  const cargar = useCallback(async (forzar = false) => {
    setActualizando(true);
    try {
      const res = await fetch(forzar ? "/api/combustibles/actualizar/" : "/api/combustibles/", { method: forzar ? "POST" : "GET" });
      const d = await res.json().catch(() => null);
      if (!res.ok) return setError(d?.message || "No se pudo obtener el precio del combustible.");
      setLista(d);
      setError("");
    } catch {
      setError("Sin conexión para consultar el precio del combustible.");
    } finally {
      setActualizando(false);
    }
  }, []);
  useEffect(() => { cargar(); }, [cargar]);

  const precioDe = (tipo: string) => lista.find((x) => x.tipo === tipo)?.precio ?? 0;
  return { lista, error, actualizando, cargar, precioDe };
}

/** Recalcula el presupuesto en el servidor 300 ms después del último cambio de `cuerpo` (null = todavía no calcular). */
export function usePresupuesto(cuerpo: object | null) {
  const [presupuesto, setPresupuesto] = useState<Presupuesto | null>(null);
  const [calculando, setCalculando] = useState(false);
  const [errorCalculo, setErrorCalculo] = useState("");
  const clave = cuerpo ? JSON.stringify(cuerpo) : "";

  useEffect(() => {
    if (!clave) return;
    const temporizador = setTimeout(async () => {
      setCalculando(true);
      try {
        const res = await fetch("/api/cotizaciones/calcular", { method: "POST", headers: { "Content-Type": "application/json" }, body: clave });
        const r = await res.json().catch(() => ({}));
        if (!res.ok) {
          setErrorCalculo(r.message || "No fue posible calcular el valor con los datos ingresados. Revise los metros y la distancia.");
          return;
        }
        setErrorCalculo("");
        setPresupuesto(leerPresupuesto(r));
      } catch {
        setErrorCalculo("Sin conexión con el servidor. El valor se actualizará al restablecerse.");
      } finally {
        setCalculando(false);
      }
    }, 300);
    return () => clearTimeout(temporizador);
  }, [clave]);

  return { presupuesto, calculando, errorCalculo };
}
