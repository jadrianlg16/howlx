#!/usr/bin/env node
/**
 * HowlX as an MCP server.
 *
 * Exposes a person's calls, their notes and grounded search to an AI assistant
 * — Claude Desktop, Claude Code, or anything else that speaks MCP over stdio.
 *
 * It holds no authorization logic of its own, on purpose. Every call goes to
 * `POST /api/mcp` on the web app with the personal token in an Authorization
 * header; that endpoint resolves the token to a user and serves the request
 * through a tRPC caller carrying their session, so the consultant/supervisor/
 * administrator rules that govern the UI govern this too, unchanged. A second
 * implementation of an authorization rule is a second thing to get wrong.
 *
 * Configuration, both required, from the environment — nothing about the host
 * is baked in:
 *
 *   HOWLX_URL     e.g. http://localhost:5029
 *   HOWLX_TOKEN   a token minted in the app under Ver perfil
 *
 * Claude Desktop / Claude Code config:
 *
 *   {
 *     "mcpServers": {
 *       "howlx": {
 *         "command": "node",
 *         "args": ["<repo>/mcp/src/server.js"],
 *         "env": { "HOWLX_URL": "http://localhost:5029", "HOWLX_TOKEN": "hlx_..." }
 *       }
 *     }
 *   }
 */

import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";

const HOWLX_URL = (process.env.HOWLX_URL ?? "").replace(/\/+$/, "");
const HOWLX_TOKEN = process.env.HOWLX_TOKEN ?? "";

if (!HOWLX_URL || !HOWLX_TOKEN) {
  // stderr, not stdout: stdout is the MCP transport, and a stray line there
  // corrupts the protocol rather than producing a readable error.
  process.stderr.write(
    "howlx-mcp: set HOWLX_URL and HOWLX_TOKEN.\n" +
      "  HOWLX_URL   the app's origin, e.g. http://localhost:5029\n" +
      "  HOWLX_TOKEN a token from the app, under Ver perfil\n",
  );
  process.exit(1);
}

/** A model call behind search can legitimately take a while; a hung one should not. */
const REQUEST_TIMEOUT_MS = 180_000;

async function callBridge(tool, args) {
  const response = await fetch(`${HOWLX_URL}/api/mcp`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${HOWLX_TOKEN}`,
    },
    body: JSON.stringify({ tool, args }),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });

  const body = await response.json().catch(() => null);

  if (!response.ok) {
    const detail = body?.error;
    throw new Error(
      typeof detail === "string"
        ? detail
        : detail
          ? JSON.stringify(detail)
          : `HowlX returned ${response.status}`,
    );
  }

  return body?.result;
}

/**
 * The tool surface.
 *
 * Read-mostly by design. `add_note` is the one write, and it is the one the
 * assistant genuinely needs — the point of reading a call is usually to say
 * something about it. Nothing here can change a report, delete anything, or
 * touch settings; a long-lived token that could do those is a much larger
 * thing to lose.
 */
const TOOLS = [
  {
    name: "howlx_whoami",
    description:
      "Who this token belongs to and what they can see. Call this first when " +
      "unsure whether the connection works or what scope the answers have.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "howlx_list_calls",
    description:
      "The caller's recent saved calls, newest first: id, name, date, type and " +
      "duration. Use the id with howlx_get_call.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "howlx_get_call",
    description:
      "One call in full: the analysis report (summary, coaching feedback, key " +
      "topics, emotions, sentiment, risk words, agent rating 0-5, customer " +
      "satisfaction 0-10) and the diarized transcript with timings.",
    inputSchema: {
      type: "object",
      properties: {
        call_id: { type: "integer", description: "From howlx_list_calls" },
      },
      required: ["call_id"],
      additionalProperties: false,
    },
  },
  {
    name: "howlx_list_notes",
    description:
      "Notes people have written on a call. A note with anchor_seconds is " +
      "pinned to that moment of the recording; one without is about the call.",
    inputSchema: {
      type: "object",
      properties: { call_id: { type: "integer" } },
      required: ["call_id"],
      additionalProperties: false,
    },
  },
  {
    name: "howlx_add_note",
    description:
      "Write a note on a call, optionally pinned to a moment. It is attributed " +
      "to the token's owner and visible to anyone who can see the call, so " +
      "confirm with the user before writing one.",
    inputSchema: {
      type: "object",
      properties: {
        call_id: { type: "integer" },
        body: { type: "string", description: "The note. Up to 5000 characters." },
        anchor_seconds: {
          type: ["integer", "null"],
          description: "Offset into the recording, or null for a call-level note.",
        },
      },
      required: ["call_id", "body"],
      additionalProperties: false,
    },
  },
  {
    name: "howlx_search_calls",
    description:
      "Ask a question across selected calls and get an answer grounded in the " +
      "transcripts, with the excerpts it used. Prefer this over reading whole " +
      "transcripts when the question spans several calls.",
    inputSchema: {
      type: "object",
      properties: {
        question: { type: "string" },
        call_ids: {
          type: "array",
          items: { type: "integer" },
          minItems: 1,
          maxItems: 20,
        },
      },
      required: ["question", "call_ids"],
      additionalProperties: false,
    },
  },
];

/** MCP tool name to bridge operation. */
const BRIDGE_OPERATION = {
  howlx_whoami: "whoami",
  howlx_list_calls: "list_calls",
  howlx_get_call: "get_call",
  howlx_list_notes: "list_notes",
  howlx_add_note: "add_note",
  howlx_search_calls: "search_calls",
};

const server = new Server(
  { name: "howlx", version: "1.0.0" },
  { capabilities: { tools: {} } },
);

server.setRequestHandler(ListToolsRequestSchema, () => ({ tools: TOOLS }));

server.setRequestHandler(CallToolRequestSchema, async (request) => {
  const operation = BRIDGE_OPERATION[request.params.name];
  if (!operation) {
    return {
      isError: true,
      content: [{ type: "text", text: `Unknown tool: ${request.params.name}` }],
    };
  }

  try {
    const result = await callBridge(operation, request.params.arguments ?? {});
    return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
  } catch (error) {
    // isError rather than a thrown exception: the assistant should read what
    // went wrong — "you do not have access to that consultant's data" is an
    // answer — instead of seeing the connection fail.
    return {
      isError: true,
      content: [{ type: "text", text: error instanceof Error ? error.message : String(error) }],
    };
  }
});

await server.connect(new StdioServerTransport());
process.stderr.write(`howlx-mcp: connected to ${HOWLX_URL}\n`);
