-- A few analysed calls for the demo consultant, so Logs, the Dashboard and the
-- Feedback Manager have something to render — and so the two reconstructed
-- functions in 04-missing-objects.sql are exercised against real rows rather
-- than returning empty and looking fine.
--
-- Dates are relative to CURRENT_DATE so the day/week/month windows in
-- get_calls_by_range_v3 always have data on both sides of currentStart.
--
-- satisfaction is on a 0-10 scale, not 0-5: web/src/app/api/callLogs/route.ts:83
-- classifies a call as Positive at >= 7.
--
-- Idempotent: keyed on calls.name.

BEGIN;

INSERT INTO "calls" (
    "name", "context", "satisfaction", "duration", "summary", "date",
    "transcript", "main_ideas", "type", "consultant_id", "client_id",
    "feedback", "sentiment_analysis", "risk_words", "output",
    "diarized_transcript"
)
SELECT
    v.name, v.context, v.satisfaction, v.duration, v.summary, v.date,
    v.transcript, v.main_ideas, v.type,
    (SELECT id FROM "consultant" WHERE email = 'demo@howlx.local'),
    (SELECT id FROM "client" WHERE email = v.client_email),
    v.feedback, v.sentiment, v.risk_words, NULL,
    v.diarized::json
FROM (VALUES
    (
        'NeorisTest.mp3',
        'Integración SAP con Google Cloud',
        9, 126,
        'El cliente reportó problemas de integración entre su sistema SAP (en entorno híbrido) y Google Cloud, con lentitud y errores de sincronización tras una actualización reciente. El consultor propuso una sesión de diagnóstico.',
        CURRENT_DATE,
        'Cliente: Buenos días, tenemos un problema con la sincronización. Agente: Buenos días, con gusto lo reviso.',
        ARRAY['Integración SAP', 'Sincronización', 'Google Cloud'],
        'Technology', 'eric.adams@solutions.example',
        'Carlos provided excellent customer service, showing empathy and offering a clear solution. The call was handled efficiently and professionally.',
        'Positive', ARRAY[]::TEXT[],
        '[{"speaker":"Agent","text":"Buenos dias, gracias por llamar a soporte. En que puedo ayudarle?","start":0.0,"end":4.2},{"speaker":"Customer","text":"Tenemos errores de sincronizacion entre SAP y Google Cloud desde la ultima actualizacion.","start":4.5,"end":11.8},{"speaker":"Agent","text":"Entiendo. Agendemos una sesion de diagnostico para revisar los logs del conector.","start":12.0,"end":18.6}]'
    ),
    (
        'Technical onboarding',
        'Alta de nuevo entorno',
        8, 380,
        'Sesión de onboarding técnico para un entorno nuevo. Se cubrió el alta de usuarios y la configuración inicial de permisos.',
        CURRENT_DATE - 3,
        'Agente: Vamos a revisar la configuración inicial.',
        ARRAY['Onboarding', 'Permisos'],
        'Technology', 'max.v@deltacorp.example',
        'Clear and well-paced walkthrough. Could have confirmed understanding more often.',
        'Positive', ARRAY[]::TEXT[],
        '[{"speaker":"Agent","text":"Vamos a revisar la configuracion inicial del entorno.","start":0.0,"end":3.9},{"speaker":"Customer","text":"Perfecto, tengo la consola abierta.","start":4.1,"end":6.5}]'
    ),
    (
        'Facturación Incorrecta',
        'Reclamo de facturación',
        3, 420,
        'El cliente reclamó cargos duplicados en la última factura. Se escaló al área de facturación y se prometió respuesta en 48 horas.',
        CURRENT_DATE - 20,
        'Cliente: Me cobraron dos veces. Agente: Lo escalo de inmediato.',
        ARRAY['Facturación', 'Cargo duplicado', 'Escalación'],
        'Billing', 'lewis.h@gammaworks.example',
        'The agent stayed calm but did not acknowledge the customer''s frustration early enough, and left the resolution date vague.',
        'Negative', ARRAY['cargo duplicado', 'reembolso']::TEXT[],
        '[{"speaker":"Customer","text":"Me cobraron dos veces este mes y nadie me ha respondido.","start":0.0,"end":5.4},{"speaker":"Agent","text":"Lamento la situacion, lo escalo al area de facturacion de inmediato.","start":5.6,"end":11.2}]'
    )
) AS v(name, context, satisfaction, duration, summary, date, transcript,
       main_ideas, type, client_email, feedback, sentiment, risk_words, diarized)
WHERE NOT EXISTS (SELECT 1 FROM "calls" c WHERE c.name = v.name);

COMMIT;
