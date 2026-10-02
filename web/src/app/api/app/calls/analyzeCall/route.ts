import { NextResponse } from "next/server";
import SessionController from "@/app/controllers/sessionController";
import CallsController from "@/app/controllers/callController";
import { callSchema } from "@/app/utils/schemas/callSchema";
import { parseCallDate, parseDurationToSeconds } from "@/app/utils/dates";
import axios, { AxiosError } from "axios";

export async function POST(req: Request) {
  const sessionController = SessionController.getInstance();
  const callsController = CallsController.getInstance();
  const sessionResponse = await sessionController.getSession(req);

  if (sessionResponse.status !== 200) {
    return sessionResponse;
  }

  const sessionData = await sessionResponse.json();

  const formData = await req.formData();
  const file = formData.get("file") as File | null;
  const clientId = formData.get("clientId");

  if (!file || !clientId || !sessionData.id) {
    return NextResponse.json({ error: "Missing fields" }, { status: 400 });
  }

  // Resolved before the upload rather than after it: an account with no
  // consultant profile cannot own a call, and finding that out once the
  // analysis has run means the model was paid for a result that is then
  // thrown away.
  const consultantId = await sessionController.getConsultantId(sessionData);
  if (consultantId === null) {
    return NextResponse.json(
      { error: "Your account is not linked to a consultant profile." },
      { status: 403 },
    );
  }

  try {
    // Forward file to HowlX server
    const forwardFormData = new FormData();
    forwardFormData.append("file", file);

    let reportData;
    try {
      // Server-side, so this calls the API container directly; the
      // /backend/* rewrite only applies to requests from a browser.
      const axiosResponse = await axios.post(
        `${process.env.HOWLX_API_URL ?? "http://localhost:8000"}/upload`,
        forwardFormData,
      );

      reportData = axiosResponse.data;
    } catch (error: unknown) {
      const errText =
        error instanceof AxiosError
          ? error.response?.data || error.message
          : "Unknown error";
      console.error("Failed to upload to HowlX:", errText);
      return NextResponse.json(
        { error: "Upload to HowlX failed", details: errText },
        { status: 500 },
      );
    }

    // The API answers with an envelope — { id, name, date, type, duration,
    // rating, report, transcript } — and the analysis lives one level down in
    // `report`. This used to read every field off the envelope, so summary,
    // keyTopics, feedback, sentiment, riskWords, output and satisfaction were
    // all undefined and calls saved through this route landed hollow.
    const envelope = reportData;
    const report = envelope.report ?? {};

    const parsedInput = {
      name: envelope.name ?? "Recording",
      satisfaction: report.satisfaction ?? undefined,
      // `duration` is "HH:MM:SS"; parseInt read it as the hours field and
      // returned 0 for anything under an hour.
      duration: parseDurationToSeconds(envelope.duration),
      summary: report.summary ?? undefined,
      // The envelope carries the recording's own date, read from the audio
      // container tags; this discarded it and filed every call under the
      // moment it was uploaded, so a recording analysed a week late landed in
      // the wrong reporting period.
      date: parseCallDate(envelope.date) ?? new Date(),
      main_ideas: report.keyTopics ?? [],
      type: envelope.type ?? "recording",
      consultant_id: consultantId,
      client_id: parseInt(String(clientId), 10),
      feedback: report.feedback ?? undefined,
      sentiment_analysis: report.sentiment ?? undefined,
      risk_words: report.riskWords ?? [],
      output: report.output ?? undefined,
      diarized_transcript: envelope.transcript ?? undefined,
    };

    const validation = callSchema.safeParse(parsedInput);

    if (!validation.success) {
      console.error("Validation error:", validation.error);
      return NextResponse.json(
        { error: "Invalid data", details: validation.error },
        { status: 400 },
      );
    }

    const finalData = validation.data;

    const savedCall = await callsController.createCall(finalData);

    return NextResponse.json(savedCall, { status: 200 });
  } catch (err) {
    console.error("Upload failed:", err);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 },
    );
  }
}
