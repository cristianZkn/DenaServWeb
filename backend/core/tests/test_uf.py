"""Valor de la UF: se lee de mindicador.cl, se guarda en caché y, si no responde, se usa el último."""
from unittest import mock

import requests
from django.core.cache import cache
from django.test import TestCase


class UfTests(TestCase):
    def setUp(self):
        cache.clear()

    def _mindicador(self, valor):
        r = mock.Mock(); r.raise_for_status.return_value = None
        r.json.return_value = {"serie": [{"fecha": "2026-12-22T03:00:00.000Z", "valor": valor}]}
        return mock.patch("core.servicios.uf.requests.get", return_value=r)

    def test_publico_con_fecha_y_en_cache(self):
        with self._mindicador(41606.18) as get:
            self.assertEqual(self.client.get("/api/uf/").json(), {"valor": 41606.18, "fecha": "2026-12-22"})
            self.client.get("/api/uf/")
        self.assertEqual(get.call_count, 1)

    def test_si_no_responde_usa_el_ultimo_y_sin_ninguno_da_503(self):
        caida = mock.patch("core.servicios.uf.requests.get", side_effect=requests.ConnectionError())
        with caida:
            self.assertEqual(self.client.get("/api/uf/").status_code, 503)
        with self._mindicador(41000):
            self.client.get("/api/uf/")
        cache.delete("uf_del_dia")   # venció la del día
        with caida:
            self.assertEqual(self.client.get("/api/uf/").json()["valor"], 41000)
