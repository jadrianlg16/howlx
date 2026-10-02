import { db } from "@/server/db";
import type { client } from "@prisma/client";

class ClientsController {
  private static instance: ClientsController;

  public static getInstance(): ClientsController {
    if (!this.instance) {
      this.instance = new ClientsController();
    }
    return this.instance;
  }

  /**
   * Every client, with its company.
   *
   * Without `includeEmail` the address comes back as an empty string rather
   * than being left out: the iOS client decodes this list with a fixed shape,
   * and a missing key would fail the whole response rather than one field.
   */
  public async getClients({
    includeEmail,
  }: {
    includeEmail: boolean;
  }): Promise<client[]> {
    const clients = await db.client.findMany({
      include: {
        company: true,
      },
    });

    return includeEmail
      ? clients
      : clients.map((client) => ({ ...client, email: "" }));
  }
}

export default ClientsController;
