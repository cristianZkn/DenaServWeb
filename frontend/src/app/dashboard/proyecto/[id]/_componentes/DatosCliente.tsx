"use client";

/** Sección «Datos del cliente»: nombre, RUN, teléfono y dirección del terreno. Cambiarlos no altera el valor de la obra. */
import type { Dispatch, SetStateAction } from "react";
import ErrorCampo, { type useErrores } from "@/components/ui/ErrorCampo";
import { BTN_PRIMARIO } from "@/components/ui/ControlesLista";
import { formatearRut, formatearTelefono } from "@/lib/validar";
import { campo, type FormProyecto } from "./comun";

export type CampoCliente = "nombre" | "rut" | "telefono" | "direccion";

interface Props {
  form: Partial<FormProyecto>;
  setForm: Dispatch<SetStateAction<Partial<FormProyecto>>>;
  err: ReturnType<typeof useErrores>;
  /** Valida un dato al salir del campo. */
  validar: (clave: CampoCliente, id: string) => void;
  onGuardar: () => void;
}

export default function DatosCliente({ form, setForm, err, validar, onGuardar }: Props) {
  const { errores, limpiar, props: ep } = err;
  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label className={campo} htmlFor="pd-nombre">Nombre del cliente *</label>
          <input {...ep("pd-nombre")} onBlur={() => validar("nombre", "pd-nombre")} value={form.cliente_nombre ?? ""} onChange={(e) => { setForm({ ...form, cliente_nombre: e.target.value }); limpiar("pd-nombre"); }} maxLength={80} />
          <ErrorCampo id="pd-nombre" texto={errores["pd-nombre"]} />
        </div>
        <div>
          <label className={campo} htmlFor="pd-rut">RUN del cliente</label>
          <input {...ep("pd-rut")} onBlur={() => validar("rut", "pd-rut")} autoComplete="off" value={form.cliente_rut ?? ""} onChange={(e) => { setForm({ ...form, cliente_rut: formatearRut(e.target.value) }); limpiar("pd-rut"); }} placeholder="12.345.678-5" maxLength={12} />
          <ErrorCampo id="pd-rut" texto={errores["pd-rut"]} />
        </div>
        <div>
          <label className={campo} htmlFor="pd-tel">Teléfono</label>
          <input {...ep("pd-tel")} onBlur={() => validar("telefono", "pd-tel")} type="tel" value={form.cliente_telefono ?? ""} onChange={(e) => { setForm({ ...form, cliente_telefono: formatearTelefono(e.target.value) }); limpiar("pd-tel"); }} placeholder="+56 9 8765 4321" maxLength={16} />
          <ErrorCampo id="pd-tel" texto={errores["pd-tel"]} />
        </div>
        <div>
          <label className={campo} htmlFor="pd-dir">Dirección del terreno *</label>
          <input {...ep("pd-dir")} onBlur={() => validar("direccion", "pd-dir")} value={form.direccion_terreno ?? ""} onChange={(e) => { setForm({ ...form, direccion_terreno: e.target.value }); limpiar("pd-dir"); }} maxLength={150} />
          <ErrorCampo id="pd-dir" texto={errores["pd-dir"]} />
        </div>
      </div>
      <button type="button" onClick={onGuardar} className={`${BTN_PRIMARIO} mt-4`}>Guardar datos</button>
    </>
  );
}
