// @vitest-environment node
import { expect, it } from "vitest";
import { extractEmailsFromHtml } from "@/lib/outreach/scraper";

it("reads the public organization email when the visible link is protected", () => {
  const html = `<script type="application/ld+json" class="rank-math-schema">
 {"@context":"https://schema.org","@graph":[{"@type":"Organization","email":"cs@bestway-midway.com"}]}
 </script><a href="/cdn-cgi/l/email-protection#abc">[email protected]</a>`;
  expect(extractEmailsFromHtml(html)).toEqual(["cs@bestway-midway.com"]);
});
it("ignores malformed blocks and arbitrary scripts, and deduplicates contact addresses", () => {
  const html = `<script type="application/ld+json">{broken}</script>
 <script>const config={"email":"ignore@other.test"}</script>
 <script type='application/ld+json'>[{"contactPoint":{"email":["bad%","mailto:CS@carrier.test","sales@carrier.test"]},"description":"ignore@other.test"}]</script>
 <a href="mailto:cs@carrier.test">Contact</a>`;
  expect(extractEmailsFromHtml(html).sort()).toEqual(["cs@carrier.test", "sales@carrier.test"]);
});
