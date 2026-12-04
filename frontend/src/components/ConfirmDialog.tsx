"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/** Opciones de la ventana: `peligro` pinta el botón en rojo (eliminar); `soloAviso` muestra únicamente «Entendido». */
export interface OpcionesDialogo {
  titulo: string;
  mensaje?: string;
  textoConfirmar?: string;
  peligro?: boolean;
  soloAviso?: boolean;
}

/**
 * Reemplaza confirm() y alert() del navegador por una ventana con el diseño del sistema.
 * Uso: const { preguntar, dialogo } = useDialogo();  if (!(await preguntar({...}))) return;  ...  y renderizar {dialogo}.
 */
export function useDialogo() {
  const [opciones, setOpciones] = useState<OpcionesDialogo | null>(null);
  const resolver = useRef<((ok: boolean) => void) | null>(null);

  const preguntar = useCallback(
    (o: OpcionesDialogo) =>
      new Promise<boolean>((resolve) => {
        resolver.current = resolve;
        setOpciones(o);
      }),
    []
  );

  const cerrar = (ok: boolean) => {
    resolver.current?.(ok);
    resolver.current = null;
    setOpciones(null);
  };

  const dialogo = opciones ? <Dialogo {...opciones} onCerrar={cerrar} /> : null;
  return { preguntar, dialogo };
}

function Dialogo({ titulo, mensaje, textoConfirmar, peligro, soloAviso, onCerrar }: OpcionesDialogo & { onCerrar: (ok: boolean) => void }) {
  const botonOk = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    botonOk.current?.focus();
    const tecla = (e: KeyboardEvent) => e.key === "Escape" && onCerrar(false);
    window.addEventListener("keydown", tecla);
    return () => window.removeEventListener("keydown", tecla);
  }, [onCerrar]);

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/50 backdrop-blur-[2px] p-4"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="dialogo-titulo"
      aria-describedby={mensaje ? "dialogo-mensaje" : undefined}
      onClick={(e) => e.target === e.currentTarget && onCerrar(false)}
    >
      <div className="w-full max-w-sm rounded-[10px] bg-white p-5 sm:p-6 shadow-lg border border-slate-300 text-left">
        <div
          aria-hidden
          className={`mb-3 flex h-10 w-10 items-center justify-center rounded-md text-xl font-black ${
            peligro ? "bg-red-100 text-red-800" : soloAviso ? "bg-amber-100 text-amber-800" : "bg-papel text-slate-800 border border-slate-300"
          }`}
        >
          {peligro ? "!" : soloAviso ? "i" : "?"}
        </div>
        <h2 id="dialogo-titulo" className="text-lg font-bold text-slate-900">{titulo}</h2>
        {mensaje && <p id="dialogo-mensaje" className="mt-2 text-sm text-slate-600">{mensaje}</p>}
        <div className="mt-5 flex flex-col-reverse sm:flex-row gap-2 sm:justify-end">
          {!soloAviso && (
            <button type="button" onClick={() => onCerrar(false)} className="btn btn-secundario">
              Cancelar
            </button>
          )}
          <button
            ref={botonOk}
            type="button"
            onClick={() => onCerrar(true)}
            className={`btn ${peligro ? "btn-peligro-solido" : "btn-primario"}`}
          >
            {textoConfirmar || (soloAviso ? "Entendido" : peligro ? "Eliminar" : "Confirmar")}
          </button>
        </div>
      </div>
    </div>
  );
}
