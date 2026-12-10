"""Django settings for config project."""

from pathlib import Path
import os
from dotenv import load_dotenv

# Build paths inside the project like this: BASE_DIR / 'subdir'.
BASE_DIR = Path(__file__).resolve().parent.parent

# Cargar variables de entorno
load_dotenv(os.path.join(BASE_DIR, '.env'))


# Quick-start development settings - unsuitable for production
# See https://docs.djangoproject.com/en/6.1/howto/deployment/checklist/

# SECURITY WARNING: keep the secret key used in production secret!
DEBUG = os.getenv('DJANGO_DEBUG', '0') == '1'
# En producción la clave es obligatoria; solo en desarrollo hay una clave de respaldo.
SECRET_KEY = os.getenv('DJANGO_SECRET_KEY') or ('dev-only-insecure-key' if DEBUG else None)
if not SECRET_KEY:
    raise RuntimeError('Falta DJANGO_SECRET_KEY en el entorno.')

# Client ID de Google OAuth para verificar el ID token (login SSO).
GOOGLE_CLIENT_ID = os.getenv('GOOGLE_CLIENT_ID', '')

# Llave del planificador semanal de precios (POST /api/insumos/actualizar-precios con cabecera X-Cron-Token).
CRON_TOKEN = os.getenv('CRON_TOKEN', '')
# Zonas de la CNE cuyo precio se promedia para el combustible: el centro-sur del país (Zona Centro: hasta el Maule; Zona
# Sur: Ñuble, Biobío y La Araucanía, donde está Los Ángeles).
COMBUSTIBLE_ZONAS = [z.strip() for z in os.getenv('COMBUSTIBLE_ZONAS', 'Zona Centro,Zona Sur').split(',') if z.strip()]

# SECURITY WARNING: don't run with debug turned on in production!
ALLOWED_HOSTS = [h for h in os.getenv('ALLOWED_HOSTS', 'localhost,127.0.0.1').split(',') if h]


# Application definition

INSTALLED_APPS = [
    'django.contrib.admin',
    'django.contrib.auth',
    'django.contrib.contenttypes',
    'django.contrib.sessions',
    'django.contrib.messages',
    'django.contrib.staticfiles',
    'corsheaders',
    'core',
]

# AUTH_USER_MODEL = 'core.Usuario'

MIDDLEWARE = [
    'django.middleware.security.SecurityMiddleware',
    'whitenoise.middleware.WhiteNoiseMiddleware',  # estáticos del admin en producción
    'django.contrib.sessions.middleware.SessionMiddleware',
    'corsheaders.middleware.CorsMiddleware',
    'django.middleware.common.CommonMiddleware',
    'django.middleware.csrf.CsrfViewMiddleware',
    'django.contrib.auth.middleware.AuthenticationMiddleware',
    'django.contrib.messages.middleware.MessageMiddleware',
    'django.middleware.clickjacking.XFrameOptionsMiddleware',
    'core.seguridad.auditoria.AuditoriaMiddleware',
]

ROOT_URLCONF = 'config.urls'

TEMPLATES = [
    {
        'BACKEND': 'django.template.backends.django.DjangoTemplates',
        'DIRS': [],
        'APP_DIRS': True,
        'OPTIONS': {
            'context_processors': [
                'django.template.context_processors.request',
                'django.contrib.auth.context_processors.auth',
                'django.contrib.messages.context_processors.messages',
            ],
        },
    },
]

WSGI_APPLICATION = 'config.wsgi.application'


# Database
# https://docs.djangoproject.com/en/6.1/ref/settings/#databases

# El único motor del sistema es PostgreSQL (Supabase en producción; uno local o de prueba en desarrollo).
if not os.getenv('DB_HOST'):
    raise RuntimeError('Falta DB_HOST en el entorno: el sistema usa PostgreSQL (configure DB_HOST, DB_NAME, DB_USER y DB_PASSWORD).')
DATABASES = {
    'default': {
        'ENGINE': 'django.db.backends.postgresql',
        'NAME': os.getenv('DB_NAME', 'postgres'),
        'USER': os.getenv('DB_USER', 'postgres'),
        'PASSWORD': os.getenv('DB_PASSWORD', ''),
        'HOST': os.getenv('DB_HOST'),
        'PORT': os.getenv('DB_PORT', '5432'),
        # Supabase exige TLS; en desarrollo local se permite sin él.
        'OPTIONS': {'sslmode': os.getenv('DB_SSLMODE', 'prefer' if DEBUG else 'require')},
        'DISABLE_SERVER_SIDE_CURSORS': True,  # necesario con el pooler de Supabase en modo transacción
        'CONN_MAX_AGE': int(os.getenv('DB_CONN_MAX_AGE', '60')),  # reutiliza la conexión 60 s (0 = una por petición)
        'CONN_HEALTH_CHECKS': True,  # si el pooler cerró una conexión ociosa, abre otra sin dar error
    }
}


# Password validation
# https://docs.djangoproject.com/en/6.1/ref/settings/#auth-password-validators

AUTH_PASSWORD_VALIDATORS = [
    {
        'NAME': 'django.contrib.auth.password_validation.UserAttributeSimilarityValidator',
    },
    {
        'NAME': 'django.contrib.auth.password_validation.MinimumLengthValidator',
    },
    {
        'NAME': 'django.contrib.auth.password_validation.CommonPasswordValidator',
    },
    {
        'NAME': 'django.contrib.auth.password_validation.NumericPasswordValidator',
    },
]


# Internationalization
# https://docs.djangoproject.com/en/6.1/topics/i18n/

LANGUAGE_CODE = 'en-us'

TIME_ZONE = 'UTC'

USE_I18N = True

USE_TZ = True


# Static files (CSS, JavaScript, Images)
# https://docs.djangoproject.com/en/6.1/howto/static-files/

STATIC_URL = 'static/'
STATIC_ROOT = BASE_DIR / 'staticfiles'

# Detrás del proxy de Render: confiar en X-Forwarded-Proto y proteger cookies en producción.
SECURE_PROXY_SSL_HEADER = ('HTTP_X_FORWARDED_PROTO', 'https')
if not DEBUG:
    # Toda petición por http se redirige a https.
    SECURE_SSL_REDIRECT = True
    # El chequeo de salud de Render llega por dentro de su red, sin la cabecera de https: no se redirige.
    SECURE_REDIRECT_EXEMPT = [r'^api/$']
    SECURE_HSTS_SECONDS = 31536000  # el navegador exige HTTPS en este dominio durante un año
    SECURE_HSTS_INCLUDE_SUBDOMAINS = True
    # Sin SECURE_HSTS_PRELOAD: la lista de precarga exige el dominio raíz, y el backend vive en un subdominio de onrender.com.
    SESSION_COOKIE_SECURE = True
    CSRF_COOKIE_SECURE = True
SECURE_CONTENT_TYPE_NOSNIFF = True
SECURE_REFERRER_POLICY = 'same-origin'
X_FRAME_OPTIONS = 'DENY'
SESSION_COOKIE_HTTPONLY = True
# El tamaño máximo de un cuerpo es lo que admiten las subidas (contrato PDF 3 MB y fotos en base64); más que eso se rechaza.
DATA_UPLOAD_MAX_MEMORY_SIZE = 6 * 1024 * 1024
DATA_UPLOAD_MAX_NUMBER_FIELDS = 200

SESSION_COOKIE_SECURE = CSRF_COOKIE_SECURE = not DEBUG
CSRF_TRUSTED_ORIGINS = [o for o in os.getenv('CSRF_TRUSTED_ORIGINS', '').split(',') if o]


# Email
# https://docs.djangoproject.com/en/6.1/topics/email/#topic-email-configuration

MAILERS = {
    'default': {
        'BACKEND': 'django.core.mail.backends.console.EmailBackend',
    },
}

CORS_ALLOWED_ORIGINS = [o for o in os.getenv('CORS_ALLOWED_ORIGINS', 'http://localhost:3000,http://127.0.0.1:3000').split(',') if o]
CORS_ALLOW_CREDENTIALS = False  # el navegador habla con el proxy de Next.js; el backend no usa cookies

# Clave compartida con el proxy de Next.js: solo con ella el backend toma como IP del visitante la que el proxy le
# informa (límite de peticiones por IP).
PROXY_SECRET = os.getenv('PROXY_SECRET', '')
if not DEBUG and not PROXY_SECRET:
    import logging
    logging.getLogger(__name__).warning('PROXY_SECRET no está definido: el límite de intentos usa la IP del proxy y puede bloquear a todos')
# Resúmenes con IA (plan gratuito de Groq, console.groq.com).
GROQ_API_KEY = os.getenv('GROQ_API_KEY', '').strip()
GROQ_MODEL = os.getenv('GROQ_MODEL', '').strip() or 'openai/gpt-oss-20b'  # vacío = el predeterminado

# Número de WhatsApp de la empresa (formato internacional sin '+', ej. 56912345678)
WHATSAPP_NUMERO = os.getenv('WHATSAPP_NUMERO', '').strip() or '56988993703'  # +56 9 8899 3703
