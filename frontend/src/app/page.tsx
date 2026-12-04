"use client";

/**
 * Portada pública: cabecera, presentación de la empresa, obras, servicios, catálogo, forma de trabajo y contacto.
 * Cada bloque está en `_componentes/` (carpeta privada: Next.js no la convierte en ruta).
 */

import Link from "next/link";
import Reveal from "@/components/publico/Reveal";
import Proceso from "@/components/publico/Proceso";
import MenuPrincipal from "./_componentes/MenuPrincipal";
import Encabezado from "./_componentes/Encabezado";
import { Nosotros, Servicios, Ventajas } from "./_componentes/Presentacion";
import Obras from "./_componentes/Obras";
import Catalogo from "./_componentes/Catalogo";
import { Contacto, Creditos } from "./_componentes/Contacto";

export default function PortafolioPage() {
  return (
    <div className="min-h-screen bg-slate-50 flex flex-col font-sans text-slate-800">
      <MenuPrincipal />

      {/* Inicio */}
      <header id="inicio" className="relative overflow-hidden bg-blue-950 text-white">
        <div aria-hidden className="absolute inset-0 bg-[radial-gradient(60rem_28rem_at_50%_-8%,rgba(70,149,141,0.55),transparent_70%),radial-gradient(34rem_22rem_at_88%_18%,rgba(217,154,43,0.28),transparent_70%)]" />
        <div aria-hidden className="absolute inset-0 opacity-[0.07] [background-image:linear-gradient(white_1px,transparent_1px),linear-gradient(90deg,white_1px,transparent_1px)] [background-size:56px_56px]" />
        <div aria-hidden className="absolute left-1/2 -translate-x-1/2 -top-[34rem] w-[56rem] h-[56rem] rounded-full border border-blue-300/25 shadow-[0_0_140px_30px_rgba(70,149,141,0.35)]" />
        <div aria-hidden className=" absolute left-[8%] top-[38%] h-40 w-40 rounded-full bg-blue-400/15 blur-2xl" />
        <div aria-hidden className=" absolute right-[10%] top-[52%] h-52 w-52 rounded-full bg-amber-400/15 blur-3xl" />

        <div className="relative z-10 max-w-5xl mx-auto px-4 pt-36 pb-32 sm:pt-44 sm:pb-40 text-center">
          <span className="animate-entrar-arriba inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/10 backdrop-blur px-4 py-1.5 text-sm font-semibold text-blue-100">
            <span className="h-2 w-2 rounded-full bg-amber-400 animate-pulso-anillo [animation-iteration-count:4]" aria-hidden /> Casas prefabricadas y radieres · Los Ángeles, Chile
          </span>
          <h1 className="animate-entrar-arriba retraso-1 mt-6 text-4xl sm:text-6xl md:text-7xl font-black tracking-tight leading-[1.05]">
            Construimos <span className="animate-brillo-texto [animation-iteration-count:3] bg-gradient-to-r from-blue-300 via-amber-200 to-blue-300 bg-clip-text text-transparent">tu hogar</span> con calidad estructural
          </h1>
          <p className="animate-entrar-arriba retraso-2 mt-6 text-lg sm:text-xl text-blue-100 max-w-3xl mx-auto font-light">
            Proyectos personalizados, materiales de calidad y un servicio con garantías. Conozca algunas de las obras que ya entregamos.
          </p>
          <div className="animate-entrar-arriba retraso-3 mt-10 flex flex-wrap justify-center gap-4">
            <a href="#proyectos" className="brillo-boton bg-amber-400 hover:bg-amber-300 text-blue-950 font-black px-7 py-3.5 rounded-full shadow-lg shadow-amber-500/25 hover:-translate-y-0.5 transition">Ver nuestras obras</a>
            <a href="#contacto" className="border border-white/30 hover:bg-white/10 hover:-translate-y-0.5 font-bold px-7 py-3.5 rounded-full transition">Quiero cotizar</a>
          </div>
        </div>
      </header>

      <main id="contenido" tabIndex={-1} className="flex-1 outline-none">
        <Ventajas />
        <Nosotros />
        <Obras />
        <Servicios />
        <Catalogo />

        {/* Cómo trabajamos: línea de tiempo animada */}
        <section id="proceso" className="scroll-mt-16 relative overflow-hidden">
          <div aria-hidden className="absolute inset-0 bg-[radial-gradient(40rem_20rem_at_50%_0%,rgba(70,149,141,0.10),transparent_70%)]" />
          <div className="relative max-w-7xl mx-auto w-full px-4 sm:px-6 lg:px-8 py-16 sm:py-24">
            <Reveal><Encabezado sobre="Cómo trabajamos" titulo="De la idea a la llave en mano" texto="Un camino simple, con acuerdos claros en cada etapa." /></Reveal>
            <Proceso />
          </div>
        </section>

        <Contacto />
        <Creditos />
      </main>

      <footer className="bg-blue-950 text-blue-200 py-8 border-t border-white/10">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-col sm:flex-row items-center justify-between gap-3 text-sm">
          <p className="font-medium">&copy; {new Date().getFullYear()} DenaServ. Todos los derechos reservados.</p>
          <div className="flex items-center gap-5 font-semibold">
            <Link href="/privacidad" className="hover:text-white hover:underline">Política de privacidad</Link>
            <Link href="/terminos" className="hover:text-white hover:underline">Términos y condiciones</Link>
            <button type="button" onClick={() => window.dispatchEvent(new Event("cookies:abrir"))} className="!min-h-0 font-semibold hover:text-white hover:underline cursor-pointer">Preferencias de cookies</button>
            <Link href="/login" className="hover:text-white hover:underline">Acceso de la empresa</Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
