"""Inicio de sesión con Google y datos del usuario conectado."""
import logging

from django.conf import settings
from google.auth.transport import requests as google_requests
from google.oauth2 import id_token as google_id_token
from ninja import Router

from ..models import Usuario
from ..schemas import GoogleAuthInSchema, MessageSchema, SesionSchema, TokenSchema
from ..seguridad import auditoria
from ..seguridad.limites import IpRateThrottle, ip_del_visitante
from .autenticacion import AuthBearer, create_jwt_token

router = Router(tags=["Sesión"])
logger = logging.getLogger(__name__)


@router.post("/auth/google", response={200: TokenSchema, 401: MessageSchema, 403: MessageSchema}, throttle=[IpRateThrottle("10/m")])
def google_sso_login(request, data: GoogleAuthInSchema):
    """Valida la cuenta de Google y entrega el token de sesión. Solo entran los correos registrados y activos."""
    email, nombre_completo, google_id = None, data.nombre_completo, data.google_id

    def rechazar(estado, mensaje, quien=None):
        """Responde el rechazo y lo deja en la auditoría con el correo intentado (si se conoce) y la IP."""
        auditoria.registrar("RECHAZO", "Sesion", f"{mensaje} IP {ip_del_visitante(request)}", nombre=quien or "Desconocido")
        return estado, {"message": mensaje}

    if data.credential:
        # Se verifica firma, audiencia (client id), expiración y emisor del ID token de Google.
        if not settings.GOOGLE_CLIENT_ID:
            return 401, {"message": "Login con Google no configurado en el servidor."}
        try:
            info = google_id_token.verify_oauth2_token(
                data.credential, google_requests.Request(), settings.GOOGLE_CLIENT_ID,
                clock_skew_in_seconds=10)  # tolera pequeño desfase del reloj local vs Google
        except ValueError as e:
            logger.warning("Token de Google rechazado: %s", e)
            return rechazar(401, "Token de Google inválido.")
        if not info.get("email_verified"):
            return rechazar(401, "El correo de Google no está verificado.", info.get("email"))
        email, nombre_completo, google_id = info["email"], info.get("name"), info["sub"]
    elif settings.DEBUG and not settings.GOOGLE_CLIENT_ID:
        # Solo desarrollo local: login simulado con el email enviado.
        email = data.email
    if not email:
        return 401, {"message": "Autenticación requerida."}

    # Solo ingresan correos previamente registrados y autorizados (RBAC del informe).
    usuario = Usuario.objects.filter(email__iexact=email).first()
    if not usuario or not usuario.activo:
        return rechazar(403, "Correo no autorizado.", email)
    if google_id and usuario.google_id != google_id and data.credential:
        usuario.google_id = google_id
        usuario.save(update_fields=["google_id"])

    token = create_jwt_token(usuario)
    auditoria.registrar("INGRESO", "Sesion", f"IP {ip_del_visitante(request)}", usuario=usuario, entidad_id=usuario.id)
    return 200, {"token": token, "usuario": usuario}


@router.get("/auth/me", response={200: SesionSchema, 401: MessageSchema}, auth=AuthBearer())
def current_user(request):
    """Datos del usuario conectado (nombre, rol y permisos)."""
    if not request.auth:
        return 401, {"message": "No autenticado"}
    return 200, request.auth
