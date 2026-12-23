/**
 * @jest-environment jsdom
 */
import { expect, describe, it, jest } from "@jest/globals";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { render, screen } from "@testing-library/react";
import ts from "typescript";

import SlidingChatPanel from "@/app/_components/SCD/DeepAnalisis/slidingChatPannel";
import EnhancedClientInsight from "@/app/_components/sr/EnhancedClientInsight";

/**
 * A call's date is a day, and has to read as that day in every timezone.
 *
 * West of Greenwich, UTC midnight is still the evening before, which is where
 * these screens showed every call one day early.
 */

const DATES = ts.transpileModule(
  readFileSync(resolve(__dirname, "../../../src/app/utils/dates.ts"), "utf8"),
  { compilerOptions: { module: ts.ModuleKind.CommonJS } },
).outputText;

/**
 * Evaluate *expression* with dates.ts loaded, in a process of its own: Node
 * reads TZ from the real environment, which a test cannot change from inside
 * Jest.
 */
const inZone = (zone: string, expression: string) =>
  execFileSync(
    process.execPath,
    ["-e", `${DATES}\nprocess.stdout.write(String(${expression}))`],
    { env: { ...process.env, TZ: zone }, encoding: "utf8" },
  );

const COLUMN = `new Date("2026-08-13T00:00:00.000Z")`;
const LONG = `{ locale: "es-ES", year: "numeric", month: "long", day: "numeric" }`;

describe("a DATE column", () => {
  it.each(["America/Mexico_City", "UTC", "Asia/Tokyo"])(
    "is the same day in %s",
    (zone) => {
      expect(
        inZone(zone, `formatCallDate(dayOf(${COLUMN}), undefined, ${LONG})`),
      ).toBe("13 de agosto de 2026");
      expect(
        inZone(
          zone,
          `formatCallDate("2026-08-13", undefined, { locale: "es-MX" })`,
        ),
      ).toBe("13/8/2026");
    },
  );

  it("is the day before when formatted directly, west of UTC", () => {
    // Why dayOf exists, and proof that the zone above took effect.
    expect(
      inZone(
        "America/Mexico_City",
        `${COLUMN}.toLocaleDateString("es-ES", { day: "numeric" })`,
      ),
    ).toBe("12");
  });
});

describe("the screens that show one", () => {
  it("Client Insight: last contact and each call", () => {
    const date = new Date("2026-08-13T00:00:00.000Z");
    // The panel's `<style jsx>` is compiled by Next, not by Jest, so React
    // complains about its attributes here.
    jest.spyOn(console, "error").mockImplementation(() => undefined);
    render(
      <EnhancedClientInsight
        clientInsight={{
          clientName: "Ana Ruiz",
          lastContact: date,
          summary: "",
          keyEmotions: [],
          commonTopics: [],
          recommendation: "",
          reports: [
            {
              id: "1",
              name: "Facturación",
              date,
              duration: 60,
              report: {
                sentiment: "",
                rating: 8,
                summary: "",
                feedback: "",
                keyTopics: [],
                emotions: [],
              },
            },
          ],
        }}
      />,
    );
    jest.restoreAllMocks();
    expect(screen.getAllByText(/13 de agosto de 2026/)).toHaveLength(2);
  });

  it("Deep Analysis: the calls offered", () => {
    render(
      <SlidingChatPanel
        question=""
        callIds={[]}
        onQuestionChange={jest.fn()}
        onAddCallId={jest.fn()}
        onRemoveCallId={jest.fn()}
        onSubmitQuestion={jest.fn()}
        onSearchCalls={() => []}
        availableCalls={[
          {
            id: "1",
            name: "Facturación",
            callDate: "2026-08-13",
            client: "Ana Ruiz",
            clientCompany: "ACME",
            category: "Soporte",
            rating: "Positive",
          },
        ]}
      />,
    );
    expect(
      screen.getByText(new Date(2026, 7, 13).toLocaleDateString()),
    ).toBeTruthy();
  });
});
