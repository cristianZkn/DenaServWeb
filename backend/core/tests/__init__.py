"""Pruebas automáticas del backend, un archivo por tema.

Corren sobre PostgreSQL (el único motor del sistema). Django crea y borra su propia base de prueba (test_<nombre>),
así que DB_HOST debe apuntar a un PostgreSQL local o de prueba, nunca al de producción:
    DJANGO_DEBUG=1 DB_HOST=localhost DB_USER=postgres DB_PASSWORD=... python manage.py test core"""
