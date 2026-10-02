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

## Ventana de contexto (solo Ollama)

Ollama **recorta el prompt sin avisar** cuando pasa de su ventana. Con los 4k
por defecto, una llamada de más de unos minutos se analiza solo por su parte
final y el reporte suena convincente aunque hable de una conversación que no
ocurrió. Súbela al menos a la longitud de tu transcripción más larga, dentro de
lo que soporte el modelo. `0` deja el valor por defecto de Ollama.

## Guardado

La configuración se guarda en la base de datos y sobrevive a un reinicio. Antes
vivía solo en memoria: bastaba con reiniciar el contenedor para volver a Gemini
sin que nada lo dijera. Si por alguna razón no se puede escribir, la página lo
advierte en vez de decir que se guardó.

## Transcripción por separado

Transcribir y razonar son trabajos distintos y pueden usar modelos distintos.
Dejando el proveedor de transcripción vacío, uno solo hace ambas cosas. Si lo
llenas, puedes tener por ejemplo **Whisper local para el audio y Gemini para el
reporte**.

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
