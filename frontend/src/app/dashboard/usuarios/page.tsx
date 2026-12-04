"use client";

import Icono from "@/components/Icono";
import { Suspense, useCallback, useEffect, useState } from "react";
import Aviso, { useAviso } from "@/components/Aviso";
import { useDialogo } from "@/components/ConfirmDialog";
import EncabezadoPagina from "@/components/EncabezadoPagina";
import ErrorCampo, { useErrores } from "@/components/ErrorCampo";
import Insignia from "@/components/Insignia";
import Paginador from "@/components/Paginador";
import TablaResponsiva from "@/components/TablaResponsiva";
import { FilasCargando } from "@/components/Cargando";
import { BTN_PELIGRO, BTN_PRIMARIO, BTN_SECUNDARIO, CampoBusqueda, ErrorLista, ZonaLista } from "@/components/ControlesLista";
import { usePaginacionUrl } from "@/lib/usePaginacionUrl";
import { useParamsUrl } from "@/lib/useParamsUrl";
import { errorCorreo, errorRut, formatearRut } from "@/lib/validar";

interface Usuario {
  id: number;
  rut: string;
  nombre_completo: string;
  email: string;
  activo: boolean;
  rol: "ADMIN" | "OPERADOR";
}

const JSON_HDR = { "Content-Type": "application/json" };
const VACIO = { id: 0, rut: "", nombre_completo: "", email: "", activo: true, rol: "OPERADOR" as Usuario["rol"] };

export default function UsuariosPage() {
  return <Suspense fallback={<FilasCargando />}><Usuarios /></Suspense>;
}

function Usuarios() {
  const { params } = useParamsUrl();
  const { pagina, porPagina, setPagina, setPorPagina } = usePaginacionUrl([10, 20, 50], 20);
  const q = (params.get("q") ?? "").toLowerCase();
  const [usuarios, setUsuarios] = useState<Usuario[]>([]);
  const [loading, setLoading] = useState(true);
  const [listo, setListo] = useState(false);
  const [errorCarga, setErrorCarga] = useState("");
  const [form, setForm] = useState(VACIO);
  const [editando, setEditando] = useState(false);
  // El formulario se abre solo al autorizar o editar: así la lista usa todo el ancho.
  const [formAbierto, setFormAbierto] = useState(false);
  const { preguntar, dialogo } = useDialogo();
  const avisar = (mensaje: string) => void preguntar({ titulo: "No se pudo completar la acción", mensaje, soloAviso: true });
  const exito = useAviso();
  const { errores, limpiar, fallar, props } = useErrores();

  const cargar = useCallback(async () => {
    setLoading(true);
    setErrorCarga("");
    try {
      const res = await fetch("/api/usuarios/");
      if (res.ok) { setUsuarios(await res.json()); setListo(true); }
      else setErrorCarga("No se pudo cargar la lista de usuarios.");
    } catch {
      setErrorCarga("No hay conexión con el servidor: no se pudo cargar la lista de usuarios.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void Promise.resolve().then(cargar);
  }, [cargar]);

  const reset = () => {
    setForm(VACIO);
    setEditando(false);
    setFormAbierto(false);
    fallar({});
  };

  // Al abrir el formulario (o pasar a editar a otra persona) se lleva el foco al primer campo, ya montado.
  useEffect(() => {
    if (!formAbierto) return;
    const c = document.getElementById("us-nombre");
    c?.scrollIntoView({ behavior: "smooth", block: "center" });
    c?.focus({ preventScroll: true });
  }, [formAbierto, form.id]);

  const set = (campo: keyof typeof VACIO, id: string, valor: string | boolean) => {
    setForm((f) => ({ ...f, [campo]: valor }));
    limpiar(id);
  };

  const guardar = async (e: React.FormEvent) => {
    e.preventDefault();
    const nuevos: Record<string, string> = {};
    if (form.nombre_completo.trim().length < 3) nuevos["us-nombre"] = "El nombre debe tener al menos 3 caracteres.";
    if (!form.rut.trim()) nuevos["us-rut"] = "Escriba el RUN de la persona.";
    else if (errorRut(form.rut, "RUN")) nuevos["us-rut"] = errorRut(form.rut, "RUN");
    if (!form.email.trim()) nuevos["us-email"] = "Escriba el correo de Google con el que ingresará.";
    else if (errorCorreo(form.email)) nuevos["us-email"] = errorCorreo(form.email);
    if (fallar(nuevos)) return;
    try {
      const res = await fetch(editando ? `/api/usuarios/${form.id}` : "/api/usuarios/", {
        method: editando ? "PUT" : "POST",
        headers: JSON_HDR,
        body: JSON.stringify({ rut: form.rut, nombre_completo: form.nombre_completo.trim(), email: form.email.trim(), activo: form.activo, rol: form.rol }),
      });
      if (res.ok) {
        exito.mostrar(editando ? "Usuario actualizado correctamente." : "Usuario registrado correctamente.");
        reset();
        cargar();
      } else {
        const msg: string = (await res.json().catch(() => ({}))).message || "Error al procesar la solicitud.";
        if (/correo|email/i.test(msg)) fallar({ "us-email": msg });
        else if (/RUN|RUT/i.test(msg)) fallar({ "us-rut": msg });
        else avisar(msg);
      }
    } catch {
      avisar("Error de conexión");
    }
  };

  const eliminar = async (u: Usuario) => {
    if (!(await preguntar({ titulo: `¿Seguro que desea eliminar a ${u.nombre_completo}?`, mensaje: "Ya no podrá ingresar al panel.", peligro: true }))) return;
    const res = await fetch(`/api/usuarios/${u.id}`, { method: "DELETE" });
    if (res.ok) {
      exito.mostrar("Usuario eliminado correctamente.");
      cargar();
    } else avisar((await res.json().catch(() => ({}))).message || "No se pudo eliminar.");
  };

  const lbl = "block font-semibold mb-1 text-slate-700";
  const visibles = usuarios.filter((u) => !q || `${u.nombre_completo} ${u.email} ${u.rut}`.toLowerCase().includes(q));
  const pag = Math.min(pagina, Math.max(1, Math.ceil(visibles.length / porPagina)));
  const filas = visibles.slice((pag - 1) * porPagina, pag * porPagina);
  const nuevo = () => { reset(); setFormAbierto(true); };
  const editar = (u: Usuario) => { setForm(u); setEditando(true); fallar({}); setFormAbierto(true); };

  return (
    <div className="space-y-5">
      {dialogo}
      <EncabezadoPagina icono="usuarios" titulo="Usuarios" descripcion="Correos de Google autorizados para ingresar al panel interno."
        resumen={[{ texto: "Total", valor: usuarios.length }, { texto: "Con acceso", valor: usuarios.filter((u) => u.activo).length }]}
        acciones={<button type="button" onClick={nuevo} className={BTN_PRIMARIO}><Icono nombre="mas" className="h-4 w-4" />Autorizar usuario</button>} />
      <Aviso texto={exito.texto} />

      <div className="space-y-6">
        {formAbierto && <section aria-labelledby="us-titulo" className="superficie">
          <h2 id="us-titulo" className="mb-4 flex items-center gap-2 border-b border-slate-300 pb-2 text-lg text-slate-900">
            <Icono nombre={editando ? "lapiz" : "mas"} className="h-5 w-5 text-blue-600" />
            {editando ? "Editar usuario" : "Autorizar usuario"}
          </h2>
          <form onSubmit={guardar} noValidate className="grid gap-x-5 gap-y-4 text-sm sm:grid-cols-2 lg:grid-cols-3">
            <div>
              <label className={lbl} htmlFor="us-nombre">Nombre completo *</label>
              <input {...props("us-nombre")} required value={form.nombre_completo} maxLength={150} onChange={(e) => set("nombre_completo", "us-nombre", e.target.value)} />
              <ErrorCampo id="us-nombre" texto={errores["us-nombre"]} />
            </div>
            <div>
              <label className={lbl} htmlFor="us-rut">RUN *</label>
              <input {...props("us-rut")} required value={form.rut} maxLength={12} placeholder="12.345.678-5" autoComplete="off"
                onChange={(e) => set("rut", "us-rut", formatearRut(e.target.value))} />
              <ErrorCampo id="us-rut" texto={errores["us-rut"]} />
            </div>
            <div>
              <label className={lbl} htmlFor="us-email">Correo de Google *</label>
              <input {...props("us-email")} required type="text" inputMode="email" autoComplete="off" value={form.email} maxLength={150} placeholder="persona@gmail.com"
                onChange={(e) => set("email", "us-email", e.target.value)} />
              <ErrorCampo id="us-email" texto={errores["us-email"]} />
            </div>
            <fieldset className="sm:col-span-2">
              <legend className={lbl}>Rol *</legend>
              <div className="divide-y divide-slate-200 border-y border-slate-200">
                {([["OPERADOR", "Operador", "Cotiza y registra pagos. No gestiona usuarios ni proveedores, ni edita materiales."], ["ADMIN", "Admin", "Acceso completo, incluida la gestión de usuarios."]] as const).map(([valor, titulo, texto]) => (
                  <label key={valor} className={`flex min-h-11 items-start gap-3 py-2.5 pr-2 cursor-pointer ${form.rol === valor ? "bg-blue-50" : "hover:bg-slate-50"}`}>
                    <input type="radio" name="us-rol" className="!w-4 !min-h-0 mt-1 ml-2" checked={form.rol === valor} onChange={() => set("rol", "us-rol", valor)} />
                    <span><span className="block font-bold text-slate-900">{titulo}</span><span className="block text-slate-600">{texto}</span></span>
                  </label>
                ))}
              </div>
            </fieldset>
            <label className="flex min-h-11 items-center gap-2 self-end font-semibold text-slate-700 cursor-pointer">
              <input type="checkbox" className="!w-4 !min-h-0" checked={form.activo} onChange={(e) => set("activo", "us-activo", e.target.checked)} />
              Acceso activo
            </label>
            <div className="flex justify-end gap-2 border-t border-slate-200 pt-4 sm:col-span-2 lg:col-span-3">
              <button type="button" onClick={reset} className={BTN_SECUNDARIO}>Cancelar</button>
              <button type="submit" className={BTN_PRIMARIO}>{editando ? "Guardar cambios" : "Autorizar"}</button>
            </div>
          </form>
        </section>}

        <section aria-label="Lista de usuarios" className="superficie min-w-0 space-y-3">
          <div className="flex flex-wrap items-end gap-3"><CampoBusqueda etiqueta="Buscar usuario" placeholder="Nombre, correo o RUN" id="us-buscar" /></div>
          {errorCarga && <ErrorLista texto={errorCarga} onReintentar={cargar} />}
          {!listo && !errorCarga ? <FilasCargando columnas={4} /> : listo && (
            <ZonaLista recargando={loading}>
              <TablaResponsiva<Usuario> leyenda="Usuarios autorizados" filas={filas} claveFila={(u) => u.id}
                vacio={<p className="py-8 text-center text-slate-600">{usuarios.length === 0 ? "Aún no hay usuarios. Autorízalo con «Autorizar usuario»." : "Ningún usuario coincide con la búsqueda."}</p>}
                columnas={[
                  { clave: "nombre_completo", titulo: "Usuario", principal: true, render: (u) => (
                    <span className="block"><span className="block">{u.nombre_completo}</span>
                      <span className="block break-all text-sm font-normal text-slate-600">{u.email}</span>
                      <span className="block font-mono text-sm font-normal text-slate-600">{u.rut}</span></span>
                  ) },
                  { clave: "rol", titulo: "Rol", render: (u) => <Insignia tono={u.rol === "ADMIN" ? "azul" : "gris"}><Icono nombre={u.rol === "ADMIN" ? "escudo" : "usuarios"} className="h-3 w-3" />{u.rol === "ADMIN" ? "Admin" : "Operador"}</Insignia> },
                  { clave: "activo", titulo: "Estado", render: (u) => <Insignia tono={u.activo ? "verde" : "gris"}><Icono nombre={u.activo ? "check" : "cerrar"} className="h-3 w-3" />{u.activo ? "Con acceso" : "Sin acceso"}</Insignia> },
                ]}
                accion={(u) => (
                  <div className="flex justify-end gap-2">
                    <button type="button" onClick={() => editar(u)} className={BTN_SECUNDARIO} aria-label={`Editar a ${u.nombre_completo}`}>Editar</button>
                    <button type="button" onClick={() => eliminar(u)} className={BTN_PELIGRO} aria-label={`Eliminar a ${u.nombre_completo}`}>Eliminar</button>
                  </div>
                )} />
              {visibles.length > 0 && <Paginador total={visibles.length} pagina={pag} porPagina={porPagina} onPagina={setPagina} onPorPagina={setPorPagina} opciones={[10, 20, 50]} />}
            </ZonaLista>
          )}
        </section>
      </div>
    </div>
  );
}
