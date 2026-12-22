-- Migración inicial. Usa IF NOT EXISTS porque también se aplica a las bases creadas antes de usar Prisma (ver migrar.js).

-- Personas con acceso. rol: 'admin' sube/elimina documentos y gestiona usuarios; 'lector' solo lee.
CREATE TABLE IF NOT EXISTS usuarios (
  id             SERIAL PRIMARY KEY,
  identificacion VARCHAR(20)  NOT NULL UNIQUE CHECK (identificacion ~ '^[0-9]{5,20}$'),
  nombre         VARCHAR(120),
  rol            VARCHAR(10)  NOT NULL CHECK (rol IN ('admin', 'lector')),
  activo         BOOLEAN      NOT NULL DEFAULT TRUE,
  creado_en      TIMESTAMPTZ  NOT NULL DEFAULT now()
);

-- Contraseña de los administradores (los lectores entran solo con su ID) y bloqueo por intentos fallidos.
ALTER TABLE usuarios ADD COLUMN IF NOT EXISTS password_hash     TEXT;
ALTER TABLE usuarios ADD COLUMN IF NOT EXISTS intentos_fallidos INTEGER NOT NULL DEFAULT 0;
ALTER TABLE usuarios ADD COLUMN IF NOT EXISTS bloqueado_hasta   TIMESTAMPTZ;

-- Los PDF se guardan dentro de la base de datos (columna contenido).
CREATE TABLE IF NOT EXISTS documentos (
  id          UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
  nombre      VARCHAR(255) NOT NULL,
  tamano      INTEGER      NOT NULL,
  contenido   BYTEA        NOT NULL,
  subido_por  INTEGER      REFERENCES usuarios(id) ON DELETE SET NULL,
  creado_en   TIMESTAMPTZ  NOT NULL DEFAULT now()
);

-- Sesiones abiertas (sobreviven a reinicios del servidor).
CREATE TABLE IF NOT EXISTS sesiones (
  token       UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
  usuario_id  INTEGER      NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  creada_en   TIMESTAMPTZ  NOT NULL DEFAULT now(),
  expira_en   TIMESTAMPTZ  NOT NULL
);
CREATE INDEX IF NOT EXISTS sesiones_expira_idx ON sesiones (expira_en);

-- Registro de actividad: quién entró, qué documento vio, subió o eliminó, etc.
-- documento_id no es clave foránea para que el historial se conserve al borrar un documento.
CREATE TABLE IF NOT EXISTS registro_actividad (
  id              BIGSERIAL    PRIMARY KEY,
  usuario_id      INTEGER      REFERENCES usuarios(id) ON DELETE SET NULL,
  identificacion  VARCHAR(20),
  accion          VARCHAR(30)  NOT NULL,
  documento_id    UUID,
  detalle         TEXT,
  creado_en       TIMESTAMPTZ  NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS registro_actividad_fecha_idx ON registro_actividad (creado_en DESC);

-- Ajustes generales (una sola fila). lectores_hasta: desde esa fecha ningún lector puede entrar; NULL = sin cierre.
CREATE TABLE IF NOT EXISTS configuracion (
  id              BOOLEAN      PRIMARY KEY DEFAULT TRUE CHECK (id),
  lectores_hasta  TIMESTAMPTZ
);
INSERT INTO configuracion (id) VALUES (TRUE) ON CONFLICT DO NOTHING;

-- Envíos programados del informe de ingresos por correo.
CREATE TABLE IF NOT EXISTS envios_informe (
  id          SERIAL       PRIMARY KEY,
  correo      VARCHAR(254) NOT NULL,
  enviar_en   TIMESTAMPTZ  NOT NULL,
  estado      VARCHAR(10)  NOT NULL DEFAULT 'pendiente' CHECK (estado IN ('pendiente', 'enviando', 'enviado', 'error')),
  intentos    INTEGER      NOT NULL DEFAULT 0,
  error       TEXT,
  tomado_en   TIMESTAMPTZ,
  enviado_en  TIMESTAMPTZ,
  creado_en   TIMESTAMPTZ  NOT NULL DEFAULT now()
);
