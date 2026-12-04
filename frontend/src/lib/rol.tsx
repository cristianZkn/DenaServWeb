"use client";

import { createContext, useContext } from "react";

export type Rol = "ADMIN" | "OPERADOR";

/** Acciones que el Admin puede dar o quitar al Operador (mismas claves que backend/core/seguridad/permisos.py). */
export type Permiso =
  | "eliminar_proyectos"
  | "eliminar_proyectos_con_pagos"
  | "anular_pagos"
  | "eliminar_bitacora"
  | "gestionar_contrato"
  | "editar_tarifas"
  | "editar_materiales"
  | "editar_proveedores"
  | "editar_portafolio"
  | "editar_casas"
  | "reporte_gerencial";

/** Rol de quien tiene la sesión abierta (lo entrega el panel). El servidor es quien manda: esto solo oculta lo que daría 403. */
export const RolContext = createContext<Rol>("OPERADOR");

/** Permisos de la sesión, según /api/auth/me. Mientras no llegan, todo queda oculto. */
export const PermisosContext = createContext<Partial<Record<Permiso, boolean>>>({});

export const useEsAdmin = () => useContext(RolContext) === "ADMIN";

/** ¿Puede la sesión hacer esta acción? El Admin siempre puede. */
export function usePermiso(clave: Permiso) {
  const admin = useEsAdmin();
  const permisos = useContext(PermisosContext);
  return admin || permisos[clave] === true;
}
