# Visualizador de PDF

Aplicación web para publicar documentos PDF y consultarlos en pantalla completa en modo **solo lectura**, con acceso controlado por número de identificación (ID).

- **Administrador:** entra con su ID **y contraseña**. Sube y elimina PDFs, gestiona usuarios (agregar, cambiar rol, activar o desactivar, restablecer contraseñas) y consulta el registro de actividad.
- **Lector:** entra solo con su ID. Ve la lista de documentos y los abre en el visor de solo lectura. No puede subir, eliminar ni descargar.

El visor dibuja cada página como imagen (sin texto seleccionable), sin botones de descarga ni impresión, y bloquea el clic derecho y los atajos Ctrl+S, Ctrl+P, Ctrl+C y Ctrl+A.

## Tecnologías

| Parte | Tecnología |
|---|---|
| Frontend | React 19, Vite, PDF.js |
| Backend | Node.js, Express 5, Multer |
| Base de datos | PostgreSQL (usuarios, PDFs, sesiones y actividad) |
| Gestor de paquetes | pnpm (workspace) |

## Estructura

```
├── package.json          # comandos generales del proyecto
├── pnpm-workspace.yaml   # une frontend y backend
├── frontend/             # React + Vite
│   ├── index.html
│   ├── vite.config.js    # en desarrollo redirige /api al backend
│   └── src/
│       ├── api.js        # llamadas al backend
│       └── components/   # Login, Biblioteca, SubirPdf, Usuarios, Actividad, PdfViewer
└── backend/              # Express + PostgreSQL
    ├── index.js          # API y permisos
    ├── db.js             # conexión e inicialización de la base de datos
    ├── schema.sql        # tablas
    └── .env.example      # plantilla de configuración
```

## Requisitos

- [Node.js](https://nodejs.org/) 22 o superior
- [pnpm](https://pnpm.io/) 10 (`npm install -g pnpm`)
- Una base de datos PostgreSQL, local o en la nube (por ejemplo, Railway)

## Ejecutar en local

1. **Instalar dependencias** (desde la carpeta raíz):

   ```bash
   pnpm install
   ```

2. **Configurar el backend.** Copia la plantilla:

   ```bash
   cp backend/.env.example backend/.env
   ```

   En Windows (PowerShell):

   ```powershell
   Copy-Item backend/.env.example backend/.env
   ```

   Luego edita `backend/.env`:

   ```env
   DATABASE_URL=postgresql://USUARIO:CONTRASEÑA@SERVIDOR:PUERTO/BASE_DE_DATOS
   ADMIN_ID=1712345678
   ADMIN_PASSWORD=una-contraseña-segura
   API_PORT=3001
   ```

   - `DATABASE_URL`: enlace de conexión a PostgreSQL. Si la contraseña tiene caracteres especiales, escríbelos codificados (`@` → `%40`, `#` → `%23`, `%` → `%25`, `:` → `%3A`, `/` → `%2F`).
   - `ADMIN_ID` y `ADMIN_PASSWORD`: ID y contraseña (mínimo 8 caracteres) del administrador inicial. Si ese administrador ya existe y aún no tiene contraseña, se le asigna al arrancar. Después, la contraseña se cambia desde la aplicación; modificar `ADMIN_PASSWORD` ya no tiene efecto.
   - `API_PORT`: puerto del backend en local.

   > `backend/.env` contiene la contraseña de la base de datos y está excluido de git. No lo subas ni lo compartas.

3. **Arrancar en modo desarrollo:**

   ```bash
   pnpm dev
   ```

   Esto levanta a la vez:
   - el frontend en <http://localhost:5173> (ábrelo en el navegador);
   - el backend en <http://localhost:3001>.

   Al arrancar, el backend crea por sí solo la base de datos (si no existe), las tablas y el administrador inicial.

4. **Ingresar** con el `ADMIN_ID` y, en el segundo paso, la `ADMIN_PASSWORD` configurados. Desde la pestaña **Usuarios** agrega a los lectores (y a otros administradores, con su contraseña).

## Ejecutar en modo producción (local)

```bash
pnpm build   # compila el frontend en frontend/dist
pnpm start   # arranca el backend, que entrega la página y la API
```

La aplicación queda en <http://localhost:3001>.

## Comandos

| Comando | Qué hace |
|---|---|
| `pnpm install` | Instala las dependencias de frontend y backend |
| `pnpm dev` | Arranca frontend y backend en modo desarrollo |
| `pnpm build` | Compila el frontend para producción |
| `pnpm start` | Arranca el backend (sirve también el frontend compilado) |

## Despliegue en Railway

Se despliega como **un solo servicio**: el backend entrega la página compilada y la API desde el mismo dominio.

1. En Railway, crea un servicio con **Deploy from GitHub repo** y elige este repositorio, en el mismo proyecto donde está la base de datos PostgreSQL.
2. En **Settings**:
   - **Root Directory:** vacío (la raíz del repositorio).
   - **Build Command:** `pnpm install && pnpm build`
   - **Start Command:** `pnpm start`
3. En **Variables**:
   - `DATABASE_URL` = `${{Postgres.DATABASE_URL}}` (referencia interna; ajusta `Postgres` al nombre de tu servicio de base de datos).
   - `ADMIN_ID` y `ADMIN_PASSWORD` = ID y contraseña del administrador inicial.
   - **No** definas `API_PORT` ni `PORT`: Railway asigna el puerto automáticamente en la variable `PORT`.
4. En **Settings → Networking**, pulsa **Generate Domain** para obtener la dirección pública.

Cada `git push` a `main` vuelve a desplegar la aplicación.

## Base de datos

Las tablas se crean automáticamente al arrancar el backend (`backend/schema.sql`):

| Tabla | Contenido |
|---|---|
| `usuarios` | ID, nombre, rol (`admin` o `lector`), si está activo, contraseña cifrada (solo administradores) e intentos fallidos |
| `documentos` | los PDF (guardados en la base de datos), nombre, tamaño, quién lo subió y fecha |
| `sesiones` | sesiones abiertas; duran 8 horas |
| `registro_actividad` | ingresos, intentos denegados, documentos vistos, subidos y eliminados, cambios de usuarios |

## Recuperar la contraseña del administrador

Si se olvida la contraseña y no hay otro administrador que pueda restablecerla:

1. Borra la contraseña guardada en la base de datos:

   ```sql
   UPDATE usuarios SET password_hash = NULL, intentos_fallidos = 0, bloqueado_hasta = NULL
    WHERE identificacion = 'ID_DEL_ADMINISTRADOR';
   ```

2. Define `ADMIN_ID` (ese mismo ID) y una nueva `ADMIN_PASSWORD`, y reinicia el backend.

## Seguridad y limitaciones

- Los administradores necesitan contraseña (guardada cifrada con scrypt). Tras 5 intentos fallidos la cuenta se bloquea 15 minutos.
- Los lectores entran solo con su número de ID: quien conozca el ID de un lector puede ver los documentos.
- "Solo lectura" dificulta copiar el documento, pero no lo impide del todo: un usuario con conocimientos técnicos puede obtener el PDF desde las herramientas del navegador, y nada evita una captura de pantalla.
- Tamaño máximo por PDF: 50 MB.
