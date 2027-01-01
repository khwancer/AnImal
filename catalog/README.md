# Catálogo de fuentes de AnImal

Esta carpeta guarda definiciones declarativas (`.json`, `schemaVersion: 1`) de fuentes opcionales.
AnImal **inicia en blanco** sin ninguna fuente activa: cada persona elige cuáles activar desde **Ajustes → Fuentes** o importando un archivo `.json`.

## Estructura

- `index.json`: índice leído desde GitHub (`https://raw.githubusercontent.com/khwancer/AnImal/main/catalog/index.json`).
- `manga/*.json`: fuentes de manga/manhwa.
- `anime/*.json`: fuentes de anime.

## Actualizar o añadir una fuente

Edita o crea el `.json` correspondiente, regístralo en `index.json` y sube el cambio a `main`.
Quienes usen AnImal verán la fuente disponible o con botón **Actualizar** al recargar el catálogo en Ajustes, sin reinstalar la extensión.
