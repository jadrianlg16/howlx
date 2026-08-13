import { NextResponse } from "next/server";
import SessionController from "@/app/controllers/sessionController";
import CallsController from "@/app/controllers/callController";
import { callSchema } from "@/app/utils/schemas/callSchema";
import https from 'https';
import axios, { AxiosError } from "axios";

/**
 * "HH:MM:SS" (as emitted by the analysis API) to whole seconds.
 * Returns 0 for "N/A" or anything unparseable, which is what `calls.duration`
 * already means for a recording of unknown length.
 */
function parseDurationToSeconds(value: unknown): number {
  if (typeof value !== "string") return 0;
  const parts = value.split(":").map((p) => Number.parseInt(p, 10));
  if (parts.length !== 3 || parts.some(Number.isNaN)) return 0;
  const [hours, minutes, seconds] = parts as [number, number, number];
  return hours * 3600 + minutes * 60 + seconds;
}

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
//   const userId = formData.get("userId");

  if (!file || !clientId || !sessionData.id) {
    return NextResponse.json({ error: "Missing fields" }, { status: 400 });
  }

  console.log("Received file:", file.name);
  console.log("Client ID:", clientId);
  console.log("Session Data:", sessionData);
  try {
    // Forward file to HowlX server
    const forwardFormData = new FormData();
    forwardFormData.append("file", file);
    
    const httpsAgent = new https.Agent({
        rejectUnauthorized: false,
      });
      
    let reportData;
    try {
      // Server-side, so this needs an absolute URL — the /ai/* rewrite only
      // applies to requests coming through the browser.
      const axiosResponse = await axios.post(
        `${process.env.HOWLX_API_URL ?? "http://localhost:8000"}/upload`,
        forwardFormData,
        // {
        //   httpsAgent,
        // }
      );
    
      reportData = axiosResponse.data;
    } catch (error: unknown) {
      const errText = error instanceof AxiosError ? error.response?.data || error.message : 'Unknown error';
      console.error("Failed to upload to HowlX:", errText);
      return NextResponse.json({ error: "Upload to HowlX failed", details: errText }, { status: 500 });
    }

    // The API answers with an envelope — { id, name, date, type, duration,
    // rating, report, transcript } — and the analysis lives one level down in
    // `report`. This used to read every field off the envelope, so summary,
    // keyTopics, feedback, sentiment, riskWords, output and satisfaction were
    // all undefined and calls saved through this route landed hollow.
    const envelope = reportData;
    const report = envelope.report ?? {};
    const consultantId = await sessionController.getConsultantId(sessionData);

    const parsedInput = {
      name: envelope.name ?? "Recording",
      satisfaction: report.satisfaction ?? undefined,
      // `duration` is "HH:MM:SS"; parseInt read it as the hours field and
      // returned 0 for anything under an hour.
      duration: parseDurationToSeconds(envelope.duration),
      summary: report.summary ?? undefined,
      date: new Date(),
      main_ideas: report.keyTopics ?? [],
      type: envelope.type ?? "recording",
      consultant_id: parseInt(String(consultantId), 10),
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
      return NextResponse.json({ error: "Invalid data", details: validation.error }, { status: 400 });
    }

    const finalData = validation.data;

    const savedCall = await callsController.createCall(finalData);
    console.log("Call saved successfully:", savedCall);

    return NextResponse.json(savedCall, { status: 200 });
  } catch (err) {
    console.error("Upload failed:", err);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
