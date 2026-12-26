# External MCP clients

Use Streamable HTTP at https://twiggy-genie-api-snaw.onrender.com/mcp with the [sandbox token instructions](../README.md#evaluation-identity-and-mcp). The examples below use a local server. Replace the origin for remote use. Verify the client supports a private custom Authorization header. See the [tools](MCP_TOOLS.md).

## Connection and safety

Use a **fresh sandbox user per test thread**. The API accepts a per-user Authorization bearer header on every Streamable HTTP POST. No session ID, API key in a URL, logged token or shared service identity is needed. The existing evaluation endpoint issues a 24-hour token. Preserve its original response in memory only. A new call creates a different user, so keep the same token for the entire thread. For high-value testing change the fixture budget to 5000.

From the repository root, make sure your local listener is running this build. For a fresh start run `pnpm deploy:build` (a local build), then set `$env:NODE_ENV="production"` and run `pnpm deploy:start`. In a second PowerShell session run the following without printing the result.

```powershell
$fixture = Invoke-RestMethod -Method Post -Uri 'http://127.0.0.1:4000/api/eval/token' -ContentType 'application/json' -Body '{"diet":"veg","allergens":["peanut"],"city":"Hyderabad","budget":300}'
$env:TWIGGY_EVAL_TOKEN = $fixture.token
Remove-Variable fixture
```

Never paste the token into a chat, a command argument, a screenshot or a tracked configuration. Keep manual approval enabled for all writes. A client with permission to execute arbitrary tools can exercise all rights of the sandbox user. The server validates confirmation secrets, ownership, expiry, stage, catalogue and cart state. MCP itself supplies no independent proof that a human read the preview. Require a user decision at the host before each placement. Keep confirmation values in private tool state where supported. Avoid sharing traces of previews or challenges.

### VS Code and GitHub Copilot

Use a trusted local workspace. Merge the following entry into the personal Copilot configuration at `~/.copilot/mcp-config.json` or the configured COPILOT_HOME. With VS Code fully closed, start it with `code .` from the session above. A running editor can retain an old environment. In a Copilot harness chat, use **Chat: Open Customizations → MCP Servers** to check the connection and tool approvals. Verify all ten names, then try view_cart and search_restaurants. Confirm that the cart remains empty.

```json
{
  "mcpServers": {
    "twiggy-local": {
      "type": "http",
      "url": "http://127.0.0.1:4000/mcp",
      "headers": { "Authorization": "Bearer ${TWIGGY_EVAL_TOKEN}" }
    }
  }
}
```

If your installed VS Code uses the older editor configuration, use **MCP: Open User Configuration**, put the same server under `servers` and use `Bearer ${env:TWIGGY_EVAL_TOKEN}`. Restart that MCP server from **MCP: List Servers**. Use only one configuration. Check the [VS Code configuration reference](https://code.visualstudio.com/docs/agents/reference/mcp-configuration) for the harness distinction. Close the launched client and remove the temporary environment value with `Remove-Item Env:TWIGGY_EVAL_TOKEN` after testing. Do not run unrelated or untrusted extensions or terminals with this temporary environment.

### MCP Inspector

Use the [official Inspector](https://github.com/modelcontextprotocol/inspector) with `npx @modelcontextprotocol/inspector@2.20.0` on the developer machine. Keep the Inspector's own local access protection enabled. Select Streamable HTTP, use the local URL above and the proxy transport if prompted. Put the authorization value in a private header field, never in the URL. When a manual header is required, transfer it using a private credential manager or a temporary clipboard with history and sync disabled. Clear it immediately. Select Connect, list tools and invoke view_cart with an empty object. The default local server accepts non-browser requests without Origin and its configured frontend origin. A rejected direct browser origin needs the Inspector proxy. Do not loosen the origin policy.

### Claude Desktop or Claude remote connector

Remote connections originate in Anthropic infrastructure even from Desktop. Localhost cannot work for this connector. Use **Settings → Connectors → Add custom connector** in a personal account, enter `https://twiggy-genie-api-snaw.onrender.com/mcp` on normal HTTPS and select **API key → Send as → Authorization: Bearer** where offered. Supply only the raw sandbox token issued by that same host in the private credential field. Never configure a shared workspace connector with one user's token. Remove the connector when finished. OAuth-only clients cannot use this bearer-only service directly. See [Anthropic's remote connector guide](https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp).

### ChatGPT custom MCP

Use **Plugins → Add custom MCP server** or **Settings → Apps → Create** in an eligible workspace. The connection needs the approved HTTPS endpoint or a supported Secure MCP Tunnel. Neither was provisioned here. Choose user-specific OAuth once implemented, sign in, scan tools and review permissions. Do not select no authentication. I found no documented generic per-user static bearer setup for this native authenticated flow. A remote API integration that can attach its own authorization header is a separate client. See [OpenAI connection instructions](https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt) and [authentication requirements](https://developers.openai.com/plugins/build/auth).

## Verification

Run `pnpm test:mcp` against a configured development database or follow the [public smoke procedure](DEPLOYMENT.md#public-mcp-smoke-test). Use simulated orders only. A client refusal alone does not verify backend enforcement.
