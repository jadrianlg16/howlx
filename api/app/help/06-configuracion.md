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
