# Caos Admin (local)

App local (sin base de datos). Guarda datos en tu navegador y permite respaldos en JSON.

## Requisitos
- Node.js 18+ instalado (https://nodejs.org)

## Pasos (Mac)
1. Descomprime esta carpeta.
2. Abre la Terminal en la carpeta `caos-admin-local`.
3. Instala dependencias:
   ```bash
   npm install
   ```
4. Ejecuta en local (modo desarrollo):
   ```bash
   npm run dev
   ```
   Vite te mostrará una URL (por ejemplo `http://localhost:5173`). Ábrela en Safari/Chrome.
5. Para un ejecutable más estable (sin modo dev):
   ```bash
   npm run build
   npm run preview
   ```

### PWA (instalable)
- La app incluye manifest y service worker. Abre la URL, y en Safari (Mac) usa **Archivo → Añadir al Dock** o en Chrome toca **Instalar**.
- El *service worker* guardará en caché lo necesario después de la primera carga.

### Respaldos
- Usa el botón **“Respaldar (elegir ubicación)”** dentro de la app. Guarda el archivo `.json` donde prefieras (idealmente iCloud).

### Notas
- El estilo usa Tailwind por CDN. Tras la primera visita con internet, el *service worker* cachéa los recursos y podrás abrir la app offline.
