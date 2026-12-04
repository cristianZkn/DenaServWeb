"""Vencimiento de cotizaciones sin primer pago (core/servicios/vigencia.py)."""
from datetime import timedelta
from io import StringIO
from unittest import mock

from django.core.management import call_command
from django.test import TestCase
from django.utils import timezone

from ..servicios import vigencia
from ..models import BitacoraAvance, ContratoNotarial, Cotizacion, HitoPago, RegistroAuditoria, Usuario


class VigenciaTests(TestCase):
    def setUp(self):
        self.u = Usuario.objects.create(rut="11111111-1", nombre_completo="Ana Admin", email="a@d.cl", rol="ADMIN")
        vigencia._ultima = 0.0

    def cot(self, codigo, estado="BORRADOR", vence=-1, hito=None):
        c = Cotizacion.objects.create(codigo_cotizacion=codigo, cliente_nombre="Cliente " + codigo, direccion_terreno="x", superficie_m2=50,
                                      costo_total=1000000, estado=estado, usuario=self.u)
        Cotizacion.objects.filter(pk=c.pk).update(vence_el=timezone.now() + timedelta(days=vence))
        for fase, est, abonado in ([("ANTICIPO_40", hito, 400000 if hito else 0)] if hito else [("ANTICIPO_40", "PENDIENTE", 0)]):
            HitoPago.objects.create(cotizacion=c, fase=fase, porcentaje=40, monto_pago=400000, estado=est, monto_abonado=abonado)
        return c

    def test_al_crear_vence_a_los_20_dias(self):
        c = Cotizacion.objects.create(codigo_cotizacion="N", cliente_nombre="x", direccion_terreno="x", superficie_m2=1, usuario=self.u)
        self.assertEqual(c.vence_el, c.fecha_creacion + timedelta(days=20))

    def test_pago_anulado_renueva_la_vigencia_y_nunca_se_purga_con_contrato_o_bitacora(self):
        from ..servicios.pagos_obra import ServicioPagos
        c = self.cot("COT-ANULADA")
        Cotizacion.objects.filter(pk=c.pk).update(fecha_creacion=timezone.now() - timedelta(days=60))
        srv, hito = ServicioPagos.por_defecto(), c.hitos_pago.get()
        srv.registrar_abono(hito.id, 400000, "EFECTIVO", None, "", None, None)  # pagado: ACEPTADA, ya no vence
        c.refresh_from_db()
        self.assertEqual((c.estado, c.vence_el), ("FINALIZADA", None))  # el único hito está pagado
        srv.anular_abono(hito.registros.get().id, forzar=True)
        c.refresh_from_db()
        self.assertEqual(c.estado, "BORRADOR")
        self.assertAlmostEqual((c.vence_el - timezone.now()).days, 20, delta=1)
        Cotizacion.objects.filter(pk=c.pk).update(vence_el=timezone.now() - timedelta(days=1))
        hito.registros.create(monto=1, metodo="EFECTIVO", fecha=timezone.localdate())  # fila en el libro sin hito abonado
        self.assertEqual(vigencia.purgar_cotizaciones_vencidas(), 0)
        c.delete()
        k1, k2 = self.cot("COT-CONTRATO"), self.cot("COT-BITACORA")
        ContratoNotarial.objects.create(cotizacion=k1, contenido=b"x")
        BitacoraAvance.objects.create(cotizacion=k2, porcentaje=1)
        self.assertEqual(vigencia.purgar_cotizaciones_vencidas(), 0)
        self.assertEqual(Cotizacion.objects.filter(pk__in=[k1.pk, k2.pk]).count(), 2)

    def test_vencida_sin_pagos_se_elimina_y_deja_huella(self):
        c = self.cot("COT-VENCIDA")
        self.assertEqual(vigencia.purgar_cotizaciones_vencidas(), 1)
        self.assertFalse(Cotizacion.objects.filter(pk=c.pk).exists())
        self.assertFalse(HitoPago.objects.exists())
        reg = RegistroAuditoria.objects.get(accion="ELIMINAR", entidad="Cotizacion", entidad_id=c.pk)
        self.assertIsNone(reg.usuario)
        self.assertIn("COT-VENCIDA", reg.detalle)
        self.assertIn("Vencida: sin primer pago", reg.detalle)

    def test_vigente_y_con_pagos_o_otro_estado_se_conservan(self):
        conservadas = [self.cot("VIGENTE", vence=3), self.cot("ABONADA", hito="ABONADO"), self.cot("PAGADA", hito="PAGADO"),
                       self.cot("ACEPTADA", estado="ACEPTADA", hito="PAGADO"), self.cot("FINAL", estado="FINALIZADA", hito="PAGADO")]
        self.assertEqual(vigencia.purgar_cotizaciones_vencidas(), 0)
        self.assertEqual(Cotizacion.objects.count(), len(conservadas))
        self.assertFalse(RegistroAuditoria.objects.filter(accion="ELIMINAR").exists())

    def test_una_pasada_por_hora(self):
        with mock.patch.object(vigencia, "purgar_cotizaciones_vencidas") as p:
            vigencia.purgar_si_toca()
            vigencia.purgar_si_toca()
        self.assertEqual(p.call_count, 1)

    def test_un_fallo_no_rompe_la_consulta(self):
        with mock.patch.object(vigencia, "purgar_cotizaciones_vencidas", side_effect=RuntimeError("bd")):
            vigencia.purgar_si_toca()  # no lanza

    def test_el_listado_purga_y_el_comando_tambien(self):
        from django.test import Client
        from ..api import create_jwt_token
        self.cot("LISTADO")
        r = Client().get("/api/cotizaciones/", HTTP_AUTHORIZATION=f"Bearer {create_jwt_token(self.u)}")
        self.assertEqual((r.status_code, r.json()["items"]), (200, []))
        self.cot("COMANDO")
        salida = StringIO()
        call_command("purgar_cotizaciones", stdout=salida)
        self.assertIn("eliminadas: 1", salida.getvalue())
