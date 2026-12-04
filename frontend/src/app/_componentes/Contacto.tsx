"use client";

/** Cierre de la portada: llamado a escribir por WhatsApp, redes sociales y créditos del instituto y los programadores. */
import Icono from "@/components/ui/Icono";
import Reveal from "@/components/publico/Reveal";
import { REDES, WHATSAPP_GENERAL } from "@/lib/empresa";

/** Ícono de cada red social (Instagram, Facebook, WhatsApp o correo). */
function IconoRed({ clave }: { clave: string }) {
  const p = { viewBox: "0 0 24 24", className: "h-6 w-6", fill: "none", stroke: "currentColor", strokeWidth: 2, strokeLinecap: "round" as const, strokeLinejoin: "round" as const, "aria-hidden": true };
  if (clave === "instagram") return <svg {...p}><rect x="3" y="3" width="18" height="18" rx="5" /><circle cx="12" cy="12" r="4" /><circle cx="17.5" cy="6.5" r="0.6" fill="currentColor" /></svg>;
  if (clave === "facebook") return <svg {...p}><path d="M14 8h3V4h-3a4 4 0 0 0-4 4v3H7v4h3v6h4v-6h3l1-4h-4V8z" /></svg>;
  if (clave === "whatsapp") return <svg {...p}><path d="M3 21l1.6-4.6A8.5 8.5 0 1 1 8 19.5L3 21z" /><path d="M9 9.5c.5 2.5 2.5 4.5 5 5l1.5-1.2-2-1-1 .7a4 4 0 0 1-1.7-1.7l.7-1-1-2L9 9.5z" /></svg>;
  return <svg {...p}><rect x="3" y="5" width="18" height="14" rx="2" /><path d="M3 7l9 6 9-6" /></svg>;
}

export function Contacto() {
  return (
    <section id="contacto" className="scroll-mt-16 bg-gradient-to-br from-blue-900 to-blue-950 text-white">
      <div className="max-w-7xl mx-auto w-full px-4 sm:px-6 lg:px-8 py-16 sm:py-20">
        <Reveal className="text-center max-w-2xl mx-auto">
          <h2 className="text-3xl sm:text-4xl font-black leading-tight">¿Listo para construir su casa?</h2>
          <p className="mt-4 text-lg text-blue-100">Cuéntenos su idea y su terreno. Le respondemos con una cotización clara y sin compromiso.</p>
          <a href={WHATSAPP_GENERAL} target="_blank" rel="noopener noreferrer" className="brillo-boton mt-8 inline-flex items-center gap-2 rounded-full bg-green-600 hover:bg-green-500 text-white font-black px-8 py-3.5 shadow-lg hover:-translate-y-0.5 transition">
            <Icono nombre="mensaje" className="h-5 w-5" /> Escribir por WhatsApp
          </a>
        </Reveal>

        <h3 className="mt-14 text-center text-sm font-bold uppercase tracking-widest text-amber-300">Síganos en nuestras redes</h3>
        <ul className="mt-5 grid sm:grid-cols-3 gap-4 max-w-4xl mx-auto">
          {REDES.map((r, i) => {
            const cuerpo = (
              <>
                <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-white/10 text-amber-300 group-hover:bg-amber-400 group-hover:text-blue-950 transition-colors"><IconoRed clave={r.clave} /></span>
                <span className="mt-3 block font-extrabold">{r.nombre}</span>
                <span className="mt-1 block text-sm text-blue-200">{r.descripcion}</span>
                <span className="mt-3 block text-xs font-bold text-amber-300">{r.cta}</span>
              </>
            );
            return (
              <li key={r.clave}><Reveal delay={i * 100} className="h-full">
                {r.url ? (
                  <a href={r.url} target="_blank" rel="noopener noreferrer" className="group block h-full rounded-2xl border border-white/15 bg-white/5 hover:bg-white/10 p-5 transition">{cuerpo}</a>
                ) : (
                  <div className="group block h-full rounded-2xl border border-white/10 bg-white/[0.03] p-5 opacity-70">{cuerpo}</div>
                )}
              </Reveal></li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}

/** Instituto y programadores del proyecto. */
export function Creditos() {
  return (
    <section aria-label="Instituto y desarrolladores" className="bg-blue-950 border-t border-white/10">
      <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-10 flex flex-col md:flex-row items-center justify-between gap-8">
        <div className="flex items-center gap-4 text-left" aria-label="Instituto Profesional Virginio Gómez, Universidad de Concepción">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/img/escudo-virginio-gomez.png" alt="" width={100} height={110} className="h-24 sm:h-28 w-auto shrink-0" />
          <div>
            <p className="text-sm sm:text-base font-semibold text-blue-100">Instituto Profesional</p>
            <p className="text-2xl sm:text-3xl font-black leading-tight text-white">Virginio Gómez</p>
            <p className="mt-1 text-sm sm:text-base font-semibold text-blue-100">Universidad de Concepción</p>
          </div>
        </div>
        <div className="text-center md:text-right">
          <p className="text-sm font-bold uppercase tracking-widest text-amber-300">Desarrollado por</p>
          <p className="mt-1 text-blue-100">Programadores del proyecto</p>
          <ul className="mt-3 space-y-1.5 font-semibold text-white">
            <li><a href="mailto:ignacioer6@gmail.com" className="hover:underline break-all">ignacioer6@gmail.com</a></li>
            <li><a href="mailto:maikol17aj@gmail.com" className="hover:underline break-all">maikol17aj@gmail.com</a></li>
            <li><a href="mailto:cristian23soto23@gmail.com" className="hover:underline break-all">cristian23soto23@gmail.com</a></li>
          </ul>
        </div>
      </div>
    </section>
  );
}
