import { expect, describe, it } from '@jest/globals';
import { callToMarkdown, markdownFilename } from '@/app/utils/reportMarkdown';
import type { CallForExport } from '@/app/utils/reportMarkdown';

const base: CallForExport = {
  title: 'Facturación Incorrecta',
  date: '2026-07-24',
  duration: '00:07:00',
  type: 'Billing',
  report: {
    summary: 'El cliente reportó un cargo duplicado.',
    feedback: 'Buen manejo del reclamo.',
    keyTopics: ['Facturación', 'Reembolso'],
    emotions: ['Frustración'],
    sentiment: 'Negative',
    output: 'Se emitió el reembolso.',
    riskWords: ['cancelar'],
    rating: 4,
    satisfaction: 7,
  },
  transcript: [
    { speaker: 'Agent', text: 'Buenas tardes.', start: 0, end: 2 },
    { speaker: 'Customer', text: 'Me cobraron dos veces.', start: 3, end: 6 },
  ],
  notes: [],
};

describe('callToMarkdown', () => {
  it('carries every report field into the document', () => {
    const md = callToMarkdown(base);

    expect(md).toContain('# Facturación Incorrecta');
    expect(md).toContain('El cliente reportó un cargo duplicado.');
    expect(md).toContain('- Facturación');
    expect(md).toContain('| Calificación del agente | 4/5 |');
    expect(md).toContain('| Satisfacción del cliente | 7/10 |');
  });

  it('timestamps transcript lines', () => {
    const md = callToMarkdown(base);
    expect(md).toContain('**[0:00] Agent:** Buenas tardes.');
    expect(md).toContain('**[0:03] Customer:** Me cobraron dos veces.');
  });

  it('omits the transcript section when there is nothing to show', () => {
    const md = callToMarkdown({ ...base, transcript: [] });
    expect(md).not.toContain('## Transcripción');
  });

  it('renders an empty list as a dash rather than a blank section', () => {
    const md = callToMarkdown({
      ...base,
      report: { ...base.report, riskWords: [] },
    });
    expect(md).toContain('## Palabras de riesgo\n\n—');
  });

  it('includes notes, pinned ones stamped with their moment', () => {
    const md = callToMarkdown({
      ...base,
      notes: [
        {
          body: 'Aquí interrumpe al cliente.',
          author: 'Demo Admin',
          anchorSeconds: 12,
          createdAt: '2026-08-21T22:37:59.000Z',
        },
        {
          body: 'Coaching pendiente.',
          author: 'Demo Admin',
          anchorSeconds: null,
          createdAt: '2026-08-21T22:37:28.000Z',
        },
      ],
    });

    expect(md).toContain('## Notas');
    expect(md).toContain('**[0:12]** *Demo Admin*');
    expect(md).toContain('> Aquí interrumpe al cliente.');
    // The unpinned one carries no timestamp prefix.
    expect(md).toContain('*Demo Admin* — ');
  });

  it('quotes a note so its own headings cannot restructure the document', () => {
    const md = callToMarkdown({
      ...base,
      notes: [
        {
          body: '# No soy un encabezado\nsegunda línea',
          author: 'A B',
          anchorSeconds: null,
          createdAt: '2026-08-21T22:00:00.000Z',
        },
      ],
    });

    expect(md).toContain('> # No soy un encabezado');
    expect(md).toContain('> segunda línea');
    expect(md).not.toMatch(/^# No soy un encabezado$/m);
  });
});

describe('markdownFilename', () => {
  it('strips anything a filesystem would object to', () => {
    expect(markdownFilename('Facturación / Incorrecta?')).toMatch(
      /^Facturaci_n_Incorrecta_\d{4}-\d{2}-\d{2}\.md$/,
    );
  });

  it('falls back when the title is empty or entirely punctuation', () => {
    expect(markdownFilename('')).toMatch(/^llamada_\d{4}-\d{2}-\d{2}\.md$/);
    expect(markdownFilename('***')).toMatch(/^llamada_\d{4}-\d{2}-\d{2}\.md$/);
  });
});
