import { signupRouter } from "howl/server/api/routers/signup";
import { createCallerFactory, createTRPCRouter } from "howl/server/api/trpc";
import { feedbackRouter } from "./routers/feedback";
import { companyRouter } from "./routers/company";
import { clientRouter } from "./routers/companyClient";
import { clientInsightRouter } from "@/app/smartRecom/routers/clientInsight";
import { clientResolverRouter } from "@/app/smartRecom/routers/clientResolver";
import { callRouter } from "./routers/calls";
import { notesRouter } from "./routers/notes";
import { apiTokenRouter } from "./routers/apiTokens";
import { userRouter } from "./routers/user";
import { consultantRouter } from "./routers/consultant";
import { feedbackManagerRouter } from "@/app/smartRecom/routers/feedbackManager";

/** Every tRPC router the app serves. A new router must be registered here. */
export const appRouter = createTRPCRouter({
  signup: signupRouter,
  feedback: feedbackRouter,
  company: companyRouter,
  companyClient: clientRouter,
  clientInsight: clientInsightRouter,
  clientResolver: clientResolverRouter,
  calls: callRouter,
  notes: notesRouter,
  apiTokens: apiTokenRouter,
  user: userRouter,
  consultant: consultantRouter,
  feedbackManager: feedbackManagerRouter,
});

// export type definition of API
export type AppRouter = typeof appRouter;

/**
 * A server-side caller, so a route handler can run the same procedures, with
 * the same authorization, for a caller it has already identified. `/api/mcp`
 * uses it for personal-token requests.
 */
export const createCaller = createCallerFactory(appRouter);
