import LandingSection from "./_components/landing/landingSection";

export default function Home() {
  return (
    <>
      <LandingSection />
      <div className="min-h-screen bg-bg-dark px-4 py-12 md:p-20">
        <h1 className="text-3xl font-bold">
          Mejorando el <span className="text-primary">servicio al cliente</span>
        </h1>

        <div className="mt-16 grid grid-cols-1 gap-8 md:grid-cols-2 lg:grid-cols-3">
          <div className="rounded-lg bg-white p-6 shadow-sm">
            <h2 className="mb-6 text-2xl font-semibold text-gray-700">
              Reportes
            </h2>

            <div className="mb-8 overflow-hidden rounded-lg border">
              <div className="p-4">
                <div className="mb-1 flex items-start justify-between">
                  <div>
                    <h3 className="flex items-center text-base font-medium">
                      Facturación Incorrecta
                      <span className="ml-1 text-xs text-gray-400">↗</span>
                    </h3>
                    <p className="text-xs text-gray-500">
                      Reporte de Llamada · 13 de Marzo ·{" "}
                      <span className="underline">7 min</span>
                    </p>
                  </div>
                  <div>
                    <span className="rounded bg-blue-100 px-2 py-1 text-xs text-blue-700">
                      Soporte Técnico
                    </span>
                  </div>
                </div>
                <div className="mt-1 flex justify-end gap-3">
                  <span className="text-xs text-gray-500">
                    Agente: <span className="font-medium">4/5</span>
                  </span>
                  <span className="text-xs text-gray-500">
                    Satisfacción: <span className="font-medium">8/10</span>
                  </span>
                </div>

                <div className="mt-3 border-t border-gray-100 pt-3">
                  <div className="mb-2 flex items-center gap-2">
                    <div className="flex h-6 w-6 items-center justify-center rounded bg-purple-400 p-1 text-white">
                      <span className="text-xs">+</span>
                    </div>
                    <span className="text-xs font-medium">
                      Retroalimentación
                    </span>
                  </div>

                  <p className="text-xs leading-relaxed text-gray-600">
                    El agente atendió la llamada de manera cortés y resolvió una
                    actitud profesional durante toda la interacción. Detectó
                    errores, se mostró receptivo y ofreció una respuesta rápida
                    al problema planteado por el cliente. Sin embargo, un lapso
                    de olvido de información relevante generó una pequeña
                    confusión. La actitud de servicio que tomará de nuevo al
                    resolverlo. Aunque sus acciones en el procedimiento inicial,
                    pudo haber explicado otras alternativas inmediatas que
                    evaluar a través del cliente. A pesar de este detalle, la
                    llamada en general con eficacia y el cliente recibió una
                    respuesta clara sobre el proceso a seguir.
                  </p>
                </div>
              </div>
            </div>

            <div className="space-y-4">
              <h3 className="font-medium text-gray-800">
                Creación automatizada de reportes por cada llamada:
              </h3>
              <ul className="list-disc space-y-2 pl-6">
                <li>Generación de transcript</li>
                <li>Extracción de métricas, palabras clave y temas</li>
                <li>Análisis de sentimientos</li>
              </ul>
            </div>
          </div>
          {/* Data analysis */}
          <div className="rounded-lg bg-white p-6 shadow-sm">
            <h2 className="mb-6 text-2xl font-semibold text-gray-700">
              Análisis de datos
            </h2>

            <div className="mb-8 overflow-hidden rounded-lg border border-blue-200">
              <div className="p-4">
                <div className="mb-1 flex items-start justify-between">
                  <div>
                    <h3 className="flex items-center text-base font-medium">
                      Facturación Incorrecta
                      <span className="ml-1 text-xs text-gray-400">↗</span>
                    </h3>
                    <p className="text-xs text-gray-500">
                      Reporte de Llamada · 13 de Marzo ·{" "}
                      <span className="underline">7 min</span>
                    </p>
                  </div>
                  <div>
                    <span className="rounded bg-blue-100 px-2 py-1 text-xs text-blue-700">
                      Soporte Técnico
                    </span>
                  </div>
                </div>
                <div className="mt-1 flex justify-end gap-3">
                  <span className="text-xs text-gray-500">
                    Agente: <span className="font-medium">4/5</span>
                  </span>
                  <span className="text-xs text-gray-500">
                    Satisfacción: <span className="font-medium">8/10</span>
                  </span>
                </div>

                <div className="mt-3 border-t border-gray-100 pt-3">
                  <div className="mb-2 flex items-center gap-2">
                    <div className="flex h-6 w-6 items-center justify-center rounded bg-purple-400 p-1 text-white">
                      <span className="text-xs">+</span>
                    </div>
                    <span className="text-xs font-medium">
                      Retroalimentación
                    </span>
                  </div>

                  <p className="text-xs leading-relaxed text-gray-600">
                    El agente atendió la llamada de manera cortés y resolvió una
                    actitud profesional durante toda la interacción. Detectó
                    errores, se mostró receptivo y ofreció una respuesta rápida
                    al problema planteado por el cliente. Sin embargo, un lapso
                    de olvido de información relevante generó una pequeña
                    confusión. La actitud de servicio que tomará de nuevo al
                    resolverlo. Aunque sus acciones en el procedimiento inicial,
                    pudo haber explicado otras alternativas inmediatas que
                    evaluar a través del cliente. A pesar de este detalle, la
                    llamada en general con eficacia y el cliente recibió una
                    respuesta clara sobre el proceso a seguir.
                  </p>
                </div>
              </div>
            </div>

            <div className="space-y-4">
              <h3 className="font-medium text-gray-800">
                Gráficas de volumen, satisfacción, categorías y sentimiento por
                empresa y periodo, métricas por consultor y un resumen previo a
                la llamada para cada cliente.
              </h3>
            </div>
          </div>

          {/* AI Assistant */}
          <div className="rounded-lg bg-white p-6 shadow-sm">
            <h2 className="mb-6 text-2xl font-semibold text-gray-700">
              Asistente IA
            </h2>

            <div className="mb-8 overflow-hidden rounded-lg border border-purple-200">
              <div className="flex flex-col items-center p-6">
                <div className="mb-3 text-purple-500">
                  <svg
                    width="24"
                    height="24"
                    viewBox="0 0 24 24"
                    fill="none"
                    xmlns="http://www.w3.org/2000/svg"
                  >
                    <path
                      d="M12 22C17.5228 22 22 17.5228 22 12C22 6.47715 17.5228 2 12 2C6.47715 2 2 6.47715 2 12C2 17.5228 6.47715 22 12 22Z"
                      stroke="currentColor"
                      strokeWidth="2"
                    />
                    <path
                      d="M8 12L11 15L16 9"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                </div>

                <p className="mb-4 text-sm font-medium">
                  Pregunta sobre tus llamadas
                </p>

                <div className="mb-4 w-full rounded bg-gray-100 p-2 text-center text-xs text-gray-400">
                  ¿Qué quejas se repiten en estas llamadas?
                </div>

                <div className="flex w-full items-center justify-between text-xs">
                  <div className="text-gray-500">Una llamada</div>
                  <div className="text-gray-500">Varias llamadas</div>
                  <div className="text-gray-500">Un cliente</div>
                </div>
              </div>
            </div>

            <div className="space-y-4">
              <h3 className="font-medium text-gray-800">
                Preguntas sobre una llamada, sobre las llamadas que elijas (con
                citas de la transcripción) o sobre un cliente antes de
                atenderlo.
              </h3>
            </div>
          </div>
        </div>
        {/*Cómo usar HowlX */}
        <div className="mt-32">
          <h2 className="mb-16 text-3xl font-bold">¿Cómo usar HowlX?</h2>

          <div className="grid grid-cols-1 gap-16 md:grid-cols-2">
            <div className="space-y-16">
              <div>
                <div className="mb-4 flex items-center gap-3">
                  <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-purple-400 text-white">
                    1
                  </span>
                  <h3 className="text-xl font-medium">
                    Sube el archivo de la llamada.
                  </h3>
                </div>
                <div className="rounded-lg border-2 border-dashed border-gray-200 p-8">
                  <div className="flex flex-col items-center text-center">
                    <svg
                      className="mb-4 h-12 w-12 text-purple-400"
                      viewBox="0 0 24 24"
                      fill="none"
                      xmlns="http://www.w3.org/2000/svg"
                    >
                      <path
                        d="M12 16L12 8M12 8L9 11M12 8L15 11"
                        stroke="currentColor"
                        strokeWidth="2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                      <path
                        d="M3 15V16C3 18.2091 4.79086 20 7 20H17C19.2091 20 21 18.2091 21 16V15"
                        stroke="currentColor"
                        strokeWidth="2"
                        strokeLinecap="round"
                      />
                    </svg>
                    <p className="mb-1 font-medium text-purple-400">
                      Analiza y Transcribe tu archivo
                    </p>
                    <p className="text-sm text-gray-500">
                      Arrastra o haz click para cargar
                    </p>
                  </div>
                </div>
              </div>
              <div>
                <div className="mb-4 flex items-center gap-3">
                  <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-purple-400 text-white">
                    3
                  </span>
                  <h3 className="text-xl font-medium">Realiza preguntas</h3>
                </div>

                <div className="rounded-lg bg-white p-4">
                  <div className="mb-4 flex items-center gap-2">
                    <div className="h-8 w-8 rounded-full bg-gray-200"></div>
                    <div>
                      <p className="text-sm font-medium">Consultor</p>
                      <p className="text-xs text-gray-500">
                        ¿Por qué llamó el cliente y quedó resuelto?
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <div className="flex-1">
                      <div className="rounded-lg bg-gray-100 p-3">
                        <p className="text-sm text-gray-600">
                          Reportó un cargo duplicado en su factura. El agente
                          abrió una aclaración y confirmó el reembolso, así que
                          la llamada quedó resuelta.
                        </p>
                      </div>
                    </div>
                    <button className="rounded-lg bg-purple-100 p-2">
                      <svg
                        className="h-4 w-4 text-purple-500"
                        viewBox="0 0 24 24"
                        fill="none"
                        xmlns="http://www.w3.org/2000/svg"
                      >
                        <path
                          d="M12 5V19M5 12H19"
                          stroke="currentColor"
                          strokeWidth="2"
                          strokeLinecap="round"
                        />
                      </svg>
                    </button>
                  </div>
                </div>
              </div>
            </div>

            {/* Columna derecha */}
            <div className="space-y-16">
              {/* Paso 2 */}
              <div>
                <div className="mb-4 flex items-center gap-3">
                  <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-purple-400 text-white">
                    2
                  </span>
                  <h3 className="text-xl font-medium">Visualiza el reporte</h3>
                </div>

                <div className="rounded-lg border border-gray-200 p-4">
                  <div className="mb-2 flex items-start justify-between">
                    <div>
                      <h4 className="font-medium">Facturación Incorrecta ↗</h4>
                      <p className="text-sm text-gray-500">
                        Reporte de Llamada · 13 de Marzo ·{" "}
                        <span className="underline">7 min</span>
                      </p>
                    </div>
                    <span className="rounded bg-blue-100 px-2 py-1 text-xs text-blue-700">
                      Soporte Técnico
                    </span>
                  </div>

                  <div className="mt-4 space-y-2">
                    <div className="flex items-center gap-2">
                      <span className="flex h-6 w-6 items-center justify-center rounded bg-purple-400 text-sm text-white">
                        +
                      </span>
                      <span className="text-sm font-medium">
                        Retroalimentación
                      </span>
                    </div>
                    <p className="text-sm text-gray-600">
                      El agente atendió la llamada de manera cortés...
                    </p>
                  </div>
                </div>
              </div>

              {/* Paso 3 */}
              <div>
                <div className="mb-4 flex items-center gap-3">
                  <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-purple-400 p-3 text-white">
                    4
                  </span>
                  <h3 className="text-xl font-medium">
                    Consulta tableros, métricas por consultor y análisis de
                    varias llamadas a la vez
                  </h3>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
