"use client";

import { useState } from "react";

/** Mensaje de error bajo un campo. Todos los formularios validan de la misma forma: el campo se marca en rojo y este texto explica qué corregir. */
export default function ErrorCampo({ id, texto }: { id: string; texto?: string }) {
  return texto ? <p id={`${id}-error`} role="alert" className="mt-1 text-sm font-semibold text-red-700">{texto}</p> : null;
}

/** Errores por campo (clave = id del campo). `fallar` los fija y lleva el foco al primero; `props` marca el campo; `limpiar` quita el error al corregirlo. */
export function useErrores() {
  const [errores, setErrores] = useState<Record<string, string>>({});
  const limpiar = (id: string) => setErrores((prev) => {
    if (!(id in prev)) return prev;
    const resto = { ...prev };
    delete resto[id];
    return resto;
  });
  /** Fija (o quita, con "") el error de un solo campo sin tocar los demás. */
  const marcar = (id: string, texto: string) => setErrores((prev) => {
    if (!texto) return id in prev ? Object.fromEntries(Object.entries(prev).filter(([k]) => k !== id)) : prev;
    return prev[id] === texto ? prev : { ...prev, [id]: texto };
  });
  /** true si hay errores (y entonces el formulario no debe enviarse). */
  const fallar = (nuevos: Record<string, string>) => {
    setErrores(nuevos);
    const primero = Object.keys(nuevos)[0];
    if (primero) document.getElementById(primero)?.focus();
    return Object.keys(nuevos).length > 0;
  };
  /** Al salir de un campo obligatorio vacío se avisa de inmediato (sin esperar a enviar). */
  const alSalir = (id: string) => (e: React.FocusEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => {
    if (e.currentTarget.required && !e.currentTarget.value.trim()) marcar(id, "Complete este campo.");
  };
  const props = (id: string) => ({ id, onBlur: alSalir(id), "aria-invalid": errores[id] ? true : undefined, "aria-describedby": errores[id] ? `${id}-error` : undefined });
  return { errores, limpiar, marcar, fallar, props };
}
