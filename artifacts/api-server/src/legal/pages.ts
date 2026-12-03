/**
 * Liv's public privacy policy and support pages, served at /privacy and
 * /support on the app's published address. Apple asks for both links.
 * Written from what the code actually collects; update this file whenever
 * that changes. Not legal advice: have a lawyer review before a public launch.
 */

export const CONTACT_EMAIL = "oliviambowser@gmail.com";
export const EFFECTIVE_DATE = "December 2, 2026";

const page = (title: string, body: string) => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<style>
  :root { --plum: #5B2D56; --lavender: #EDE6F3; --vanilla: #F8F4EC; --charcoal: #2E2B2B; --taupe: #C8B9A5; --muted: #6B6461; }
  * { box-sizing: border-box; }
  body { margin: 0; background: var(--vanilla); color: var(--charcoal); font: 16px/1.65 Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; }
  header { background: var(--plum); color: var(--vanilla); padding: 28px 20px; }
  header .inner, main { max-width: 720px; margin: 0 auto; }
  .wordmark { font-weight: 800; font-size: 26px; letter-spacing: -0.5px; }
  .tagline { opacity: 0.8; font-size: 14px; }
  main { padding: 28px 20px 60px; }
  h1 { font-size: 30px; line-height: 1.2; letter-spacing: -0.6px; margin: 0 0 6px; }
  h2 { font-size: 19px; margin: 32px 0 8px; color: var(--plum); }
  .meta { color: var(--muted); font-size: 14px; margin-bottom: 20px; }
  .summary { background: var(--lavender); border-radius: 16px; padding: 16px 20px; }
  .summary ul { margin: 8px 0 0; padding-left: 20px; }
  ul { padding-left: 22px; }
  li { margin: 4px 0; }
  a { color: var(--plum); }
  footer { border-top: 1px solid var(--taupe); margin-top: 40px; padding-top: 16px; color: var(--muted); font-size: 14px; }
</style>
</head>
<body>
<header><div class="inner"><div class="wordmark">liv.</div><div class="tagline">Live well. Choose better.</div></div></header>
<main>
${body}
<footer>Questions? Email <a href="mailto:${CONTACT_EMAIL}">${CONTACT_EMAIL}</a>. <a href="/privacy">Privacy policy</a> · <a href="/support">Support</a></footer>
</main>
</body>
</html>`;

export const privacyPage = page("Liv Privacy Policy", `
<h1>Privacy Policy</h1>
<div class="meta">Effective ${EFFECTIVE_DATE}</div>

<div class="summary"><strong>The short version</strong>
<ul>
  <li>Liv doesn’t sell your information, show ads, or use tracking or advertising tools.</li>
  <li>Your preferences and Liv Score settings stay on your phone.</li>
  <li>You can use Liv without an account. Only Liv Community needs one, and it asks for a username, not your name or email.</li>
  <li>You can delete your Community account and everything you posted from inside the app.</li>
</ul></div>

<h2>Who we are</h2>
<p>Liv is a product research app operated by Liv Bowser in the United States. In this policy, “Liv,” “we,” and “us” mean the Liv app and its operator. You can reach us at <a href="mailto:${CONTACT_EMAIL}">${CONTACT_EMAIL}</a>.</p>

<h2>Information that stays on your phone</h2>
<p>These are stored only on your device and are never sent to Liv’s servers:</p>
<ul>
  <li>Your preferences, including the ingredients you choose to avoid for your Liv Score</li>
  <li>Products you save, compare, or viewed recently</li>
</ul>
<p>Deleting the app deletes this information.</p>

<h2>Information sent to Liv’s servers</h2>
<ul>
  <li><strong>Searches and barcode scans.</strong> What you search for or scan is sent to Liv to find the product. When Liv can’t find a product, the search words may be saved, without anything identifying you, so Liv can add that product later.</li>
  <li><strong>Questions to Ask Liv.</strong> Your question is sent to Liv’s server and to our AI provider to write the answer. Liv does not save the text of your questions. We keep only usage counts, such as how long an answer took and what it cost.</li>
  <li><strong>Package photos.</strong> If you photograph a package so Liv can identify it, the photo is sent to our AI provider for that purpose. Liv does not save the photo.</li>
  <li><strong>An anonymous app ID.</strong> The app creates a random ID when installed. It isn’t linked to your name, email, or phone, and it’s used only to apply fair daily limits on new product research and to count product requests once per person.</li>
  <li><strong>Technical logs.</strong> Our servers record basic request information, such as which page was requested and whether it worked, to keep the service running. These logs don’t record your IP address. Our hosting provider may process your IP address briefly to deliver and protect the service.</li>
</ul>

<h2>Liv Community</h2>
<p>If you join Liv Community, we store:</p>
<ul>
  <li>The username you choose, and any brand ties you disclose (shown on your posts)</li>
  <li>That you confirmed you’re 18 or older and agreed to the community rules</li>
  <li>Your posts, comments, Helpful votes, the reports you make, and the people you block</li>
</ul>
<p>Posts and comments are public to anyone using Liv, along with your username. Please don’t share personal details such as your full name, email, phone number, or address. Your Community account is tied to a private key stored securely on your phone; if you delete the app, you can’t sign back in to that account.</p>
<p>Moderators may review, hide, or remove content that breaks the community rules, and may suspend accounts that repeatedly do so.</p>

<h2>Who we share information with</h2>
<p>We don’t sell or rent your information, and we don’t share it for advertising. We use these service providers to run Liv:</p>
<ul>
  <li><strong>OpenAI,</strong> which processes Ask Liv questions, package photos, and product research to generate answers, under its API terms</li>
  <li><strong>Replit,</strong> which hosts Liv’s servers and database</li>
</ul>
<p>Product images in the app may load directly from public sources such as Open Beauty Facts and the U.S. National Library of Medicine’s DailyMed. Those sites can see that your device requested the image, as with any website.</p>
<p>We may disclose information if required by law or to protect the safety of Liv’s users.</p>

<h2>How long we keep information</h2>
<ul>
  <li>Community accounts and content: until you delete them, or we remove them for breaking the rules</li>
  <li>Daily usage counts tied to the anonymous app ID: kept for operating limits and removed when no longer needed</li>
  <li>Product requests and AI usage counts: kept to improve the catalog and manage costs, without identifying you</li>
</ul>

<h2>Your choices</h2>
<ul>
  <li><strong>Delete your Community account:</strong> in the app, go to Community, then Account, then “Delete my community account.” This removes your username and all your posts, comments, and Helpful votes.</li>
  <li><strong>Delete on-device information:</strong> delete the app.</li>
  <li><strong>Ask about your information:</strong> email <a href="mailto:${CONTACT_EMAIL}">${CONTACT_EMAIL}</a>. Depending on where you live, you may have rights to access, correct, or delete your information, and we’ll respond within 30 days.</li>
</ul>

<h2>Children</h2>
<p>Liv is not directed to children under 13, and Liv Community is for people 18 and older. If you believe a child has given us information, contact us and we’ll delete it.</p>

<h2>Security</h2>
<p>Liv uses encrypted connections, stores only a protected form of Community account keys, and limits what we collect in the first place. No system is perfectly secure, so please avoid sharing sensitive personal details in Community posts.</p>

<h2>Health information</h2>
<p>Liv provides product information, not medical advice. Your ingredient preferences stay on your phone. Please don’t post health details in Community that you wouldn’t want to be public.</p>

<h2>Changes to this policy</h2>
<p>If we change this policy, we’ll update the effective date above, and for significant changes we’ll let you know in the app.</p>
`);

export const supportPage = page("Liv Support", `
<h1>Support</h1>
<div class="meta">We usually reply within two business days.</div>
<p>Questions, feedback, or something not working? Email <a href="mailto:${CONTACT_EMAIL}">${CONTACT_EMAIL}</a>.</p>

<h2>Common questions</h2>
<p><strong>What is the Liv Score?</strong><br>A 0 to 100 score based on a product’s published ingredient list and the ingredients you choose to avoid. Set your preferences under Profile, then “Your Liv Score.” It reflects your preferences and Liv’s standard, not a safety rating.</p>
<p><strong>Why does a product say “No score yet”?</strong><br>Liv doesn’t have a complete ingredient list for it yet, and Liv never guesses one.</p>
<p><strong>How do I report a post in Community?</strong><br>Open the post and tap Report. Three reports hide a post until a moderator reviews it.</p>
<p><strong>How do I delete my Community account?</strong><br>Community, then Account, then “Delete my community account.”</p>
<p><strong>Something looks wrong on a product.</strong><br>Email us the product name or barcode and what looks off, and we’ll check the source.</p>
`);
