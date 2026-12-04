"use client";

import Icono from "@/components/ui/Icono";
import { useEffect, useRef, useState } from "react";

/** Aviso de éxito que se muestra unos segundos («Usuario registrado correctamente.») y luego se oculta solo. */
export function useAviso(ms = 6000) {
  const [texto, setTexto] = useState("");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  const mostrar = (t: string) => {
    if (timer.current) clearTimeout(timer.current);
    setTexto(t);
    timer.current = setTimeout(() => setTexto(""), ms);
  };
  return { texto, mostrar };
}

/** Franja verde con el mensaje de `useAviso` (no muestra nada si está vacío). */
export default function Aviso({ texto }: { texto: string }) {
  if (!texto) return null;
  return (
    <div role="status" className="flex items-center gap-2 rounded-xl border border-green-200 bg-green-50 px-4 py-3 font-semibold text-green-900">
      <span aria-hidden className="flex h-6 w-6 items-center justify-center rounded-full bg-green-600 text-white"><Icono nombre="check" className="h-4 w-4" /></span>
      {texto}
    </div>
  );
}
