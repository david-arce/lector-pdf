# Visualizador de PDF

Aplicación web para publicar documentos PDF y consultarlos en pantalla completa en modo **solo lectura**, con acceso controlado por número de identificación (ID).

- **Administrador:** entra con su ID **y contraseña**. Sube documentos PDF o Word (`.docx`, que se convierten a PDF), los descarga y los elimina, gestiona usuarios (agregar uno a uno o desde Excel, cambiar rol, activar o desactivar, restablecer contraseñas) y consulta el registro de actividad.
- **Lector:** entra solo con su ID. Ve la lista de documentos y los abre en el visor o los descarga. No puede subir, modificar ni eliminar.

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
   API_PORT=3001
   ```

   - `DATABASE_URL`: enlace de conexión a PostgreSQL. Si la contraseña tiene caracteres especiales, escríbelos codificados (`@` → `%40`, `#` → `%23`, `%` → `%25`, `:` → `%3A`, `/` → `%2F`).
   - `API_PORT`: puerto del backend en local.

   > `backend/.env` contiene la contraseña de la base de datos y está excluido de git. No lo subas ni lo compartas.

3. **Crear el administrador:**

   ```bash
   pnpm crear-admin
   ```

   Pide el ID, el nombre y la contraseña (mínimo 8 caracteres; no se muestra al escribirla). También crea la base de datos y las tablas si aún no existen.

4. **Arrancar en modo desarrollo:**

   ```bash
   pnpm dev
   ```

   Esto levanta a la vez:
   - el frontend en <http://localhost:5173> (ábrelo en el navegador);
   - el backend en <http://localhost:3001>.

   Al arrancar, el backend crea por sí solo la base de datos (si no existe) y las tablas.

5. **Ingresar** con el ID del administrador y, en el segundo paso, su contraseña. Desde la pestaña **Usuarios** agrega a los lectores (y a otros administradores, con su contraseña).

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
| `pnpm crear-admin` | Crea un administrador, o le asigna una contraseña nueva si ya existe |
| `pnpm dev` | Arranca frontend y backend en modo desarrollo |
| `pnpm build` | Compila el frontend para producción |
| `pnpm start` | Arranca el backend (sirve también el frontend compilado) |

## Agregar lectores desde Excel

En la pestaña **Usuarios**, el administrador puede descargar la plantilla (`frontend/public/plantilla-usuarios.xlsx`), llenarla y subirla. La pantalla incluye una guía y la plantilla tiene otra en su segunda hoja.

| Columna | Obligatoria | Formato |
|---|---|---|
| Número de ID | Sí | 5 a 20 dígitos, sin puntos ni letras (formato Texto, para conservar los ceros iniciales) |
| Nombre | No | Hasta 120 caracteres |

- Todos se agregan como lectores; los ID que ya existen no se modifican.
- Las filas con errores se muestran con su número de fila y el resto se agrega igualmente.
- Máximo 5000 filas y 2 MB, solo `.xlsx`.

## Subir documentos de Word

Al subir un `.docx`, el backend lo convierte y guarda solo el PDF. Necesita un conversor en el equipo donde corre:

- **Railway:** LibreOffice, que se instala solo gracias a `railpack.json`.
- **En local:** [LibreOffice](https://es.libreoffice.org/) o, en Windows, Microsoft Word si LibreOffice no está instalado.

Las fuentes que no existan en el servidor se sustituyen por otras parecidas, así que conviene revisar el PDF después de subirlo. No se admiten `.doc` antiguos ni documentos protegidos con contraseña.

## Despliegue en Railway

Se despliega como **un solo servicio**: el backend entrega la página compilada y la API desde el mismo dominio.

1. En Railway, crea un servicio con **Deploy from GitHub repo** y elige este repositorio, en el mismo proyecto donde está la base de datos PostgreSQL.
2. En **Settings**:
   - **Root Directory:** vacío (la raíz del repositorio).
   - **Build Command:** `pnpm install && pnpm build`
   - **Start Command:** `pnpm start`
3. En **Variables**:
   - `DATABASE_URL` = `${{Postgres.DATABASE_URL}}` (referencia interna; ajusta `Postgres` al nombre de tu servicio de base de datos).
   - **No** definas `API_PORT` ni `PORT`: Railway asigna el puerto automáticamente en la variable `PORT`.
4. En **Settings → Networking**, pulsa **Generate Domain** para obtener la dirección pública.
5. Crea el administrador desde tu equipo con `pnpm crear-admin`, usando en `backend/.env` la `DATABASE_URL` **pública** de la base de Railway. El comando muestra a qué base se conecta antes de pedir los datos.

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

Ejecuta `pnpm crear-admin` con el mismo ID y confirma: le asigna una contraseña nueva, lo desbloquea y cierra sus sesiones abiertas. Otro administrador también puede restablecerla desde la pestaña **Usuarios**.

## Seguridad y limitaciones

- Los administradores necesitan contraseña (guardada cifrada con scrypt). Tras 5 intentos fallidos la cuenta se bloquea 15 minutos.
- Los lectores entran solo con su número de ID: quien conozca el ID de un lector puede ver los documentos.
- "Solo lectura" significa que los lectores no pueden cambiar lo publicado. Sí pueden descargar el PDF original y, con el archivo descargado, copiarlo, imprimirlo o reenviarlo.
- Tamaño máximo por archivo: 50 MB.
