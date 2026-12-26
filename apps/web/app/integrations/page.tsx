import Link from "next/link";
import { ArrowLeft, ArrowUpRight, ShieldCheck, Plug } from "lucide-react";
import { Brand } from "../common";
import { Snippet } from "./snippet";
import styles from "./page.module.css";

export const metadata = { title: "MCP integrations · Twiggy Genie" };
const host = "https://twiggy-genie-api-snaw.onrender.com";
const endpoint = host + "/mcp";
const tokenUrl = host + "/api/eval/token";
const example = `$profile = @{
  diet = "veg"
  allergens = @("peanut")
  city = "Bengaluru"
  budget = 500
} | ConvertTo-Json

$evaluation = Invoke-RestMethod -Method Post -Uri "${tokenUrl}" -ContentType "application/json" -Body $profile`;
const tools = [
  [
    "search_restaurants",
    "Find open restaurants and eligible dishes by cuisine, price, rating or delivery time.",
  ],
  [
    "get_menu",
    "Check a restaurant’s menu, dietary labels, allergens and prices.",
  ],
  ["add_to_cart", "Add an eligible dish or increase its quantity."],
  ["view_cart", "Review quantities, the total and current restrictions."],
  ["preview_order", "Review the cart and get a short-lived confirmation ID."],
  [
    "place_order",
    "Submit the approved preview with its valid confirmation ID.",
  ],
  ["track_order", "Check the current status of your order."],
  ["cancel_order", "Cancel your order while it’s still eligible."],
] as const;

export default function Integrations() {
  return (
    <main className={styles.page}>
      <header className="sitebar wrap">
        <Brand href="/" />
        <Link href="/" className="row">
          <ArrowLeft size={17} /> Back home
        </Link>
      </header>
      <div className={styles.content}>
        <div className={styles.hero}>
          <span className="kicker">
            <Plug size={17} /> Model Context Protocol
          </span>
          <h1>
            Connect <em>Twiggy</em> to your assistant
          </h1>
          <p>
            Explore menus, build a cart and track a simulated order from Claude
            or another MCP client. No payments or real deliveries.
          </p>
        </div>
        <Snippet label="Streamable HTTP endpoint" value={endpoint} />
        <aside>
          <ShieldCheck size={22} />
          <p>
            <strong>Use a personal bearer token.</strong> Anyone with it can act
            on that account. Keep it in your client’s private credential
            settings. Never paste it into a chat, public URL or shared
            connector.
          </p>
        </aside>
        <section>
          <h2>Set up your client</h2>
          <div className={styles.clients}>
            <article>
              <h3>Claude</h3>
              <ol>
                <li>
                  In Connectors, choose <b>Add</b>, then{" "}
                  <b>Add custom connector</b>.
                </li>
                <li>Paste the endpoint above, continue and name it Twiggy.</li>
                <li>
                  Choose <b>API key</b> and send as <b>Authorization: Bearer</b>
                  . Enter only your user-specific token. Claude adds the prefix.
                </li>
                <li>Add the connector and enable it in your conversation.</li>
              </ol>
              <a href="https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp">
                Claude’s setup guide <ArrowUpRight size={16} />
              </a>
            </article>
            <article>
              <h3>Other MCP clients</h3>
              <p>
                Choose a remote server with Streamable HTTP. Paste the endpoint
                and configure a private HTTP header. Replace the placeholder
                locally.
              </p>
              <Snippet
                label="Header template"
                value="Authorization: Bearer <YOUR_TWIGGY_TOKEN>"
              />
              <p>
                If your client only supports OAuth, use a client with bearer
                header support instead. Connect and list tools to check access.
              </p>
            </article>
          </div>
        </section>
        <section id="evaluation">
          <h2>Try an isolated account</h2>
          <p>
            Each POST creates a fresh evaluation user with a separate cart and
            order history. Use veg, jain, eggetarian or nonveg for diet. The
            budget is in rupees.
          </p>
          <Snippet label="Evaluation token URL" value={tokenUrl} />
          <Snippet label="PowerShell request" value={example} />
          <p>
            The response contains a single <code>token</code> field. The example
            keeps it in <code>$evaluation.token</code> without printing it. Use
            that value only in your client’s secure token field. The site never
            reads it.
          </p>
        </section>
        <section>
          <h2>Eight core tools</h2>
          <dl>
            {tools.map(([name, purpose]) => (
              <div key={name}>
                <dt>
                  <code>{name}</code>
                </dt>
                <dd>{purpose}</dd>
              </div>
            ))}
          </dl>
          <aside>
            <ShieldCheck size={22} />
            <p>
              Review each preview and give explicit approval before placement.
              Orders above ₹2,000 require a second preview and separate
              approval. A changed cart needs a fresh preview.
            </p>
          </aside>
        </section>
      </div>
    </main>
  );
}
