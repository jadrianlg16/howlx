# Analizar una llamada

`action: workspace`

La pantalla **Llamadas** es donde se analiza una grabación. Hay dos formas de
empezar, ambas desde el botón **+ Agregar nueva llamada** del panel izquierdo:

- **Cargar archivo** — sube una grabación que ya tienes. Se aceptan archivos de
  audio y también de **video**: el audio se extrae antes de enviarlo al modelo,
  así que una grabación de Zoom, Teams o Meet funciona directamente.
- **Graba** — graba desde el navegador. Si el navegador lo permite también
  captura el audio del sistema, para grabar una llamada que ocurre en otra
  aplicación. En iPhone y en Android esa opción no aparece porque el navegador
  no la ofrece.

## Qué pasa mientras se analiza

El análisis toma minutos, no segundos, y la pantalla dice en qué paso va:

1. **Recibiendo la grabación** — el archivo se está subiendo.
2. **Extrayendo el audio** — solo si subiste un video.
3. **Transcribiendo la llamada** — audio a texto.
4. **Identificando a los participantes** — quién es el agente y quién el cliente.
5. **Generando el reporte** — el análisis estructurado.

No hace falta quedarse mirando: el análisis sigue aunque cierres la ventana de
carga o vayas a otra pantalla, y al volver a **Llamadas** aparece en curso o ya
terminado. Recargar la página tampoco lo detiene, siempre que la grabación ya se
haya terminado de subir.

Si un paso se queda mucho tiempo detenido, lo más probable es un problema con
el proveedor de IA configurado; un administrador puede revisarlo en
Configuración.

## Si el análisis falla

La llamada se queda en pantalla con el motivo y dos botones:

- **Reintentar** — vuelve a intentarlo sin tener que elegir el archivo otra vez.
- **Descargar grabación** — guarda el audio en tu equipo. Si grabaste desde el
  navegador, esa es la única copia: descárgala antes de recargar o cerrar la
  pestaña.

Si el mensaje dice que no se detectó voz (*no speech was detected*), la
grabación está en silencio; suele pasar cuando se compartió la pantalla sin
audio.

## Límites

El tamaño máximo de archivo lo fija el administrador con `MAX_UPLOAD_MB`, y por
defecto son 500 MB. Un archivo sin pista de audio se rechaza con un mensaje
claro en vez de fallar a mitad del análisis.
