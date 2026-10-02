# HowlX MCP server

Exposes a person's calls, their notes and grounded search to any AI assistant
that speaks the Model Context Protocol (MCP).

## Why it talks to the web app, not to the API

The Python service has no identity. Its CORS list is empty and its only gate
is an optional admin token on the settings and rubric endpoints; it was built
to be unreachable except through
the web app's `/backend/*` rewrite. Every real authorization rule in this
product — consultant, supervisor, administrator, who supervises whom — lives in
the tRPC layer and is resolved from a session.

So this server holds no authorization logic. It posts to `/api/mcp` with a
personal token; that endpoint resolves the token to a user and serves the
request through a tRPC caller carrying their session. The rules that govern the
UI govern this, unchanged. A second implementation of an authorization rule is
a second thing to get wrong.

## Setup

1. In the app, open **Ver perfil** and create a token under *Tokens de API*.
   It is shown once — only its SHA-256 is stored.

2. Install (Node.js 18 or later):

   ```bash
   cd mcp && npm ci
   ```

3. Add it to your assistant's MCP configuration:

   ```json
   {
     "mcpServers": {
       "howlx": {
         "command": "node",
         "args": ["<path-to-repo>/mcp/src/server.js"],
         "env": {
           "HOWLX_URL": "http://localhost:5029",
           "HOWLX_TOKEN": "hlx_..."
         }
       }
     }
   }
   ```

Both environment variables are required and neither has a default: nothing
about a particular host is baked in.

## Tools

| Tool | What it does |
|---|---|
| `howlx_whoami` | Who the token belongs to, and their role |
| `howlx_list_calls` | The caller's saved calls, newest first |
| `howlx_get_call` | One call's report and diarized transcript |
| `howlx_list_notes` | Notes written on a call |
| `howlx_add_note` | Write a note, optionally pinned to a moment |
| `howlx_search_calls` | Ask across selected calls; answers cite transcript excerpts |

Read-mostly by design. `add_note` is the only write, and nothing here can
change a report, delete anything or touch settings — a long-lived token that
could do those is a much larger thing to lose.

`/api/mcp` accepts a **named set of operations**, not a passthrough to the
tRPC router, so a token cannot reach the admin mutations that rename companies
and delete clients even though the caller may be an administrator.

## What a token can and cannot do

Verified against a token belonging to a consultant who owns no calls:

```text
200  whoami                        {"consultant_id":4,"role":"supervisor"}
200  list_calls                    []
403  get_call 4                    You do not have access to that consultant's data.
403  list_notes 4                  You do not have access to that consultant's data.
403  add_note 4                    You do not have access to that consultant's data.
403  search_calls [4]              You do not have access to that consultant's data.
401  (no token / garbage token)    Invalid or revoked API token.
400  company.editCompany           not one of the six operations
```

Revocation takes effect on the next request; there is no cache to wait out.

## Checks

```bash
npm run check    # parses src/server.js
npm audit
```

The server has no test suite of its own. Each tool is a thin call to
`/api/mcp`, and the rules it relies on live in the web app.
