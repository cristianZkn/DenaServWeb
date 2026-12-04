"use client";

/**
 * Nueva cotización.
 *
 * El valor de la obra se arma exclusivamente con la lista:
 *   materiales + mano de obra (tarifa por m² x trabajadores) + traslado (combustible según km y días) + ganancia.
 * Cada vez que cambia un dato, el servidor recalcula el presupuesto (`/api/cotizaciones/calcular`) y esta
 * pantalla solo lo muestra; el mismo cálculo se repite al guardar, por lo que nunca se confía en montos del navegador.
 *
 * Las piezas de cada paso están en `_componentes/` (carpeta privada: Next.js no la convierte en ruta).
 */

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { erroresDatosCliente } from "@/lib/validar";
import ErrorCampo, { useErrores } from "@/components/ui/ErrorCampo";
import TarifasCotizacion from "@/components/proyecto/TarifasCotizacion";
import { AJUSTE_DIAS_RADIER, AJUSTE_GANANCIA, AJUSTE_MANO_OBRA, AJUSTE_RENDIMIENTO, AJUSTE_VIGAS, errorAjuste, tarifasPersonalizadas } from "@/lib/tarifas";
import EncabezadoPagina from "@/components/ui/EncabezadoPagina";
import Icono from "@/components/ui/Icono";
import { FilasCargando } from "@/components/ui/Cargando";
import { BTN_PRIMARIO, BTN_SECUNDARIO } from "@/components/ui/ControlesLista";
import {
  clp, inputCls, KM_CEMENTO, labelCls, notaCls, num, PRECIO_CAMION_DIA, PRECIO_CEMENTO, TRASLADOS,
  type CatalogoItem, type DatosTraslado, type MaterialLista,
} from "./_componentes/comun";
import { useCombustibles, usePresupuesto } from "./_componentes/hooks";
import { NumberField, Paso } from "./_componentes/Piezas";
import PasoCliente, { type CampoCliente } from "./_componentes/PasoCliente";
import PasoTraslados from "./_componentes/PasoTraslados";
import PasoMateriales from "./_componentes/PasoMateriales";
import { BarraMovil, Resumen } from "./_componentes/Resumen";

export default function CotizadorPage() {
  const router = useRouter();
  const [guardando, setGuardando] = useState(false);
  const [cargandoCatalogo, setCargandoCatalogo] = useState(true);
  const [error, setError] = useState("");
  const { errores, limpiar, marcar, fallar } = useErrores();

  // ---- Datos generales. Los numéricos se guardan como texto y se convierten al calcular o guardar.
  const [formData, setFormData] = useState({
    cliente_nombre: "",
    cliente_telefono: "",
    cliente_rut: "",
    direccion_terreno: "",
    tipo_proyecto: "CASA",
    superficie_m2: "",
    distancia_flete_km: "",
    m2_vigas_vista: "",
  });
  const setCampo = (name: string, value: string) => {
    setFormData((prev) => ({ ...prev, [name]: value }));
    limpiar(name);
  };
  const esCasa = formData.tipo_proyecto === "CASA";
  const [llevaRadier, setLlevaRadier] = useState(false);
  const necesitaRadier = llevaRadier || !esCasa;
  const [tarifaRadier, setTarifaRadier] = useState("");
  const [nTrabajadores, setNTrabajadores] = useState("");

  /** Al salir de un campo obligatorio vacío lo marca en rojo; con valor, quita el error. */
  const exigir = (id: string, valor: string) => marcar(id, valor.trim() ? "" : "Complete este campo.");
  const erroresCliente = () => erroresDatosCliente({
    nombre: formData.cliente_nombre, telefono: formData.cliente_telefono, rut: formData.cliente_rut, direccion: formData.direccion_terreno,
  });
  /** Valida un solo dato del cliente al salir del campo (RUN y teléfono solo si se escribieron). */
  const validarCliente = (clave: CampoCliente, id: string) => marcar(id, erroresCliente()[clave] ?? "");

  // ---- Traslados: misma distancia, pero cada uno con su combustible y sus días. Nada viene preseleccionado.
  const [traslados, setTraslados] = useState<Record<string, DatosTraslado>>(
    Object.fromEntries(TRASLADOS.map((x) => [x.tipo, { combustible: "", dias: x.cemento ? "0" : "" }]))
  );
  const setTraslado = (tipo: string, campo: keyof DatosTraslado, valor: string) => {
    setTraslados((prev) => ({ ...prev, [tipo]: { ...prev[tipo], [campo]: valor } }));
    limpiar(campo === "dias" ? `dias-${tipo}` : `comb-${tipo}`);
  };
  const combustibles = useCombustibles();

  // ---- Tarifas vigentes (para mostrarlas y para saber cuándo una cotización se aparta de ellas)
  const [vigentes, setVigentes] = useState<Record<string, number>>({});
  // Costo del flete por día: viene de Tarifas (si no responde, el valor de fábrica) y se puede cambiar en esta cotización.
  const [precioCamion, setPrecioCamion] = useState(PRECIO_CAMION_DIA);
  useEffect(() => {
    fetch("/api/tarifas/")
      .then((r) => (r.ok ? r.json() : []))
      .then((ts: { clave: string; valor: number }[]) => {
        setVigentes(Object.fromEntries(ts.map((x) => [x.clave, Number(x.valor)])));
        const t = ts.find((x) => x.clave === "flete_camion_dia");
        if (t && Number(t.valor) >= 0) setPrecioCamion(Number(t.valor));
      })
      .catch(() => {});
  }, []);

  // Camión de cemento: el valor de Tarifas según la distancia, salvo que se escriba otro para esta cotización (null = el de Tarifas).
  const [precioCementoPropio, setPrecioCementoPropio] = useState<string | null>(null);
  const precioCementoTarifa = num(formData.distancia_flete_km) <= KM_CEMENTO
    ? (vigentes.cemento_camion_hasta_60km ?? PRECIO_CEMENTO.hasta)
    : (vigentes.cemento_camion_mas_60km ?? PRECIO_CEMENTO.mas);
  const precioCemento = precioCementoPropio === null ? precioCementoTarifa : num(precioCementoPropio);

  // ---- Materiales: catálogo disponible y lista elegida
  const [catalogo, setCatalogo] = useState<CatalogoItem[]>([]);
  const [materiales, setMateriales] = useState<MaterialLista[]>([]);
  useEffect(() => {
    const cargar = async () => {
      try {
        const res = await fetch("/api/catalogo-tipos/?activo=true");
        if (res.ok) setCatalogo(await res.json());
      } catch {
        setError("No fue posible cargar los materiales. Recargue la página.");
      } finally {
        setCargandoCatalogo(false);
      }
    };
    cargar();
  }, []);
  const materialesValidos = useMemo(
    () => materiales.filter((m) => num(m.cantidad) > 0).map((m) => ({
      catalogo_id: m.catalogo_id, cantidad: num(m.cantidad),
      // Con tarifa de instalación en el catálogo se envía la de esta cotización (0 = no se instala); sin ella, no se envía nada.
      ...(Number(catalogo.find((c) => c.id === m.catalogo_id)?.mano_obra_m2 ?? 0) > 0 ? { mano_obra_m2: m.instala ? num(m.tarifa) : 0 } : {}),
    })),
    [materiales, catalogo]
  );

  // ---- Tarifas que se pueden ajustar solo en esta cotización, según el tipo de obra
  const [ajustes, setAjustes] = useState<Record<string, string>>({});
  const ajustesAplicables = [
    ...(esCasa ? [AJUSTE_MANO_OBRA] : []),
    ...(esCasa && num(formData.m2_vigas_vista) > 0 ? [AJUSTE_VIGAS] : []),
    ...(necesitaRadier ? [AJUSTE_DIAS_RADIER] : []),
    AJUSTE_RENDIMIENTO,
    AJUSTE_GANANCIA,
  ];
  const { ganancia_m2: gananciaPropia, ...tarifasPropias } = tarifasPersonalizadas(ajustes, vigentes, ajustesAplicables);
  const errorTarifas = ajustesAplicables.map((a) => errorAjuste(a, ajustes[a.clave] ?? "")).find(Boolean) ?? "";
  // Días de fabricación del radier: el de esta cotización si se cambió, si no el vigente (4 de fábrica).
  const diasRadier = tarifasPropias.dias_fabricacion_radier ?? vigentes.dias_fabricacion_radier ?? 4;

  // ---- Lo que se envía al servidor, igual al calcular y al guardar (solo datos completos y válidos)
  const parametros = {
    superficie_m2: num(formData.superficie_m2),
    m2_vigas_vista: num(formData.m2_vigas_vista),
    tipo_proyecto: formData.tipo_proyecto,
    modo_lista: true,
    materiales: materialesValidos,
    tarifas_personalizadas: tarifasPropias,
    ...(gananciaPropia !== undefined ? { ganancia_m2: gananciaPropia } : {}),
    modo_tarifas: true,
    n_trabajadores: Math.floor(num(nTrabajadores)),
    lleva_radier: necesitaRadier,
    tarifa_radier_m2: num(tarifaRadier),
    // Solo los traslados completos; el precio del litro es el que se muestra en pantalla (así lo calculado = lo guardado).
    traslados: TRASLADOS.filter((x) => (x.cemento
        ? Math.floor(num(traslados[x.tipo].dias)) > 0 && precioCemento > 0
        : x.camion
        ? traslados[x.tipo].dias !== "" && precioCamion > 0
        : traslados[x.tipo].combustible && traslados[x.tipo].dias !== "" && combustibles.precioDe(traslados[x.tipo].combustible) > 0))
      .map((x) => (x.cemento
        ? { tipo: x.tipo, dias: Math.floor(num(traslados[x.tipo].dias)), precio_litro: precioCemento }
        : x.camion
        ? { tipo: x.tipo, dias: Math.floor(num(traslados[x.tipo].dias)), precio_litro: precioCamion }
        : { tipo: x.tipo, combustible: traslados[x.tipo].combustible, dias: Math.floor(num(traslados[x.tipo].dias)), precio_litro: combustibles.precioDe(traslados[x.tipo].combustible) })),
  };
  // Los traslados de maestros y materiales son obligatorios (0 días si no se usan); el flete y el cemento son opcionales.
  const faltanTraslados = TRASLADOS.some((x) => !x.camion && !x.cemento && !parametros.traslados.some((t) => t.tipo === x.tipo));

  // El servidor recalcula el valor cada vez que cambian los datos (no mientras carga el catálogo).
  const { presupuesto, calculando, errorCalculo } = usePresupuesto(
    cargandoCatalogo ? null : { ...parametros, distancia_km: num(formData.distancia_flete_km) }
  );

  // ---- Guardar: el servidor vuelve a calcular todo con estos mismos datos.
  const guardar = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");

    const ed = erroresCliente();
    const porCampo: Record<string, string> = {};
    if (ed.nombre) porCampo.cliente_nombre = ed.nombre;
    if (ed.rut) porCampo.cliente_rut = ed.rut;
    if (ed.telefono) porCampo.cliente_telefono = ed.telefono;
    if (ed.direccion) porCampo.direccion_terreno = ed.direccion;
    if (fallar(porCampo)) return;
    if (num(formData.superficie_m2) <= 0) return setError("Los metros cuadrados deben ser mayores a 0.");
    if (necesitaRadier && num(tarifaRadier) <= 0) return setError("Elija el valor de la mano de obra del radier.");
    if (num(nTrabajadores) < 1) return setError("Indique la cantidad de trabajadores: la mano de obra se calcula por trabajador.");
    if (errorTarifas) return setError(errorTarifas);
    if (num(formData.distancia_flete_km) <= 0) return setError("Indique la distancia hasta el terreno para calcular el traslado.");
    if (faltanTraslados) return setError("Indique el combustible y los días de los traslados de maestros y materiales. Si alguno no se usa, escriba 0 días.");
    if (!presupuesto) return setError("Espere a que se calcule el valor de la obra antes de guardar.");

    setGuardando(true);
    try {
      const res = await fetch("/api/cotizaciones", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...formData, ...parametros, distancia_flete_km: num(formData.distancia_flete_km) }),
      });
      if (res.ok) return router.push("/dashboard/proyectos");
      const detalle = await res.json().catch(() => ({}));
      setError(`No fue posible guardar el proyecto: ${detalle.message || JSON.stringify(detalle)}`);
    } catch {
      setError("Sin conexión con el servidor. Intente nuevamente.");
    } finally {
      setGuardando(false);
    }
  };

  // Al aparecer un error de guardado se lleva a la vista (en el móvil la barra de guardar está lejos del paso de revisión).
  useEffect(() => {
    if (error) document.getElementById("error-guardar")?.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [error]);

  if (cargandoCatalogo) {
    return (
      <div className="max-w-6xl mx-auto">
        <EncabezadoPagina icono="documento" titulo="Nuevo proyecto" descripcion="Cargando los materiales y tarifas…" />
        <div className="mt-8"><FilasCargando filas={6} columnas={3} /></div>
      </div>
    );
  }

  // Datos de los que depende el valor y que todavía no se han ingresado
  const pendientes = [
    ...(num(formData.superficie_m2) <= 0 ? ["la superficie"] : []),
    ...(num(nTrabajadores) < 1 ? ["la cantidad de trabajadores"] : []),
    ...(num(formData.distancia_flete_km) <= 0 ? ["la distancia al terreno"] : []),
    ...(faltanTraslados ? ["el combustible y los días de cada traslado"] : []),
  ];

  // Avance de cada paso (solo presentación: la validación real sigue en `guardar`).
  const clienteOk = Object.keys(erroresCliente()).length === 0;
  const obraOk = num(formData.superficie_m2) > 0 && (!necesitaRadier || num(tarifaRadier) > 0);
  const manoObraOk = num(nTrabajadores) >= 1;
  const trasladosOk = num(formData.distancia_flete_km) > 0 && !faltanTraslados;
  const materialesOk = materialesValidos.length > 0;
  const tarifasOk = !errorTarifas;
  const faltan = [
    ...(clienteOk ? [] : ["los datos del cliente (nombre y dirección)"]),
    ...(obraOk ? [] : [necesitaRadier && num(formData.superficie_m2) > 0 ? "el valor de la mano de obra del radier" : "la superficie"]),
    ...(manoObraOk ? [] : ["la cantidad de trabajadores"]),
    ...(trasladosOk ? [] : ["la distancia y los traslados"]),
    ...(tarifasOk ? [] : ["corregir las tarifas de esta cotización"]),
  ];
  const listo = faltan.length === 0 && !!presupuesto;
  const resumen = { presupuesto, calculando, errorCalculo, pendientes };

  return (
    <form onSubmit={guardar} noValidate className="max-w-6xl mx-auto pb-24 lg:pb-0">
      <EncabezadoPagina icono="documento" titulo="Nuevo proyecto"
        descripcion="Complete los pasos en orden: cada uno alimenta al siguiente y el valor de la obra se actualiza al costado." />

      <div className="mt-8 grid items-start gap-x-10 gap-y-8 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <ol className="superficie min-w-0">
          {/* Paso 1: cliente y terreno */}
          <Paso n={1} titulo="Cliente y terreno" completo={clienteOk}>
            <PasoCliente datos={formData} errores={errores} setCampo={setCampo} validar={validarCliente} />
          </Paso>

          {/* Paso 2: tipo de obra y superficie (definen todas las tarifas por m²) */}
          <Paso n={2} titulo="Tipo de obra y superficie" completo={obraOk}>
            <div className="grid gap-3 sm:grid-cols-2" role="radiogroup" aria-label="Tipo de proyecto">
              {[
                { v: "CASA", t: "Casa", d: "Vivienda prefabricada completa" },
                { v: "SOLO_RADIER", t: "Solo radier", d: "Losa de hormigón únicamente" },
              ].map((o) => {
                const activo = formData.tipo_proyecto === o.v;
                return (
                  <button key={o.v} type="button" role="radio" aria-checked={activo} onClick={() => setCampo("tipo_proyecto", o.v)}
                    className={`flex min-h-11 items-start gap-3 rounded-md border p-3 text-left cursor-pointer ${
                      activo ? "border-blue-800 bg-blue-50 ring-1 ring-blue-800" : "border-slate-300 bg-white hover:border-slate-400"}`}>
                    <span aria-hidden className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border ${activo ? "border-blue-800 bg-blue-800 text-white" : "border-slate-400"}`}>
                      {activo && <Icono nombre="check" className="h-3 w-3" />}
                    </span>
                    <span>
                      <span className="block font-semibold text-slate-900">{o.t}{activo && <span className="sr-only"> (elegido)</span>}</span>
                      <span className="block text-sm text-slate-600">{o.d}</span>
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="grid gap-5 sm:grid-cols-2">
              <NumberField label="Superficie" name="superficie_m2" value={formData.superficie_m2} onChange={setCampo}
                step="0.5" suffix="m²" required max={10000} error={errores.superficie_m2} onBlur={() => exigir("superficie_m2", formData.superficie_m2)} help="Con la superficie se calculan la mano de obra y el margen de la empresa." />
              {esCasa && (
                <NumberField label="Superficie con vigas a la vista" name="m2_vigas_vista" value={formData.m2_vigas_vista}
                  onChange={setCampo} suffix="m²" max={10000} help="Se paga un adicional por cada m² con vigas a la vista, a cada trabajador (valor en la sección Tarifas)." />
              )}
            </div>

            {/* Radier o base: suma 4 días y su mano de obra */}
            <div className="space-y-3 border-t border-slate-200 pt-4">
              {esCasa ? (
                <label className="flex min-h-11 cursor-pointer items-start gap-3">
                  <input type="checkbox" className="!w-5 !min-h-0 mt-0.5 h-5" checked={llevaRadier} onChange={(e) => setLlevaRadier(e.target.checked)} />
                  <span>
                    <strong className="text-slate-900">El terreno no tiene radier ni base: lo construye la empresa</strong>
                    <span className="block text-sm text-slate-600">Se paga su mano de obra por m² y se suman 4 días de fabricación al traslado de maestros.</span>
                  </span>
                </label>
              ) : (
                <p className="text-sm text-slate-700"><strong>Radier:</strong> se paga su mano de obra por m² y se suman 4 días de fabricación al traslado de maestros.</p>
              )}
              {necesitaRadier && (
                <div className="max-w-xs">
                  <label htmlFor="tarifa_radier" className={labelCls}>Mano de obra del radier (por trabajador)</label>
                  <select id="tarifa_radier" value={tarifaRadier} onChange={(e) => { setTarifaRadier(e.target.value); limpiar("tarifa_radier"); }}
                    onBlur={() => exigir("tarifa_radier", tarifaRadier)} className={inputCls}
                    aria-invalid={errores.tarifa_radier ? true : undefined} aria-describedby={errores.tarifa_radier ? "tarifa_radier-error" : undefined}>
                    <option value="" disabled>Elija el valor por m²</option>
                    <option value="35000">$35.000 por m²</option>
                    <option value="38000">$38.000 por m²</option>
                  </select>
                  <ErrorCampo id="tarifa_radier" texto={errores.tarifa_radier} />
                </div>
              )}
            </div>
            {esCasa && (
              <p className={notaCls}>
                El relleno de estabilizado no se incluye en esta etapa: se mide durante la visita al terreno y se agrega
                posteriormente desde el listado de proyectos.
              </p>
            )}
          </Paso>

          {/* Paso 3: trabajadores (la mano de obra depende de la superficie y del radier ya indicados) */}
          <Paso n={3} titulo="Mano de obra" completo={manoObraOk}>
            <p className="text-slate-700">
              A cada trabajador se le paga por m² según las tarifas vigentes (casa, vigas a la vista, radier o base y OSB Smartside Lap).
              Sin la cantidad de trabajadores no se puede calcular la mano de obra.
            </p>
            <div className="grid gap-5 sm:grid-cols-2">
              <NumberField label="Cantidad de trabajadores" name="n_trabajadores" value={nTrabajadores}
                onChange={(_, v) => { setNTrabajadores(v); limpiar("n_trabajadores"); }} step="1" max={100} required
                error={errores.n_trabajadores} onBlur={() => exigir("n_trabajadores", nTrabajadores)} />
            </div>
            {presupuesto && presupuesto.manoObraDetalle.length > 0 && (
              <ul className="divide-y divide-slate-200 border-y border-slate-200">
                {presupuesto.manoObraDetalle.map((m, i) => (
                  <li key={i} className="flex items-start justify-between gap-3 py-3">
                    <div>
                      <div className="font-semibold text-slate-900">{m.concepto}</div>
                      <div className="text-sm text-slate-600">
                        {m.m2.toLocaleString("es-CL")} m² × {clp(m.tarifa)} × {m.trabajadores} {m.trabajadores === 1 ? "trabajador" : "trabajadores"}
                      </div>
                    </div>
                    <span className="whitespace-nowrap font-semibold tabular-nums">{clp(m.subtotal)}</span>
                  </li>
                ))}
              </ul>
            )}
            <p className="flex justify-between font-semibold">
              <span>Total de mano de obra</span>
              <span className="tabular-nums">{presupuesto ? clp(presupuesto.manoObra) : "—"}</span>
            </p>
          </Paso>

          {/* Paso 4: traslados. Misma distancia para todos; combustible y días propios de cada uno */}
          <Paso n={4} titulo="Traslados" completo={trasladosOk}>
            <PasoTraslados
              distancia={formData.distancia_flete_km} setCampo={setCampo} errores={errores} exigir={exigir}
              traslados={traslados} setTraslado={setTraslado} combustibles={combustibles}
              diasExtraMaestros={necesitaRadier ? diasRadier : 0}
              precioCamion={precioCamion} setPrecioCamion={setPrecioCamion} fleteVigente={vigentes.flete_camion_dia ?? PRECIO_CAMION_DIA}
              cemento={{ tarifa: precioCementoTarifa, propio: precioCementoPropio, setPropio: setPrecioCementoPropio, precio: precioCemento }}
              total={presupuesto && presupuesto.traslado.lineas.length ? presupuesto.traslado.costo : null}
            />
          </Paso>

          {/* Paso 5: materiales */}
          <Paso n={5} titulo="Materiales" completo={materialesOk}>
            <PasoMateriales catalogo={catalogo} materiales={materiales} setMateriales={setMateriales} presupuesto={presupuesto} />
          </Paso>

          {/* Paso 6: tarifas propias de esta cotización (opcional) */}
          <Paso n={6} titulo="Tarifas de esta cotización" completo={tarifasOk} opcional>
            <TarifasCotizacion ajustes={ajustesAplicables} vigentes={vigentes} valores={ajustes}
              onCambiar={(clave, texto) => setAjustes((prev) => ({ ...prev, [clave]: texto }))} />
          </Paso>

          {/* Paso 7: revisión y guardado */}
          <Paso n={7} titulo="Revisión" completo={listo} ultimo>
            {error && <div id="error-guardar" role="alert" className="border-l-2 border-red-600 pl-3 font-semibold text-red-800">{error}</div>}
            {faltan.length > 0 ? (
              <div className={notaCls}>
                <p className="font-semibold">Antes de guardar falta:</p>
                <ul className="mt-1 list-disc pl-5">{faltan.map((f) => <li key={f}>{f}</li>)}</ul>
              </div>
            ) : (
              <p className="text-slate-700">Los datos están completos. Revise el valor de la obra y guarde el proyecto: el servidor vuelve a calcularlo al guardar.</p>
            )}
            <div className="flex flex-wrap gap-3">
              <button type="submit" disabled={guardando || !presupuesto} className={BTN_PRIMARIO}>
                {guardando ? "Guardando…" : "Guardar proyecto"}
              </button>
              <button type="button" onClick={() => router.push("/dashboard/proyectos")} className={BTN_SECUNDARIO}>Cancelar</button>
            </div>
          </Paso>
        </ol>

        {/* Columna de totales (escritorio): fija al desplazarse */}
        <aside aria-label="Valor de la obra" className="hidden lg:sticky lg:top-6 lg:block lg:max-h-[calc(100dvh-3rem)] lg:overflow-y-auto">
          <Resumen {...resumen} />
        </aside>
      </div>

      {/* Pantallas pequeñas: total siempre visible y el desglose en una hoja */}
      <BarraMovil {...resumen} guardando={guardando} />
    </form>
  );
}
