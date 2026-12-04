"""Pagos: hitos, abonos, libro de pagos, avance de obra y contrato."""
import base64

from django.core.cache import cache
from django.test import Client, TestCase

from ..api import create_jwt_token
from ..dominio.validadores import contenido_coincide
from ..models import Cotizacion, HitoPago, ObraEjecucion, PortafolioProyecto, Usuario


class PagosEstadosPortafolioTests(TestCase):
    def setUp(self):
        u = Usuario.objects.create(rut="7-7", nombre_completo="P", email="p@d.cl")
        self.c, self.h = Client(), {"HTTP_AUTHORIZATION": f"Bearer {create_jwt_token(u)}"}
        self.cot = self.c.post("/api/cotizaciones/", {"cliente_nombre": "Cliente Pagos", "direccion_terreno": "Calle Uno 1",
                               "superficie_m2": 40}, content_type="application/json", **self.h).json()
        self.hitos = list(HitoPago.objects.filter(cotizacion_id=self.cot["id"]).order_by("id"))

    def pagar(self, hito, **body):
        return self.c.patch(f"/api/hitos-pago/{hito.id}/", body, content_type="application/json", **self.h)

    def estado(self, nuevo):
        return self.c.patch(f"/api/cotizaciones/{self.cot['id']}/estado", {"estado": nuevo},
                            content_type="application/json", **self.h)

    def test_pago_parcial_calcula_deuda_y_se_completa(self):
        h = self.hitos[0]
        r = self.pagar(h, pago_completo=False, monto_abonado=1000).json()
        self.assertEqual((r["estado"], r["monto_abonado"]), ("ABONADO", 1000))
        self.assertEqual(r["monto_pendiente"], float(h.monto_pago) - 1000)
        r = self.pagar(h, pago_completo=True).json()
        self.assertEqual((r["estado"], r["monto_pendiente"]), ("PAGADO", 0))

    def test_edicion_rechaza_vigas_mayores_a_la_superficie_y_ajustes_desmedidos(self):
        url = f"/api/cotizaciones/{self.cot['id']}/"
        patch = lambda body: self.c.patch(url, body, content_type="application/json", **self.h).status_code
        self.assertEqual(patch({"m2_vigas_vista": 41}), 400)       # superficie = 40
        self.assertEqual(patch({"ajuste_monto": 2_000_000_000}), 422)
        self.assertEqual(patch({"ganancia_m2": -1}), 422)
        self.assertEqual(patch({"m2_vigas_vista": 10}), 200)

    def test_monto_parcial_fuera_de_rango(self):
        h = self.hitos[0]
        self.assertEqual(self.pagar(h, pago_completo=False, monto_abonado=float(h.monto_pago) + 1).status_code, 400)
        self.assertEqual(self.pagar(h, pago_completo=False).status_code, 400)

    def estado_actual(self):
        return Cotizacion.objects.get(id=self.cot["id"]).estado

    def avance(self):
        return float(ObraEjecucion.objects.get(cotizacion_id=self.cot["id"]).porcentaje_avance_real)

    def test_estado_automatico_segun_pagos(self):
        self.assertEqual(self.cot["estado"], "BORRADOR")                       # al crearse: Cotizado
        self.pagar(self.hitos[0], pago_completo=False, monto_abonado=1)        # anticipo con saldo pendiente
        self.assertEqual(self.estado_actual(), "BORRADOR")                     # sigue Cotizado hasta pagar todo el 40 %
        self.pagar(self.hitos[0], pago_completo=True)
        self.assertEqual(self.estado_actual(), "ACEPTADA")                     # anticipo completo: En ejecución
        self.pagar(self.hitos[1], pago_completo=True)
        self.assertEqual(self.estado_actual(), "ACEPTADA")                     # faltan pagos: sigue en ejecución
        self.pagar(self.hitos[2], pago_completo=True)
        self.assertEqual(self.estado_actual(), "FINALIZADA")                   # todos pagados: Obra terminada
        self.assertEqual(self.avance(), 100)

    def test_el_estado_no_se_cambia_a_mano(self):
        self.assertEqual(self.estado("FINALIZADA").status_code, 409)
        self.assertEqual(self.estado("ACEPTADA").status_code, 409)
        self.assertEqual(self.estado("BORRADOR").status_code, 200)             # el que ya corresponde se acepta
        self.pagar(self.hitos[0], pago_completo=True)
        self.assertEqual(self.estado("ACEPTADA").status_code, 200)
        self.assertEqual(self.estado("FINALIZADA").status_code, 409)
        self.assertEqual(self.estado_actual(), "ACEPTADA")

    def test_anular_pagos_devuelve_el_estado(self):
        self.pagar(self.hitos[0], pago_completo=True)
        self.pagar(self.hitos[0], estado="PENDIENTE")
        self.assertEqual(self.estado_actual(), "BORRADOR")

    def test_progreso_filtros_buscar_y_porcentaje(self):
        self.pagar(self.hitos[0], pago_completo=True)
        obra = ObraEjecucion.objects.get(cotizacion_id=self.cot["id"])
        self.c.patch(f"/api/obras/{obra.id}/", {"porcentaje_avance_real": 35}, content_type="application/json", **self.h)
        url = "/api/cotizaciones/progreso/"
        nombre = Cotizacion.objects.get(id=self.cot["id"]).cliente_nombre
        self.assertEqual(len(self.c.get(url, **self.h).json()), 1)                       # sin parámetros: igual que antes
        self.assertEqual(len(self.c.get(url, {"buscar": nombre[:3].lower()}, **self.h).json()), 1)
        self.assertEqual(self.c.get(url, {"buscar": "zzz-no-existe"}, **self.h).json(), [])
        self.assertEqual(self.c.get(url, {"buscar": "' OR 1=1 --"}, **self.h).json(), [])
        self.assertEqual(len(self.c.get(url, {"pct_min": 35, "pct_max": 35}, **self.h).json()), 1)
        self.assertEqual(self.c.get(url, {"pct_min": 36}, **self.h).json(), [])
        self.assertEqual(self.c.get(url, {"pct_max": 34}, **self.h).json(), [])
        for malo in ({"pct_min": 50, "pct_max": 10}, {"pct_min": -1}, {"pct_max": 101}, {"pct_min": "x"}, {"buscar": "a" * 61}):
            self.assertIn(self.c.get(url, malo, **self.h).status_code, (400, 422), malo)

    def test_progreso_solo_obras_en_ejecucion(self):
        self.assertEqual(self.c.get("/api/cotizaciones/progreso/", **self.h).json(), [])
        self.pagar(self.hitos[0], pago_completo=True)
        obra = ObraEjecucion.objects.get(cotizacion_id=self.cot["id"])
        self.c.patch(f"/api/obras/{obra.id}/", {"porcentaje_avance_real": 35}, content_type="application/json", **self.h)
        p = self.c.get("/api/cotizaciones/progreso/", **self.h).json()
        self.assertEqual([(x["id"], x["avance"]) for x in p], [(self.cot["id"], 35)])

    # ---- bitácora y coherencia entre pagos y avance
    def bitacora(self, pct, comentario="Avance de radier", **extra):
        return self.c.post(f"/api/cotizaciones/{self.cot['id']}/bitacora/", {"porcentaje": pct, "comentario": comentario, **extra},
                           content_type="application/json", **self.h)

    def test_sin_pagos_no_hay_avance(self):
        r = self.bitacora(10)
        self.assertEqual(r.status_code, 409)
        self.assertIn("anticipo", r.json()["message"])

    def test_avance_limitado_por_los_pagos(self):
        self.pagar(self.hitos[0], pago_completo=True)                           # solo el anticipo (40 %)
        self.assertEqual(self.bitacora(50).status_code, 409)                   # 50 % exige el 2.º pago
        self.assertEqual(self.bitacora(30).status_code, 200)
        self.assertEqual(self.avance(), 30)
        self.assertEqual(self.bitacora(20).status_code, 409)                   # no retrocede
        self.pagar(self.hitos[1], pago_completo=True)
        self.assertEqual(self.avance(), 50)                                    # el 2.º pago sube el avance al 50 %
        self.assertEqual(self.bitacora(99).status_code, 200)
        self.assertEqual(self.bitacora(100).status_code, 409)                  # 100 % exige el último pago
        self.pagar(self.hitos[2], pago_completo=True)
        self.assertEqual(self.avance(), 100)

    def test_no_se_anula_un_pago_que_respalda_el_avance(self):
        self.pagar(self.hitos[0], pago_completo=True)
        self.pagar(self.hitos[1], pago_completo=True)
        self.bitacora(70)
        r = self.pagar(self.hitos[1], estado="PENDIENTE")
        self.assertEqual(r.status_code, 409)
        self.hitos[1].refresh_from_db()
        self.assertEqual((self.hitos[1].estado, self.avance()), ("PAGADO", 70))   # nada cambió

    def test_bitacora_con_fotos_historial_y_eliminacion(self):
        png = "data:image/png;base64," + base64.b64encode(b"\x89PNG-fake" + b"0" * 20).decode()
        self.pagar(self.hitos[0], pago_completo=True)
        b1 = self.bitacora(20, "Avance de radier", imagenes=[png]).json()
        b2 = self.bitacora(35, "Levantamiento de vigas").json()
        self.assertEqual((len(b1["fotos"]), b2["porcentaje"]), (1, 35))
        self.assertEqual(self.c.patch(f"/api/bitacora/{b2['id']}/", {"agregar_imagenes": [png, png]},
                                      content_type="application/json", **self.h).json()["fotos"].__len__(), 2)
        hist = self.c.get(f"/api/cotizaciones/{self.cot['id']}/bitacora/", **self.h).json()
        self.assertEqual([x["porcentaje"] for x in hist], [35, 20])          # la más reciente primero
        self.assertEqual(self.c.get(hist[1]["fotos"][0], **self.h).status_code, 200)
        self.assertEqual(Client().get(hist[1]["fotos"][0]).status_code, 401)  # las fotos no son públicas
        self.c.delete(f"/api/bitacora/{b2['id']}/", **self.h)
        self.assertEqual(self.avance(), 20)                                     # vuelve al registro anterior

    def test_bitacora_exige_comentario(self):
        self.pagar(self.hitos[0], pago_completo=True)
        self.assertEqual(self.bitacora(10, "").status_code, 422)

    def test_desglose_para_la_ficha_de_la_empresa(self):
        r = self.c.get(f"/api/cotizaciones/{self.cot['id']}/desglose/", **self.h).json()
        self.assertEqual(r["total"], self.cot["costo_total"])
        self.assertEqual(r["neto"] + r["iva"], round(r["total"]))
        self.assertEqual(self.c.get(f"/api/cotizaciones/{self.cot['id']}/desglose/").status_code, 401)

    def test_portafolio_con_varias_imagenes(self):
        png = "data:image/png;base64," + base64.b64encode(b"\x89PNG-fake" + b"0" * 20).decode()
        r = self.c.post("/api/portafolio/", {"titulo": "Casa Limache", "descripcion": "Casa de 54 m2",
                        "imagenes": [png, png]}, content_type="application/json", **self.h)
        self.assertEqual(r.status_code, 200, r.content)
        p = r.json()
        self.assertEqual(len(p["imagenes"]), 2)
        img = Client().get(p["imagenes"][0])
        self.assertEqual((img.status_code, img["Content-Type"]), (200, "image/png"))
        self.assertEqual(len(Client().get("/api/portafolio/").json()), 1)
        quitada = self.c.patch(f"/api/portafolio/{p['id']}/", {"quitar_imagenes": [int(p["imagenes"][0].split("/")[-2])],
                               "publicado": False}, content_type="application/json", **self.h).json()
        self.assertEqual(len(quitada["imagenes"]), 1)
        self.assertEqual(Client().get("/api/portafolio/").json(), [])      # despublicado: no se ve en la web
        self.assertEqual(len(self.c.get("/api/portafolio/admin/", **self.h).json()), 1)

    def test_eliminar_cotizacion(self):
        cid = self.cot["id"]
        self.assertTrue(HitoPago.objects.filter(cotizacion_id=cid).exists())
        self.assertEqual(self.c.delete(f"/api/cotizaciones/{cid}/", **self.h).status_code, 200)
        self.assertFalse(Cotizacion.objects.filter(id=cid).exists())
        self.assertFalse(HitoPago.objects.filter(cotizacion_id=cid).exists())
        self.assertEqual(self.c.delete(f"/api/cotizaciones/{cid}/", **self.h).status_code, 404)

    def test_cotizacion_con_pagos_solo_la_elimina_el_admin(self):
        """Con un abono registrado el Operador recibe 409; el Admin sí puede eliminarla."""
        url = f"/api/cotizaciones/{self.cot['id']}/"
        oper = Usuario.objects.create(rut="8-8", nombre_completo="Op", email="op@d.cl", rol="OPERADOR")
        self.pagar(self.hitos[0], pago_completo=False, monto_abonado=1000)
        r = self.c.delete(url, HTTP_AUTHORIZATION=f"Bearer {create_jwt_token(oper)}")
        self.assertEqual((r.status_code, r.json()["message"]),
                         (409, "Un proyecto con pagos registrados solo puede eliminarlo quien tenga ese permiso."))
        self.assertTrue(Cotizacion.objects.filter(id=self.cot["id"]).exists())
        self.assertEqual(self.c.delete(url, **self.h).status_code, 200)
        self.assertFalse(Cotizacion.objects.filter(id=self.cot["id"]).exists())

    def test_permisos_del_operador_los_cambia_el_admin(self):
        """El Admin quita o da permisos al Operador desde la API y rigen en la siguiente petición."""
        oper = Usuario.objects.create(rut="8-8", nombre_completo="Op", email="op@d.cl", rol="OPERADOR")
        h_oper = {"HTTP_AUTHORIZATION": f"Bearer {create_jwt_token(oper)}"}
        url = f"/api/cotizaciones/{self.cot['id']}/"

        # el Operador no ve ni cambia los permisos
        self.assertEqual(self.c.get("/api/permisos/operador/", **h_oper).status_code, 403)
        self.assertEqual(self.c.put("/api/permisos/operador/", {"eliminar_proyectos": True},
                                    content_type="application/json", **h_oper).status_code, 403)

        # la sesión informa sus permisos: el Admin todos, el Operador los de fábrica
        self.assertTrue(all(self.c.get("/api/auth/me", **self.h).json()["permisos"].values()))
        me = self.c.get("/api/auth/me", **h_oper).json()["permisos"]
        self.assertEqual((me["eliminar_proyectos"], me["reporte_gerencial"]), (True, False))

        # sin el permiso, 403; con él, puede
        r = self.c.put("/api/permisos/operador/", {"eliminar_proyectos": False}, content_type="application/json", **self.h)
        self.assertFalse(next(p for p in r.json() if p["clave"] == "eliminar_proyectos")["permitido"])
        self.assertEqual(self.c.delete(url, **h_oper).status_code, 403)
        self.c.put("/api/permisos/operador/", {"eliminar_proyectos": True, "eliminar_proyectos_con_pagos": True},
                   content_type="application/json", **self.h)
        self.pagar(self.hitos[0], pago_completo=False, monto_abonado=1000)
        self.assertEqual(self.c.delete(url, **h_oper).status_code, 200)

        # una clave inventada no guarda nada
        r = self.c.put("/api/permisos/operador/", {"editar_proveedores": True, "ser_admin": True},
                       content_type="application/json", **self.h)
        self.assertEqual(r.status_code, 400)
        self.assertFalse(self.c.get("/api/auth/me", **h_oper).json()["permisos"]["editar_proveedores"])

    def test_operador_con_permiso_edita_proveedores(self):
        oper = Usuario.objects.create(rut="8-8", nombre_completo="Op", email="op@d.cl", rol="OPERADOR")
        h_oper = {"HTTP_AUTHORIZATION": f"Bearer {create_jwt_token(oper)}"}
        datos = {"nombre": "Ferretería Sur", "rut": "76.086.428-5"}
        self.assertEqual(self.c.post("/api/proveedores/", datos, content_type="application/json", **h_oper).status_code, 403)
        self.c.put("/api/permisos/operador/", {"editar_proveedores": True}, content_type="application/json", **self.h)
        self.assertNotEqual(self.c.post("/api/proveedores/", datos, content_type="application/json", **h_oper).status_code, 403)

    def test_operador_elimina_cotizacion_sin_pagos(self):
        oper = Usuario.objects.create(rut="8-8", nombre_completo="Op", email="op@d.cl", rol="OPERADOR")
        r = self.c.delete(f"/api/cotizaciones/{self.cot['id']}/", HTTP_AUTHORIZATION=f"Bearer {create_jwt_token(oper)}")
        self.assertEqual(r.status_code, 200)
        self.assertFalse(Cotizacion.objects.filter(id=self.cot["id"]).exists())

    def test_agregar_foto_conserva_la_foto_externa(self):
        """Obras antiguas con imagen_url: al subir una foto nueva la anterior no desaparece, y puede quitarse."""
        png = "data:image/png;base64," + base64.b64encode(b"\x89PNG-fake" + b"0" * 20).decode()
        p = PortafolioProyecto.objects.create(titulo="Casa antigua", imagen_url="https://ejemplo.cl/casa.jpg")
        r = self.c.patch(f"/api/portafolio/{p.id}/", {"agregar_imagenes": [png]}, content_type="application/json", **self.h).json()
        self.assertEqual(len(r["imagenes"]), 2)
        self.assertEqual(r["imagenes"][0], "https://ejemplo.cl/casa.jpg")
        r = self.c.patch(f"/api/portafolio/{p.id}/", {"agregar_imagenes": [png], "quitar_portada": True},
                         content_type="application/json", **self.h).json()
        self.assertEqual(len(r["imagenes"]), 2)
        self.assertTrue(all(u.startswith("/api/portafolio/imagenes/") for u in r["imagenes"]))

    def test_portafolio_rechaza_archivos_no_imagen(self):
        r = self.c.post("/api/portafolio/", {"titulo": "Casa mala", "imagenes": ["data:text/html;base64,PGI+"]},
                        content_type="application/json", **self.h)
        self.assertEqual(r.status_code, 400)

    def test_portafolio_rechaza_imagen_con_contenido_falso(self):
        falsa = "data:image/png;base64," + base64.b64encode(b"<svg onload=alert(1)>").decode()
        r = self.c.post("/api/portafolio/", {"titulo": "Casa mala", "imagenes": [falsa]}, content_type="application/json", **self.h)
        self.assertEqual(r.status_code, 400)

    def test_firmas_de_archivo(self):
        self.assertTrue(contenido_coincide("image/jpeg", b"\xff\xd8\xff\xe0rest"))
        self.assertTrue(contenido_coincide("image/webp", b"RIFF\x00\x00\x00\x00WEBPVP8 "))
        self.assertFalse(contenido_coincide("image/webp", b"RIFF\x00\x00\x00\x00WAVEfmt "))
        self.assertFalse(contenido_coincide("image/png", b"\xff\xd8\xff"))   # JPEG declarado como PNG
        self.assertFalse(contenido_coincide("image/svg+xml", b"<svg/>"))      # tipo no aceptado


class LibroDePagosTests(TestCase):
    def setUp(self):
        u = Usuario.objects.create(rut="7-7", nombre_completo="Cajero", email="c@d.cl")
        self.h = {"HTTP_AUTHORIZATION": f"Bearer {create_jwt_token(u)}"}
        cot = self.client.post("/api/cotizaciones/", {"cliente_nombre": "Cliente Pagos", "direccion_terreno": "Calle Uno 1",
                               "superficie_m2": 40}, content_type="application/json", **self.h).json()
        self.hito = HitoPago.objects.filter(cotizacion_id=cot["id"]).order_by("id").first()

    def abonar(self, monto, metodo="TRANSFERENCIA", **extra):
        return self.client.post(f"/api/hitos-pago/{self.hito.id}/registros/", {"monto": monto, "metodo": metodo, **extra},
                                content_type="application/json", **self.h)

    def test_abonos_suman_y_calculan_saldo(self):
        total = int(self.hito.monto_pago)
        r = self.abonar(1000).json()
        self.assertEqual((r["estado"], r["monto_abonado"], r["monto_pendiente"]), ("ABONADO", 1000, total - 1000))
        r = self.abonar(2000, "EFECTIVO").json()
        self.assertEqual([(x["monto"], x["acumulado"], x["saldo"], x["metodo_etiqueta"]) for x in r["registros"]],
                         [(1000, 1000, total - 1000, "Transferencia"), (2000, 3000, total - 3000, "Efectivo")])
        r = self.abonar(total - 3000).json()
        self.assertEqual((r["estado"], r["monto_pendiente"]), ("PAGADO", 0))

    def test_rechaza_monto_mayor_al_saldo_y_metodo_invalido(self):
        self.assertEqual(self.abonar(int(self.hito.monto_pago) + 1).status_code, 400)
        self.assertEqual(self.abonar(0).status_code, 422)
        self.assertEqual(self.abonar(1000, "TRUEQUE").status_code, 422)

    def test_comprobante_se_guarda_y_se_sirve(self):
        r = self.abonar(1000, comprobante="data:application/pdf;base64," + base64.b64encode(b"%PDF-1 x").decode(), comprobante_nombre="c.pdf").json()
        reg = r["registros"][0]
        self.assertTrue(reg["tiene_comprobante"])
        self.assertEqual(self.client.get(f"/api/registros-pago/{reg['id']}/comprobante/", **self.h).content, b"%PDF-1 x")
        self.assertEqual(self.abonar(1000, comprobante="data:text/html;base64,AAAA").status_code, 400)
        # se descarga si alguien abre la URL directo: no se muestra dentro del sitio
        r = self.client.get(f"/api/registros-pago/{reg['id']}/comprobante/", **self.h)
        self.assertTrue(r["Content-Disposition"].startswith("attachment;"))
        # un HTML disfrazado de PDF (tipo declarado correcto, contenido falso) se rechaza
        html = "data:application/pdf;base64," + base64.b64encode(b"<script>alert(1)</script>").decode()
        r = self.abonar(1000, comprobante=html, comprobante_nombre="c.pdf")
        self.assertEqual((r.status_code, r.json()["message"]),
                         (400, "El archivo del comprobante está dañado o no es del tipo que indica su nombre."))

    def test_anular_un_abono_recalcula_el_hito(self):
        self.abonar(1000)
        reg = self.abonar(2000).json()["registros"][1]
        r = self.client.delete(f"/api/registros-pago/{reg['id']}/", **self.h).json()
        self.assertEqual((r["monto_abonado"], r["estado"], len(r["registros"])), (1000, "ABONADO", 1))


class ConteoDePagosTests(TestCase):
    """Recorrido completo: abonos parciales en los tres hitos, ajuste de valor y anulaciones; los números siempre cuadran."""
    def setUp(self):
        u = Usuario.objects.create(rut="7-7", nombre_completo="Cajero", email="c@d.cl")
        self.h = {"HTTP_AUTHORIZATION": f"Bearer {create_jwt_token(u)}"}
        self.cot = self.client.post("/api/cotizaciones/", {"cliente_nombre": "Cliente Pagos", "direccion_terreno": "Calle Uno 1",
                                    "superficie_m2": 40}, content_type="application/json", **self.h).json()

    def hitos(self):
        return self.client.get(f"/api/cotizaciones/{self.cot['id']}/hitos/", **self.h).json()

    def abonar(self, hito, monto, metodo="EFECTIVO"):
        return self.client.post(f"/api/hitos-pago/{hito['id']}/registros/", {"monto": monto, "metodo": metodo}, content_type="application/json", **self.h)

    def test_cada_hito_cuadra_con_su_libro(self):
        for h in self.hitos():
            tercio = int(h["monto_pago"]) // 3
            for _ in range(2):
                self.assertEqual(self.abonar(h, tercio).status_code, 200)
        for h in self.hitos():
            filas = h["registros"]
            self.assertEqual(h["monto_abonado"], sum(r["monto"] for r in filas))
            self.assertEqual(h["monto_pendiente"], h["monto_pago"] - h["monto_abonado"])
            self.assertEqual((h["estado"], filas[-1]["saldo"]), ("ABONADO", h["monto_pendiente"]))
        ult = self.hitos()[0]
        self.abonar(ult, int(ult["monto_pendiente"]))
        self.assertEqual(self.hitos()[0]["estado"], "PAGADO")
        self.assertEqual(self.hitos()[0]["monto_pendiente"], 0)

    def test_el_ajuste_de_valor_solo_toca_lo_pendiente(self):
        h0 = self.hitos()[0]
        self.abonar(h0, 1000)
        self.client.patch(f"/api/cotizaciones/{self.cot['id']}/", {"ajuste_monto": 100000, "aplicar": True, "motivo": "alza"},
                          content_type="application/json", **self.h)
        nuevos = self.hitos()
        self.assertEqual(nuevos[0]["monto_abonado"], 1000)                       # lo cobrado no cambia
        self.assertGreater(nuevos[0]["monto_pago"], h0["monto_pago"])            # el aumento se reparte entre los hitos pendientes
        self.assertEqual(nuevos[0]["monto_pendiente"], nuevos[0]["monto_pago"] - 1000)
        self.assertEqual(sum(x["monto_pago"] for x in nuevos), float(Cotizacion.objects.get(id=self.cot["id"]).costo_total))

    def test_anular_todos_los_abonos_deja_el_hito_pendiente(self):
        h0 = self.hitos()[0]
        self.abonar(h0, 1000)
        self.abonar(h0, 2000)
        for r in self.hitos()[0]["registros"]:
            self.client.delete(f"/api/registros-pago/{r['id']}/", **self.h)
        h0 = self.hitos()[0]
        self.assertEqual((h0["estado"], h0["monto_abonado"], h0["fecha_pago"], h0["registros"]), ("PENDIENTE", 0, None, []))
        self.assertEqual(Cotizacion.objects.get(id=self.cot["id"]).estado, "BORRADOR")

    def test_una_rebaja_no_puede_dejar_un_hito_bajo_lo_ya_cobrado(self):
        h0 = self.hitos()[0]
        self.abonar(h0, int(h0["monto_pago"]) - 1000)                            # casi todo el anticipo cobrado
        r = self.client.patch(f"/api/cotizaciones/{self.cot['id']}/", {"ajuste_monto": -3_000_000, "aplicar": True, "motivo": "rebaja"},
                              content_type="application/json", **self.h)
        self.assertEqual(r.status_code, 409)
        self.assertIn("ya se cobraron", r.json()["message"])
        self.assertEqual([h["monto_pago"] for h in self.hitos()][0], h0["monto_pago"])   # nada cambió


class AnticipoIniciaObraTests(TestCase):
    """La obra pasa a «En ejecución» solo cuando el anticipo del 40 % se paga por completo."""

    def setUp(self):
        u = Usuario.objects.create(rut="3-9", nombre_completo="Anticipo", email="anticipo@d.cl")
        self.c, self.h = Client(), {"HTTP_AUTHORIZATION": f"Bearer {create_jwt_token(u)}"}
        self.cot = self.c.post("/api/cotizaciones/", {"cliente_nombre": "Cliente Anticipo", "direccion_terreno": "Calle Uno 1",
                               "superficie_m2": 40}, content_type="application/json", **self.h).json()
        self.hitos = list(HitoPago.objects.filter(cotizacion_id=self.cot["id"]).order_by("id"))

    def pagar(self, hito, **body):
        return self.c.patch(f"/api/hitos-pago/{hito.id}/", body, content_type="application/json", **self.h)

    def test_un_abono_del_anticipo_no_inicia_la_obra_ni_el_avance(self):
        monto = float(self.hitos[0].monto_pago)
        self.pagar(self.hitos[0], pago_completo=False, monto_abonado=monto - 1)          # falta $1 del 40 %
        self.assertEqual(Cotizacion.objects.get(id=self.cot["id"]).estado, "BORRADOR")
        self.assertEqual(self.c.get("/api/cotizaciones/progreso/", **self.h).json(), [])
        r = self.c.post(f"/api/cotizaciones/{self.cot['id']}/bitacora/", {"porcentaje": 10, "comentario": "Inicio de obra"},
                        content_type="application/json", **self.h)
        self.assertEqual(r.status_code, 409)
        self.assertIn("anticipo", r.json()["message"])

    def test_el_anticipo_completo_inicia_la_obra(self):
        self.pagar(self.hitos[0], pago_completo=True)
        self.assertEqual(Cotizacion.objects.get(id=self.cot["id"]).estado, "ACEPTADA")
        self.assertEqual(len(self.c.get("/api/cotizaciones/progreso/", **self.h).json()), 1)


class OrdenDeHitosTests(TestCase):
    def test_los_hitos_salen_siempre_en_el_orden_del_cronograma_aunque_se_actualicen(self):
        u = Usuario.objects.create(rut="12345678-9", nombre_completo="A", email="a@d.cl", google_id="g1", activo=True)
        cot = Cotizacion.objects.create(codigo_cotizacion="COT-H", cliente_nombre="Ana", direccion_terreno="Calle 1234", superficie_m2=50, costo_total=100, usuario=u)
        for fase, pct in (("ANTICIPO_40", 40), ("AVANCE_30", 30), ("ENTREGA_30", 30)):
            HitoPago.objects.create(cotizacion=cot, fase=fase, porcentaje=pct, monto_pago=pct)
        HitoPago.objects.filter(fase="ANTICIPO_40").update(estado="PAGADO")   # actualizar la fila no debe cambiar el orden en que se lista
        self.assertEqual([h.fase for h in cot.hitos_pago.all()], ["ANTICIPO_40", "AVANCE_30", "ENTREGA_30"])


class AnularPagoConAvanceTests(TestCase):
    def setUp(self):
        cache.clear()
        u = Usuario.objects.create(rut="12345678-9", nombre_completo="A", email="a@d.cl", google_id="g1", activo=True)
        self.h = {"HTTP_AUTHORIZATION": f"Bearer {create_jwt_token(u)}"}
        self.cot = self.client.post("/api/cotizaciones/", {"cliente_nombre": "Ana", "direccion_terreno": "Calle 1234", "superficie_m2": 40},
                                    content_type="application/json", **self.h).json()
        self.hitos = list(HitoPago.objects.filter(cotizacion_id=self.cot["id"]).order_by("id"))

    def pagar(self, hito, comprobante=None):
        cuerpo = {"monto": int(hito.monto_pago), "metodo": "TRANSFERENCIA"}
        if comprobante:
            cuerpo.update(comprobante=comprobante, comprobante_nombre="falso.png")
        return self.client.post(f"/api/hitos-pago/{hito.id}/registros/", cuerpo, content_type="application/json", **self.h).json()

    def avance(self):
        return float(self.client.get(f"/api/cotizaciones/{self.cot['id']}/obra/", **self.h).json()["porcentaje_avance_real"])

    def test_anular_un_pago_que_respalda_el_avance_pide_confirmar_y_con_confirmacion_lo_deshace(self):
        self.pagar(self.hitos[0])
        segundo = self.pagar(self.hitos[1])
        self.assertEqual(self.client.post(f"/api/cotizaciones/{self.cot['id']}/bitacora/", {"porcentaje": 50, "comentario": "Mitad de la obra"},
                                          content_type="application/json", **self.h).status_code, 200)
        registro = segundo["registros"][0]["id"]
        r = self.client.delete(f"/api/registros-pago/{registro}/", **self.h)
        self.assertEqual((r.status_code, r.json()["confirmar"]), (409, True))
        self.assertIn("bajará a 49 %", r.json()["message"])
        self.hitos[1].refresh_from_db()
        self.assertEqual((self.hitos[1].estado, self.avance()), ("PAGADO", 50))            # sin confirmar no cambia nada
        ok = self.client.delete(f"/api/registros-pago/{registro}/?forzar=true", **self.h)
        self.assertEqual((ok.status_code, ok.json()["estado"]), (200, "PENDIENTE"))
        self.assertEqual(self.avance(), 49)                                                 # el avance baja a lo que permiten los pagos
        self.assertEqual(len(self.client.get(f"/api/cotizaciones/{self.cot['id']}/bitacora/", **self.h).json()), 1)   # el historial se conserva

    def test_se_reemplaza_el_comprobante_de_un_pago(self):
        png = lambda x: "data:image/png;base64," + base64.b64encode(b"\x89PNG\r\n\x1a\n" + x * 20).decode()
        reg = self.pagar(self.hitos[0], png(b"1"))["registros"][0]
        r = self.client.put(f"/api/registros-pago/{reg['id']}/comprobante/", {"comprobante": png(b"2"), "comprobante_nombre": "bueno.png"},
                            content_type="application/json", **self.h)
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.json()["registros"][0]["comprobante_nombre"], "bueno.png")
        self.assertTrue(self.client.get(f"/api/registros-pago/{reg['id']}/comprobante/", **self.h).content.endswith(b"2" * 20))
        self.assertEqual(self.client.put(f"/api/registros-pago/{reg['id']}/comprobante/", {"comprobante": "data:text/plain;base64,AAAA"},
                                         content_type="application/json", **self.h).status_code, 400)
        self.assertEqual(self.client.put("/api/registros-pago/999999/comprobante/", {"comprobante": png(b"3")}, content_type="application/json", **self.h).status_code, 404)


class ContratoNotarialTests(TestCase):
    def setUp(self):
        self.u = Usuario.objects.create(rut="11.111.111-1", nombre_completo="Admin", email="admin@x.cl")
        self.h = {"HTTP_AUTHORIZATION": f"Bearer {create_jwt_token(self.u)}"}
        self.cot = self.client.post("/api/cotizaciones/", {"cliente_nombre": "Cliente Uno", "direccion_terreno": "Calle Uno 1",
                                    "superficie_m2": 40, "modo_lista": True}, content_type="application/json", **self.h).json()

    def _subir(self, pdf):
        return self.client.post(f"/api/cotizaciones/{self.cot['id']}/contrato/", {"nombre_archivo": "c.pdf",
                                "pdf": "data:application/pdf;base64," + base64.b64encode(pdf).decode()}, content_type="application/json", **self.h)

    def test_adjuntar_ver_y_quitar(self):
        self.assertFalse(self.client.get(f"/api/cotizaciones/{self.cot['id']}/", **self.h).json()["tiene_contrato"])
        self.assertEqual(self._subir(b"%PDF-1.4 x").status_code, 200)
        self.assertTrue(self.client.get(f"/api/cotizaciones/{self.cot['id']}/", **self.h).json()["tiene_contrato"])
        self.assertEqual(self.client.get(f"/api/cotizaciones/public/{self.cot['token_publico']}/contrato").content, b"%PDF-1.4 x")
        self.assertEqual(self.client.delete(f"/api/cotizaciones/{self.cot['id']}/contrato/", **self.h).status_code, 200)

    def test_rechaza_lo_que_no_es_pdf(self):
        self.assertEqual(self._subir(b"hola").status_code, 400)
