# AnImal

Extensión unificada de Chrome y Brave (Manifest V3) para gestionar tu biblioteca de **Mangas** y **Animes** desde una sola interfaz, con lector integrado, reproductor híbrido y seguimiento automático de progreso.

## Fuentes integradas

- **Mangas:** MangaDex, ManhwaWeb, CapibaraTraductor y Nexus Scan (más enlaces manuales).
- **Animes:** TVAnime, JKAnime y AnimeYT (más enlaces manuales).
- **Portadas HD (Mangas):** AniList, Kitsu y MangaUpdates.

## Cómo cargar la extensión en Chrome o Brave

1. Abre `chrome://extensions` (o `brave://extensions`).
2. Activa **Modo de desarrollador** en la esquina superior derecha.
3. Haz clic en **Cargar descomprimida** (`Load unpacked`).
4. Selecciona la carpeta `AnImal`.
5. Fija el icono de **AnImal** en la barra del navegador y haz clic para abrir la aplicación en pestaña completa.

## Atajos de teclado

| Atajo | Acción |
| --- | --- |
| `/` | Enfocar la barra de búsqueda |
| `Esc` | Cerrar el lector/reproductor o el panel lateral de ficha |
| `F` | Pantalla completa dentro del lector o reproductor |
| `C` | Alternar Modo Cine en el reproductor de anime |
| `Shift + ←` / `Shift + →` | Capítulo o episodio anterior / siguiente |
| `←` / `→` / `Espacio` | Navegar páginas en modo Página única del lector de manga |

## Respaldos y migración desde AnimalReader / AnimalViewer

Desde el botón **Importar respaldo** en el rail izquierdo o desde **Ajustes → Respaldo y migración** puedes:

- Importar **Solo Mangas** (respaldo JSON de AnimalReader v1/v2 o sección de AnImal).
- Importar **Solo Animes** (respaldo JSON de AnimalViewer v1/v2 o sección de AnImal).
- Importar **Mangas + Animes** a la vez usando **1 archivo unificado AnImal v3** o **2 archivos heredados** (AnimalReader + AnimalViewer) simultáneamente.
- Elegir entre **Combinar** (fusiona fuentes, progreso e historial sin perder datos) o **Reemplazar**, con vista previa previa y botón **Deshacer**.
- Exportar un respaldo unificado **AnImal v3** o respaldos individuales compatibles con **v2**.
