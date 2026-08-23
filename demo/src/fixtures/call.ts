import type { FileData } from "@/app/utils/types/main";

/**
 * One analysed call, in the exact envelope `POST /api/analyze/status/:id`
 * returns when an upload finishes — `FileData` from app/utils/types/main.
 *
 * The content is invented: a fictional customer of a fictional company, with a
 * transcript written for this demo. No real call, customer or recording is
 * involved, which is the whole reason this file exists rather than a database.
 *
 * `rating` is the model's 0-5 read on the agent and `satisfaction` its 0-10
 * read on the customer — two different scales that the report header keeps
 * apart.
 */
export const analysedCall: FileData = {
  id: "9f2c41d8b6e04a7c8f13ad55c0e27b91",
  name: "Cargo duplicado en la factura de agosto",
  date: "2026-08-22",
  type: "Facturación",
  duration: "8 min",

  report: {
    summary:
      "El cliente detectó dos cargos por el mismo servicio en su factura de agosto. La agente confirmó el duplicado, explicó que se originó al migrar el método de pago, tramitó la devolución a 5 días hábiles y ofreció una nota de crédito. El cliente aceptó y pidió confirmación por correo.",
    feedback:
      "Buen manejo: la agente verificó el cargo antes de prometer nada y explicó la causa en lugar de disculparse en abstracto. Dos cosas a corregir — tardó 1:40 en pedir el número de factura, que es el dato que desbloquea toda la llamada, y no confirmó por qué canal llegaría la notificación hasta que el cliente lo pidió. Cerrar con un resumen hablado del siguiente paso habría evitado esa pregunta.",
    keyTopics: ["Cargo duplicado", "Migración del método de pago", "Devolución y nota de crédito"],
    emotions: ["1. Molestia", "2. Alivio", "3. Confianza"],
    sentiment: "Negativo al inicio · Positivo al cierre",
    output:
      "Devolución tramitada (folio DEV-20488) a 5 días hábiles, nota de crédito emitida y confirmación enviada por correo.",
    riskWords: ["1. cancelar", "2. cobro indebido"],
    rating: 4,
    satisfaction: 8,
  },

  transcript: [
    { speaker: "Agente", text: "Gracias por llamar a soporte, le atiende Sandra. ¿En qué le puedo ayudar?", start: 0, end: 5 },
    { speaker: "Cliente", text: "Buenos días. Me llegó la factura de agosto y viene cobrado dos veces el mismo servicio. Es un cobro indebido y quiero saber qué pasó.", start: 5, end: 16 },
    { speaker: "Agente", text: "Lamento mucho lo que está viendo. Sí me suena a un duplicado, permítame revisarlo con usted.", start: 16, end: 23 },
    { speaker: "Cliente", text: "Es que además ya me pasó en junio. Si vuelve a ocurrir voy a tener que cancelar el contrato.", start: 23, end: 33 },
    { speaker: "Agente", text: "Entiendo, y con razón. ¿Me comparte el número de factura, por favor? Está arriba a la derecha del documento.", start: 100, end: 108 },
    { speaker: "Cliente", text: "Sí, es la F-2026-08-4471.", start: 108, end: 113 },
    { speaker: "Agente", text: "Gracias. Ya la tengo en pantalla… efectivamente, hay dos cargos por 4,300 pesos con la misma fecha. Se generaron cuando migramos su método de pago el 2 de agosto: quedó la domiciliación anterior activa y se cobró por ambas.", start: 113, end: 134 },
    { speaker: "Cliente", text: "O sea que fue un error de ustedes.", start: 134, end: 138 },
    { speaker: "Agente", text: "Así es, y no debió pasar. Lo que puedo hacer ahora mismo es tramitar la devolución del cargo duplicado. El reembolso tarda cinco días hábiles en reflejarse en su estado de cuenta.", start: 138, end: 152 },
    { speaker: "Cliente", text: "Cinco días es bastante, pero está bien si queda resuelto.", start: 152, end: 158 },
    { speaker: "Agente", text: "Queda resuelto. Además le emito una nota de crédito por el inconveniente, aplicable a su próxima facturación. El folio de la devolución es DEV-20488.", start: 158, end: 172 },
    { speaker: "Cliente", text: "Perfecto. ¿Y me llega algo por escrito? No quiero depender de que yo lo apunte.", start: 172, end: 180 },
    { speaker: "Agente", text: "Claro. Le envío la confirmación por correo al que tenemos registrado, con el folio y la fecha estimada del reembolso.", start: 180, end: 190 },
    { speaker: "Cliente", text: "Muy bien, con eso me quedo tranquilo. Gracias por resolverlo rápido.", start: 214, end: 221 },
    { speaker: "Agente", text: "A usted por avisarnos. También dejé una nota en su cuenta para que la domiciliación anterior quede dada de baja y no se repita. ¿Le puedo ayudar en algo más?", start: 221, end: 234 },
    { speaker: "Cliente", text: "No, es todo. Buen día.", start: 234, end: 237 },
  ],

  messages: [],
};

/**
 * The assistant exchange the tour plays.
 *
 * In the running product these come back from `POST /backend/chat`, which
 * grounds the answer server-side on this call's cached report *and* full
 * transcript. Written out here, they are what that endpoint answered for this
 * transcript — not a paraphrase of the report.
 */
export const assistantScript: { role: "user" | "assistant"; text: string }[] = [
  { role: "user", text: "¿Qué debe hacer el equipo después de esta llamada?" },
  {
    role: "assistant",
    text: "Tres cosas concretas:\n\n1. **Confirmar la baja de la domiciliación anterior** — la agente dejó una nota en la cuenta, pero el duplicado se originó ahí y ya había ocurrido en junio.\n2. **Verificar el folio DEV-20488** a los cinco días hábiles; el cliente pidió constancia escrita y espera el reembolso reflejado.\n3. **Revisar a quién más le migró el método de pago el 2 de agosto** — si la doble domiciliación fue sistémica, hay más facturas duplicadas sin reportar.",
  },
  { role: "user", text: "¿Estuvo en riesgo la cuenta?" },
  {
    role: "assistant",
    text: 'Sí, brevemente. En el minuto 0:23 el cliente dice: *"Si vuelve a ocurrir voy a tener que cancelar el contrato"* — es la segunda incidencia del mismo tipo. El cierre fue positivo (satisfacción 8/10), pero la amenaza estaba condicionada a una reincidencia, no retirada.',
  },
];
