/**
 * What the tRPC routers would have returned.
 *
 * Shapes are copied from the routers, not invented:
 *   savedCalls  → server/api/routers/calls.ts:getRecentForWorkspace
 *   clients     → server/api/routers/companyClient.ts:getAll
 *   companies   → server/api/routers/company.ts:getAll
 *   notesByCall → server/api/routers/notes.ts:listForCall (the `shape` helper)
 *
 * The companies are the same fictional set the database seed uses, so the demo
 * and a freshly seeded local instance tell the same story.
 */

export const consultantId = 1;

export const savedCalls = [
  { id: 41, name: "Renovación anual — Alphatech", date: "2026-08-18", type: "Renovación", duration: 742 },
  { id: 40, name: "Alta de usuarios — Betasoft", date: "2026-08-17", type: "Onboarding", duration: 515 },
  { id: 39, name: "Incidencia de facturación — Gammaworks", date: "2026-08-14", type: "Facturación", duration: 1080 },
];

export const companies = [
  { id: 1, name: "Alphatech" },
  { id: 2, name: "Betasoft" },
  { id: 3, name: "Gammaworks" },
  { id: 4, name: "Deltacorp" },
];

export const clients = [
  { id: 11, firstname: "Miguel", lastname: "Cuesta", company: { name: "Alphatech" } },
  { id: 12, firstname: "Dana", lastname: "Duarte", company: { name: "Betasoft" } },
  { id: 13, firstname: "Lewis", lastname: "Herrera", company: { name: "Gammaworks" } },
  { id: 14, firstname: "Max", lastname: "Villalobos", company: { name: "Deltacorp" } },
];

/** Notes hang off a saved call, so only the saved ones have any. */
export const notesByCall: Record<number, {
  id: number;
  callId: number;
  body: string;
  anchorSeconds: number | null;
  author: string;
  createdAt: string;
  updatedAt: string;
  isMine: boolean;
}[]> = {
  39: [
    {
      id: 7,
      callId: 39,
      body: "Aquí el cliente confirma que el cargo duplicado ya se reflejó en su estado de cuenta. Vale la pena citarlo en la junta de cobranza.",
      anchorSeconds: 214,
      author: "Demo Administrador",
      createdAt: "2026-08-14T18:04:00.000Z",
      updatedAt: "2026-08-14T18:04:00.000Z",
      isMine: true,
    },
  ],
};
