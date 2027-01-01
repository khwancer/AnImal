<div align="center">

# AnImal

**Mangas y animes juntos en una sola extensión para navegador.**

Tu biblioteca unificada con lector de manga/manhwa, reproductor de anime, alertas de nuevos lanzamientos y seguimiento automático de progreso.

<br/>

[![Descargar AnImal v1.1.0](https://img.shields.io/badge/Descargar-AnImal%20v1.1.0%20(.zip)-8B5CF6?style=for-the-badge&logo=googlechrome&logoColor=white)](https://github.com/khwancer/AnImal/archive/refs/heads/main.zip)

![Chrome y Brave](https://img.shields.io/badge/Navegador-Chrome%20%7C%20Brave%20%7C%20Edge-4285F4?style=flat-square&logo=googlechrome&logoColor=white)
![Versión 1.1.0](https://img.shields.io/badge/Versi%C3%B3n-1.1.0-informational?style=flat-square)
![Idioma Español](https://img.shields.io/badge/Idioma-Espa%C3%B1ol-orange?style=flat-square)

</div>

---

## Cómo instalar

1. Descarga **`AnImal`** desde el botón de arriba (código actual de `main`, o versiones anteriores en **[Releases](https://github.com/khwancer/AnImal/releases/latest)**) y descomprímelo en una carpeta.
2. Abre `chrome://extensions`, `brave://extensions` o `edge://extensions` en tu navegador.
3. Activa **Modo de desarrollador** en la esquina superior derecha.
4. Haz clic en **Cargar descomprimida** y selecciona la carpeta descomprimida.
5. Fija el ícono de **AnImal** en la barra y haz clic para abrirlo en pestaña completa.
6. Abre **Ajustes → Fuentes** e importa un archivo `.json` o pulsa **↻ Cargar catálogo** para elegir qué fuentes activar desde GitHub.

---

## Qué incluye AnImal

- **Todo en un solo lugar**  
  Combina tu biblioteca de **Mangas** y **Animes** en una sola interfaz rápida y limpia.

- **Inicia en blanco + catálogo opcional (`catalog/`)**  
  AnImal no trae ninguna fuente activa ni dominios fijos precargados en `manifest.json`. Tú decides cuáles agregar desde **Ajustes → Fuentes** (importando un archivo `.json` declarativo o cargando bajo demanda el catálogo de GitHub).  
  Chrome solo pide permisos y registra cabeceras (`declarativeNetRequest`) y seguimiento externo para las fuentes que activas.  
  - **Catálogo disponible en [`catalog/`](catalog/):**  
    - **Mangas:** MangaDex, ManhwaWeb, CapibaraTraductor y Nexus Scan (más portadas HD de AniList, Kitsu y MangaUpdates).  
    - **Animes:** TVAnime, JKAnime y AnimeYT.  
  - **También admite:** enlaces manuales y URLs de catálogos externos compatibles con `schemaVersion: 1`.

- **Lector y reproductor integrados**  
  Lector de manga con modo cascada o página única, sinopsis expandible sin repetición, y reproductor de anime con selector de servidores, Modo Cine (`C`), pantalla completa (`F`) y seguimiento automático.

- **Respaldos y migración fácil**  
  Importa respaldos anteriores de **AnimalReader** y **AnimalViewer** (individuales o juntos), elige entre **Combinar** o **Reemplazar** con vista previa y deshacer, o exporta un respaldo unificado.

- **Atajos de teclado**  
  `/` buscar · `Esc` cerrar panel o reproductor · `F` pantalla completa · `C` Modo Cine · `Shift + ←/→` capítulo o episodio anterior/siguiente · `←/→/Espacio` pasar página.

---

## Catálogo de fuentes

Las definiciones declarativas (`.json`, `schemaVersion: 1`) viven en [`catalog/`](catalog/) y se consultan desde:

```text
https://raw.githubusercontent.com/khwancer/AnImal/main/catalog/index.json
```

Cuando una fuente cambia en GitHub, basta con actualizar su `.json` y pulsar **Actualizar** en **Ajustes → Fuentes**, sin reinstalar la extensión.

---

<div align="center">

Consulta las versiones publicadas en **[Releases](https://github.com/khwancer/AnImal/releases)**.

</div>
