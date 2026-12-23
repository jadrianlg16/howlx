import { expect, describe, it, jest, beforeEach } from "@jest/globals";
import { Prisma } from "@prisma/client";

/**
 * What the client form is told when the server refuses it.
 *
 * Sent through the HTTP handler rather than a caller, because the message a
 * browser reads is the one the error formatter writes, and a caller skips it.
 */

// trpc.ts imports these for the HTTP context; the handler is given its own.
jest.mock("@/server/auth", () => ({ auth: jest.fn() }));
jest.mock("@/server/db", () => ({ db: {} }));
// ESM-only. The envelope is kept, so the request and response keep its shape.
jest.mock("superjson", () => ({
  __esModule: true,
  default: {
    serialize: (value: unknown) => ({ json: value }),
    deserialize: (payload: { json: unknown }) => payload.json,
  },
}));

import { fetchRequestHandler } from "@trpc/server/adapters/fetch";
import { createTRPCRouter } from "@/server/api/trpc";
import { clientRouter } from "@/server/api/routers/companyClient";
import { contextFor, fakeDb } from "./fakeDb";

const router = createTRPCRouter({ companyClient: clientRouter });

const write = jest.fn<() => Promise<unknown>>();

async function post(procedure: "createClient" | "editClient", input: object) {
  const { db } = fakeDb();
  Object.assign(db.client, { create: write, update: write });

  const response = await fetchRequestHandler({
    endpoint: "/api/trpc",
    router,
    req: new Request(`http://localhost/api/trpc/companyClient.${procedure}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ json: input }),
    }),
    createContext: () => contextFor(db, "user-admin"),
  });
  const body = (await response.json()) as {
    error?: { json: { message: string; data: { code: string } } };
  };
  return { status: response.status, error: body.error?.json };
}

const ANA = {
  id: 100,
  firstname: "Ana",
  lastname: "Ruiz",
  email: "ana@example.com",
  company_id: 10,
};

beforeEach(() => {
  write.mockReset();
});

describe("a client the server refuses", () => {
  it("names an invalid address instead of sending the issue list", async () => {
    // Passes the browser's own check, so the server is the first to object.
    const { status, error } = await post("createClient", {
      ...ANA,
      email: "ana@example",
    });
    expect(status).toBe(400);
    expect(error?.message).toBe("Correo inválido");
    expect(write).not.toHaveBeenCalled();
  });

  it("lists every problem, in the schema's words", async () => {
    const { error } = await post("createClient", {
      ...ANA,
      firstname: "",
      email: "ana@example",
    });
    expect(error?.message).toBe("Nombre vacío. Correo inválido");
  });

  it.each(["createClient", "editClient"] as const)(
    "says a taken address is taken (%s)",
    async (procedure) => {
      write.mockRejectedValue(
        new Prisma.PrismaClientKnownRequestError(
          "\nInvalid `prisma.client.create()` invocation:\n\nUnique constraint failed on the fields: (`email`)",
          { code: "P2002", clientVersion: "test" },
        ),
      );
      const { status, error } = await post(procedure, ANA);
      expect(status).toBe(409);
      expect(error?.message).toBe("Ya existe un cliente con ese correo");
    },
  );

  it("does not blame the address for any other failure", async () => {
    write.mockRejectedValue(new Error("connection lost"));
    const { status, error } = await post("createClient", ANA);
    expect(status).toBe(500);
    expect(error?.message).toBe("connection lost");
  });
});
