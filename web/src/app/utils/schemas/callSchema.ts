import { z } from "zod";

export const emotionsSchema = z.object({
    call_id: z.number(),
    emotion_id: z.number(),
});

export const transcriptEntrySchema = z.object({
    speaker: z.string(),
    text: z.string(),
    // The API emits `start`/`end` in seconds. z.object() strips keys it does
    // not declare, so both were dropped on the way to the database and every
    // call saved through the app lost its timings. `timestamp` was never
    // emitted by anything; kept optional so older payloads still validate.
    start: z.number().optional(),
    end: z.number().optional(),
    timestamp: z.number().optional(),
});

export const callSchema = z.object({
    name: z.string().optional(),
    context: z.string().optional(),
    satisfaction: z.number().optional(),
    duration: z.number(),
    summary: z.string().optional(),
    date: z.date(),
    transcript: z.string().optional(),
    main_ideas: z.array(z.string()),
    type: z.string().optional(),
    consultant_id: z.number(),
    client_id: z.number(),
    feedback: z.string().optional(),
    sentiment_analysis: z.string().optional(),
    risk_words: z.array(z.string()),
    output: z.string().optional(),
    // Model-detected emotions. The report has always rendered these and the
    // schema has always had somewhere to put them (`emotions` +
    // `call_emotions`), but no write path ever sent them.
    emotions: z.array(z.string()).optional(),
    diarized_transcript: z.array(transcriptEntrySchema).optional(),
});