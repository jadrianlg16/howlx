import ClientsController from "@/app/controllers/clientController";
import SessionController from "@/app/controllers/sessionController";
import { db } from "@/server/db";
import { roleForConsultant } from "@/server/api/authz";
import { NextResponse } from "next/server";

/**
 * The client list for the iOS app's picker.
 *
 * Same rule as the web pickers (`companyClient.getAll`): an account outside
 * the organisation chart gets nothing, and only an administrator gets the
 * clients' email addresses. Everyone else needs a name to file a call against.
 */
export async function GET(req: Request) {
  const sessionController = SessionController.getInstance();
  const clientsController = ClientsController.getInstance();
  const sessionResponse = await sessionController.getSession(req);

  if (sessionResponse.status !== 200) {
    return sessionResponse;
  }

  const sessionData = await sessionResponse.json();
  const consultantId = await sessionController.getConsultantId(sessionData);
  if (consultantId === null) {
    return NextResponse.json(
      { error: "Your account is not linked to a consultant profile." },
      { status: 403 },
    );
  }

  const role = await roleForConsultant(db, consultantId);
  const clients = await clientsController.getClients({
    includeEmail: role === "administrator",
  });
  return NextResponse.json(clients);
}
