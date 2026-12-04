"use client";

/** Catálogo de casas prediseñadas: muestra modelos de ejemplo hasta que la empresa cargue los suyos, cada uno con enlace a WhatsApp. */
import { useEffect, useState } from "react";
import Icono from "@/components/ui/Icono";
import Reveal from "@/components/publico/Reveal";
import CasaIlustrada from "@/components/publico/CasaIlustrada";
import { MODELOS, type ModeloCasa } from "@/lib/catalogo";
import { WHATSAPP_GENERAL } from "@/lib/empresa";
import Encabezado from "./Encabezado";

/** Modelo tal como lo entrega `/api/catalogo-casas/`. */
interface CasaApi {
  id: number; nombre: string; etiqueta: string; m2: number; dormitorios: number; banos: number;
  resumen: string; ideal: string; incluye: string[]; imagenes: string[]; personalizado: boolean;
}

export default function Catalogo() {
  const [casas, setCasas] = useState<ModeloCasa[]>(MODELOS); // modelos de ejemplo hasta que la empresa cargue los reales

  useEffect(() => {
    fetch("/api/catalogo-casas/")
      .then((res) => (res.ok ? res.json() : []))
      .then((data: CasaApi[]) => {
        if (!Array.isArray(data) || data.length === 0) return;
        setCasas(data.map((c) => ({
          id: String(c.id), nombre: c.nombre, etiqueta: c.etiqueta || undefined, m2: c.m2, dormitorios: c.dormitorios, banos: c.banos,
          resumen: c.resumen, ideal: c.ideal, incluye: c.incluye ?? [], imagen: c.imagenes?.[0], personalizado: c.personalizado,
        })));
      })
      .catch(() => { }); // sin respuesta se quedan los modelos de ejemplo
  }, []);

  return (
    <section id="catalogo" className="scroll-mt-16 relative overflow-hidden bg-slate-50">
      <div aria-hidden className="absolute -left-24 top-24 h-72 w-72 rounded-full bg-blue-300/20 blur-3xl" />
      <div aria-hidden className="absolute -right-24 bottom-10 h-80 w-80 rounded-full bg-amber-300/20 blur-3xl" />
      <div className="relative max-w-7xl mx-auto w-full px-4 sm:px-6 lg:px-8 py-16 sm:py-24">
        <Reveal><Encabezado sobre="Catálogo" titulo="Casas prediseñadas" texto="Modelos listos para elegir. Cada uno se adapta a su terreno y a su presupuesto: pida su cotización sin compromiso." /></Reveal>
        <div className="mt-12 grid sm:grid-cols-2 xl:grid-cols-4 gap-6">
          {casas.map((m, i) => {
            const mensaje = encodeURIComponent(m.personalizado || !m.m2 ? `Hola, me interesa ${m.personalizado ? "un proyecto a medida" : `el ${m.nombre}`}. ¿Me pueden enviar una cotización?` : `Hola, me interesa el ${m.nombre} de ${m.m2} m². ¿Me pueden enviar una cotización?`);
            const href = `${WHATSAPP_GENERAL}?text=${mensaje}`;
            return (
              <Reveal key={m.id} delay={i * 120} className="h-full">
                <article className="group flex h-full flex-col overflow-hidden rounded-3xl bg-white ring-1 ring-slate-200 shadow-lg shadow-blue-950/5 hover:-translate-y-1.5 hover:shadow-2xl hover:shadow-blue-950/15 hover:ring-blue-300 transition duration-300">
                  <div className="relative aspect-[3/2] overflow-hidden bg-blue-950">
                    {m.imagen ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={m.imagen} alt={`${m.nombre} de ${m.m2} m²`} loading="lazy" decoding="async" className="h-full w-full object-cover transition-transform duration-700 group-hover:scale-105" />
                    ) : (
                      <div className="h-full w-full transition-transform duration-700 group-hover:scale-105"><CasaIlustrada m2={m.m2 || 54} dormitorios={m.dormitorios} plano={m.personalizado} /></div>
                    )}
                    {m.etiqueta && (
                      <span className={`absolute top-3 left-3 rounded-full px-3 py-1 text-xs font-black shadow-md ${m.personalizado ? "bg-white text-blue-900" : "bg-amber-400 text-blue-950"}`}>{m.etiqueta}</span>
                    )}
                  </div>
                  <div className="flex flex-1 flex-col gap-3 p-5">
                    <div>
                      <h3 className="text-xl font-black text-blue-900">{m.nombre}</h3>
                      {!m.personalizado && (
                        <ul className="mt-2 flex flex-wrap gap-2 text-xs font-bold" aria-label="Características">
                          <li className="rounded-full bg-blue-50 px-3 py-1 text-blue-800">{m.m2} m²</li>
                          <li className="rounded-full bg-blue-50 px-3 py-1 text-blue-800">{m.dormitorios} {m.dormitorios === 1 ? "dormitorio" : "dormitorios"}</li>
                          <li className="rounded-full bg-blue-50 px-3 py-1 text-blue-800">{m.banos} {m.banos === 1 ? "baño" : "baños"}</li>
                        </ul>
                      )}
                    </div>
                    <p className="text-sm text-slate-600">{m.resumen}</p>
                    <ul className="space-y-1.5 text-sm text-slate-700">
                      {m.incluye.map((x) => (
                        <li key={x} className="flex gap-2"><Icono nombre="check" className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />{x}</li>
                      ))}
                    </ul>
                    <p className="mt-auto pt-2 text-xs font-semibold text-slate-500"><span className="text-amber-600">Ideal para:</span> {m.ideal}</p>
                    <a href={href} target="_blank" rel="noopener noreferrer"
                      className="brillo-boton mt-1 block rounded-xl bg-blue-900 hover:bg-blue-800 px-4 py-3 text-center font-bold text-white transition-colors">
                      {m.personalizado ? "Cotizar a medida" : "Cotizar este modelo"}
                    </a>
                  </div>
                </article>
              </Reveal>
            );
          })}
        </div>
      </div>
    </section>
  );
}
