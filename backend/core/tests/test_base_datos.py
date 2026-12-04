"""Base de datos: restricciones, consultas eficientes, respaldo y datos de prueba."""
import base64
import os
import tempfile
from datetime import timedelta
from unittest import mock

from django.core.cache import cache
from django.core.management import call_command
from django.core.management.base import CommandError
from django.db import connection, IntegrityError, transaction
from django.test import override_settings, TestCase, TransactionTestCase
from django.test.utils import CaptureQueriesContext
from django.utils import timezone

from ..api import create_jwt_token
from ..dominio import reglas
from ..models import CatalogoTipo, Cotizacion, DetalleRegistro, HitoPago, ObraEjecucion, Proveedor, Usuario


class RestriccionesYVistasTests(TestCase):
    def test_la_base_rechaza_datos_invalidos(self):
        u = Usuario.objects.create(rut="11111111-1", nombre_completo="Ana", email="a@d.cl")
        for campos in ({"superficie_m2": 0}, {"estado": "INVENTADO"}, {"costo_total": -1}):
            with self.assertRaises(IntegrityError), transaction.atomic():
                Cotizacion.objects.create(**{"codigo_cotizacion": "X", "cliente_nombre": "C", "direccion_terreno": "D", "superficie_m2": 10, "usuario": u, **campos})
        cot = Cotizacion.objects.create(codigo_cotizacion="OK", cliente_nombre="C", direccion_terreno="D", superficie_m2=10, usuario=u)
        with self.assertRaises(IntegrityError), transaction.atomic():
            HitoPago.objects.create(cotizacion=cot, fase="X", porcentaje=150, monto_pago=1)
        with self.assertRaises(IntegrityError), transaction.atomic():
            ObraEjecucion.objects.create(cotizacion=cot, porcentaje_avance_real=101)

    def test_vistas_de_reportes(self):
        u = Usuario.objects.create(rut="11111111-1", nombre_completo="Ana", email="a@d.cl")
        cot = Cotizacion.objects.create(codigo_cotizacion="V-1", cliente_nombre="C", direccion_terreno="D", superficie_m2=10, usuario=u,
                                        costo_materiales=500000, costo_mano_obra=200000, costo_flete=50000, costo_total=1190000)
        hito = HitoPago.objects.create(cotizacion=cot, fase="ANTICIPO_40", porcentaje=40, monto_pago=476000, monto_abonado=476000)
        DetalleRegistro.objects.create(hito=hito, monto=476000, metodo="TRANSFERENCIA")
        with connection.cursor() as c:
            c.execute("SELECT neto, ganancia_neta, monto_cobrado, creado_por FROM vista_cotizacion_resumen WHERE codigo_cotizacion='V-1'")
            neto, ganancia, cobrado, autor = c.fetchone()
            c.execute("SELECT SUM(ganancia_neta) FROM vista_ganancia_trimestral")
            total_ganancia = c.fetchone()[0]
            c.execute("SELECT monto FROM vista_pagos_mensuales WHERE metodo='TRANSFERENCIA'")
            pagos = c.fetchone()[0]
        self.assertEqual((neto, ganancia, cobrado, autor), (1000000, 369748, 476000, "Ana"))   # (1.190.000 - 750.000) / 1,19
        self.assertEqual((total_ganancia, pagos), (369748, 476000))


class RendimientoTests(TestCase):
    """Que las consultas no crezcan con la cantidad de filas (N+1) y que no se lean los bytes de las fotos al listar."""

    def setUp(self):
        cache.clear()
        self.u = Usuario.objects.create(rut="12345678-9", nombre_completo="A", email="a@d.cl", google_id="g1", activo=True)
        self.h = {"HTTP_AUTHORIZATION": f"Bearer {create_jwt_token(self.u)}"}

    def _cotizaciones(self, n):
        prov = Proveedor.objects.create(rut_empresa=f"P{n}-{Cotizacion.objects.count()}", razon_social="Prov")
        base = CatalogoTipo.objects.create(categoria="BASE_TERRENO", nombre="Base", unidad_medida="M2", proveedor=prov, precio_base_unitario=100)
        for i in range(n):
            Cotizacion.objects.create(codigo_cotizacion=f"COT-R{Cotizacion.objects.count()}{i}", cliente_nombre="Ana", direccion_terreno="Calle 1234",
                                      superficie_m2=50, costo_total=100, usuario=self.u, base_terreno=base, revestimiento=base)

    def test_listar_cotizaciones_usa_las_mismas_consultas_con_pocas_o_muchas_filas(self):
        self._cotizaciones(1)
        with CaptureQueriesContext(connection) as pocas:
            self.assertEqual(self.client.get("/api/cotizaciones/", **self.h).json()["total"], 1)
        self._cotizaciones(6)
        with CaptureQueriesContext(connection) as muchas:
            self.assertEqual(self.client.get("/api/cotizaciones/", **self.h).json()["total"], 7)
        self.assertEqual(len(muchas), len(pocas))

    def test_estadisticas_usan_las_mismas_consultas_con_pocas_o_muchas_filas(self):
        # Un campo diferido que lea ganancia_neta (p. ej. iva_pct) haría una consulta por cotización y el gráfico no terminaría de cargar.
        anio = timezone.localdate().year
        self._cotizaciones(1)
        self.client.get("/api/cotizaciones/estadisticas/", {"anio": anio}, **self.h)  # la primera llamada además purga las vencidas
        with CaptureQueriesContext(connection) as pocas:
            self.client.get("/api/cotizaciones/estadisticas/", {"anio": anio}, **self.h)
        self._cotizaciones(6)
        with CaptureQueriesContext(connection) as muchas:
            r = self.client.get("/api/cotizaciones/estadisticas/", {"anio": anio}, **self.h).json()
        self.assertEqual(sum(t["creados"] for t in r["trimestres"]), 7)
        self.assertEqual(len(muchas), len(pocas))

    def test_listado_paginado_con_filtros_en_el_servidor(self):
        self._cotizaciones(7)
        url = "/api/cotizaciones/"
        r = self.client.get(url, {"por_pagina": 3, "pagina": 3}, **self.h).json()
        self.assertEqual((r["total"], r["pagina"], len(r["items"])), (7, 3, 1))
        self.assertEqual(self.client.get(url, {"por_pagina": 3, "pagina": 99}, **self.h).json()["pagina"], 3)  # fuera de rango: la última
        # estado y búsqueda
        primera = Cotizacion.objects.order_by("id").first()
        Cotizacion.objects.filter(pk=primera.pk).update(estado="ACEPTADA", cliente_nombre="Rosa Unica")
        r = self.client.get(url, {"estado": "ACEPTADA"}, **self.h).json()
        self.assertEqual([c["id"] for c in r["items"]], [primera.pk])
        self.assertEqual((r["conteos"]["ACEPTADA"], r["conteos"]["TODOS"], r["resumen"]["TODOS"]), (1, 7, 7))
        self.assertEqual(self.client.get(url, {"buscar": "unica"}, **self.h).json()["total"], 1)
        self.assertEqual(self.client.get(url, {"estado": "OTRO"}, **self.h).status_code, 400)
        # periodo: `hasta` no se incluye; el resumen del encabezado no se filtra
        Cotizacion.objects.filter(pk=primera.pk).update(fecha_creacion=timezone.now() - timedelta(days=40))
        desde = (timezone.now() - timedelta(days=10)).isoformat()
        r = self.client.get(url, {"desde": desde}, **self.h).json()
        self.assertEqual((r["total"], r["conteos"]["TODOS"], r["resumen"]["TODOS"]), (6, 6, 7))
        self.assertEqual(self.client.get(url, {"hasta": desde}, **self.h).json()["total"], 1)

    def test_mantenimiento_solo_con_la_llave_del_planificador(self):
        with override_settings(CRON_TOKEN="secreto"),                 mock.patch("core.api.mantenimiento.vigencia.purgar_si_toca") as purga,                 mock.patch("core.api.mantenimiento.combustibles.listar", side_effect=ValueError("CNE caída")):
            self.assertEqual(self.client.post("/api/mantenimiento/", HTTP_X_CRON_TOKEN="otro").status_code, 401)
            r = self.client.post("/api/mantenimiento/", HTTP_X_CRON_TOKEN="secreto")
        self.assertEqual((r.status_code, r.json()), (200, {"purga": "ok", "combustibles": "CNE caída"}))  # un fallo no frena lo demás
        purga.assert_called_once()

    def test_los_listados_publicos_no_leen_los_bytes_de_las_fotos(self):
        png = base64.b64encode(b"\x89PNG\r\n\x1a\n" + b"0" * 64).decode()
        h = self.h
        pid = self.client.post("/api/portafolio/", {"titulo": "Casa 54 m²", "imagenes": [f"data:image/png;base64,{png}"]}, content_type="application/json", **h).json()["id"]
        self.client.post("/api/catalogo-casas/", {"nombre": "Modelo", "imagenes": [f"data:image/png;base64,{png}"]}, content_type="application/json", **h)
        for url in ("/api/portafolio/", "/api/catalogo-casas/"):
            with CaptureQueriesContext(connection) as q:
                r = self.client.get(url).json()
            self.assertEqual(len(r[0]["imagenes"]), 1)
            self.assertFalse(any('"contenido"' in c["sql"] for c in q.captured_queries), url)

    def test_calcular_no_consulta_una_vez_por_material(self):
        prov = Proveedor.objects.create(rut_empresa="PM-1", razon_social="Prov")
        mats = [CatalogoTipo.objects.create(categoria="OTRO", nombre=f"M{i}", unidad_medida="UN", proveedor=prov, precio_base_unitario=1000, etapa_obra="ETAPA_1") for i in range(8)]
        def calcular(n):
            cuerpo = {"superficie_m2": 40, "distancia_km": 10, "materiales": [{"catalogo_id": m.id, "cantidad": 1} for m in mats[:n]]}
            with CaptureQueriesContext(connection) as q:
                self.assertEqual(self.client.post("/api/cotizaciones/calcular", cuerpo, content_type="application/json", **self.h).status_code, 200)
            return len(q)
        self.assertEqual(calcular(1), calcular(8))


class RespaldoTests(TransactionTestCase):  # vaciar la base (flush) no puede correr dentro de la transacción de TestCase
    def test_respaldo_y_restauracion_conservan_los_datos(self):
        admin = Usuario.objects.create(rut="11111111-1", nombre_completo="Ana", email="a@d.cl")
        Proveedor.objects.create(rut_empresa="76.086.428-5", razon_social="Proveedor Uno")
        cot = Cotizacion.objects.create(codigo_cotizacion="COT-1", cliente_nombre="Cliente", direccion_terreno="Calle 1", superficie_m2=50,
                                        costo_total=1000000, usuario=admin)
        hito = HitoPago.objects.create(cotizacion=cot, fase="ANTICIPO_40", porcentaje=40, monto_pago=400000)
        DetalleRegistro.objects.create(hito=hito, monto=100000, comprobante=b"\x89PNG-prueba", comprobante_mime="image/png")
        with tempfile.TemporaryDirectory() as d:
            archivo = os.path.join(d, "respaldo.json.gz")
            call_command("respaldar_bd", salida=archivo, stdout=open(os.devnull, "w"))
            with self.assertRaises(CommandError):                               # no pisa una base con datos sin permiso
                call_command("restaurar_bd", archivo)
            call_command("restaurar_bd", archivo, reemplazar=True, stdout=open(os.devnull, "w"))
        self.assertEqual(Cotizacion.objects.get().codigo_cotizacion, "COT-1")
        self.assertEqual(Proveedor.objects.count(), 1)
        self.assertEqual(bytes(DetalleRegistro.objects.get().comprobante), b"\x89PNG-prueba")


class SembrarDatosTests(TestCase):
    def test_siembra_con_historia_de_12_meses_y_se_limpia(self):
        with self.assertRaises(CommandError):                                   # sin el indicador no corre (el .env puede ser producción)
            call_command("sembrar_datos")
        sal = open(os.devnull, "w")
        call_command("sembrar_datos", base_de_pruebas=True, cantidad=520, stdout=sal)
        self.assertEqual(Cotizacion.objects.filter(codigo_cotizacion__startswith="SIM-").count(), 520)
        fechas = Cotizacion.objects.values_list("fecha_creacion", flat=True)
        self.assertGreaterEqual((max(fechas) - min(fechas)).days, 330)
        self.assertEqual(set(Cotizacion.objects.values_list("estado", flat=True)), {"BORRADOR", "ACEPTADA", "FINALIZADA"})
        for cot in Cotizacion.objects.prefetch_related("hitos_pago")[:60]:      # el estado siempre sale de los pagos
            self.assertEqual(cot.estado, reglas.estado_segun_pagos(list(cot.hitos_pago.all())))
            self.assertEqual(sum(h.monto_pago for h in cot.hitos_pago.all()), cot.costo_total)
        with self.assertRaises(CommandError):                                   # no siembra dos veces
            call_command("sembrar_datos", base_de_pruebas=True, stdout=sal)
        call_command("sembrar_datos", base_de_pruebas=True, limpiar=True, stdout=sal)
        self.assertFalse(Cotizacion.objects.exists())
