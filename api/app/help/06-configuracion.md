# Configuración de IA y rúbrica

`action: settings`

Solo los administradores entran aquí.

## Proveedor

HowlX no está atado a un proveedor. Se puede configurar:

- **Google Gemini** — transcribe y analiza con una sola llave. Separa hablantes
  desde el audio.
- **OpenAI** — GPT para el análisis, Whisper para la transcripción.
- **Claude** — solo análisis.
- **Ollama**, **LM Studio** o cualquier endpoint compatible con OpenAI — corren
  en tu propia máquina, sin llave y sin que el audio salga del equipo.

## Elegir el modelo

El campo **Modelo** se escribe libremente, pero no hace falta adivinar: pulsa
**Actualizar lista de modelos** y HowlX le pregunta al backend qué modelos tiene, con su
tamaño, cuantización y ventana de contexto. Para Ollama esa lista es la única
correcta, porque los nombres llevan etiqueta: una máquina con `llama3.1:8b`
**no** tiene `llama3.1` (eso resuelve a `:latest` y da 404).

Si el nombre escrito no está en la lista, la página lo avisa antes de guardar en
vez de dejar que falle en la siguiente llamada.

**URL base** viene ya rellenada con la dirección que funciona desde donde corre
HowlX. Dentro de un contenedor `localhost` es el contenedor, así que un Ollama
en tu máquina se alcanza como `host.docker.internal`. Para uno en otra máquina,
`OLLAMA_BASE_URL`.

## Ventana de contexto máxima (solo modelos locales)

Es un **techo, no un objetivo**: cada petición pide la ventana más chica que la
aguante. Importa porque el KV cache se reserva por la ventana que *declaras*,
no por lo que usas — medido en una tarjeta de 8 GB, el mismo prompt corto dio
42.8 tok/s con 4k y 22.9 tok/s con 32k, porque a 32k un tercio del modelo se va
a RAM del sistema.

Se elige de una lista por **tamaño de VRAM** en vez de escribir un número,
porque el valor correcto es `(VRAM − pesos del modelo) ÷ KV cache por token`, y
ese último término depende del diseño de atención del modelo, no de cuántos
parámetros tiene. Medido en esa misma tarjeta: `llama3.1:8b` cuesta 143.6 KiB
por token de contexto y `gemma3:27b` cuesta 4.8 — el modelo de 27B aguanta una
ventana **más grande** que el de 8B. Nadie debería tener que deducir eso para
llenar un campo.

Las opciones son valores seguros para un modelo denso típico en esa VRAM, no un
óptimo calculado: quedarse corto solo afecta a las llamadas largas, que se leen
en más partes (más lento y con un reporte más débil, ver abajo), mientras que
pasarse empuja el modelo a RAM del sistema y encarece **todas** las peticiones.
Queda **Personalizado** para quien ya midió lo suyo, y la lista de modelos
muestra la ventana que anuncia cada uno.

La ventana y los **tokens máximos** se eligen juntos, porque la respuesta ocupa
la misma ventana que la llamada: con 8,192 de ventana y 4,000 de respuesta queda
menos de la mitad para leer. Una pareja que no deja espacio se rechaza al
guardar.

Con `Sin techo` las peticiones se siguen dimensionando una por una, pero nada se
limita y nada se parte.

## Llamadas largas

Una llamada que no cabe en ese techo se **lee por partes** en vez de recortarse
en silencio: cada parte reporta lo que vio (hechos, citas, temas, palabras de
riesgo) y **una sola pasada final califica la llamada completa** con la misma
rúbrica que una llamada corta.

Las calificaciones nunca se promedian entre partes. Una llamada que va bien
cincuenta minutos y se cae en los últimos cinco no es "casi buena", y promediar
es justo lo que borra esa señal.

El reporte avisa cuando se leyó por partes. Es un reporte más débil —no ve lo
que solo aparece comparando el minuto cinco con el cincuenta— y eso se dice en
vez de esconderse. Medido con `llama3.1:8b` y 1,000 tokens máximos: una llamada
de 90 minutos (~23,500 tokens) se leyó en 5 partes en 41 s, contra 45 s de una
sola pasada de 32k, con la misma calificación. Con los 4,000 tokens máximos de
fábrica la misma llamada se lee en unas 10 partes, porque cada una tiene menos
espacio.

En llamadas de varias horas las notas de todas las partes tampoco caben juntas:
las de partes vecinas se resumen antes de calificar, y se pierde algo más de
detalle.

## Si el modelo local tarda demasiado

Cada petición tiene un límite de tiempo (120 segundos como mínimo para Ollama).
Si el modelo no responde a tiempo, el análisis falla y el mensaje lo dice. Las
opciones son usar un modelo más chico o más rápido, o subir
`AI_REQUEST_TIMEOUT_SECONDS`.

## Guardado

La configuración se guarda en la base de datos y sobrevive a un reinicio. Antes
vivía solo en memoria: bastaba con reiniciar el contenedor para volver a Gemini
sin que nada lo dijera. Si por alguna razón no se puede escribir, la página lo
advierte en vez de decir que se guardó, y las llaves que ya estaban guardadas no
se tocan.

## Transcripción por separado

Transcribir y razonar son trabajos distintos y pueden usar modelos distintos.
Dejando el proveedor de transcripción vacío, uno solo hace ambas cosas. Si lo
llenas, puedes tener por ejemplo **Whisper local para el audio y Gemini para el
reporte**.

El modelo de transcripción puede quedar vacío con Gemini y con OpenAI, que
entonces usa `whisper-1`. Con un servidor propio hay que escribirlo, porque cada
uno nombra sus modelos a su manera.

Un backend que no distingue hablantes (Whisper) hace que los turnos se infieran
del texto con el modelo de análisis, lo cual es más débil en llamadas con
varias voces.

## Rúbrica de evaluación

La rúbrica define **cómo se juzga una llamada**: qué significa un 5, qué cuenta
como palabra de riesgo, qué le importa a esta organización. Un banco y una
clínica no evalúan lo mismo.

El formato de la respuesta no se edita aquí: se genera del esquema, así que
ninguna redacción puede romper el contrato.

El flujo es: escribir una versión, **Guardar versión**, **Validar** y luego
**Activar**.

Validar gasta una llamada real al modelo y exige que el reporte resultante
además de tener el formato correcto **diga algo**. Una versión que no pasó la
validación no se puede activar — es lo que evita que una redacción razonable a
simple vista degrade todos los análisis siguientes.

Siempre se puede volver a la rúbrica incluida con **Usar la incluida**.
