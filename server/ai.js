// AI writing help, powered by Claude. One entry point, runAi(action, input), used by POST /api/ai.
// Every action returns structured JSON that is validated before it reaches the editor.

import Anthropic from '@anthropic-ai/sdk';
import { z } from 'zod';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import { config } from './config.js';
import { TOKENS } from '../shared/personalize.js';
import { uid } from '../shared/templates.js';

const MODEL = 'claude-opus-5-5';

const TAGS = TOKENS.filter((t) => t.key !== 'unsubscribe_url')
  .map((t) => `{{${t.key}}} - ${t.label}`)
  .join('\n');

const SYSTEM = `You help the owner of a local home-service business (HVAC, plumbing, electrical, cleaning, landscaping and similar trades) write marketing emails to their existing customers. Your output is loaded straight into their email editor, so it has to be ready to send.

Voice: a friendly local business owner writing to a neighbor. Plain words, short sentences, concrete and useful. Avoid hype, all caps, stacked exclamation marks and phrases like "Act now" or "Limited time only": they make a small business sound like spam and hurt deliverability.

Personalization: the email tool replaces merge tags for each customer. These are the only tags that exist:
${TAGS}
Write a customer tag with a fallback after a pipe, like {{first_name|there}} or {{equipment|system}}, because many customer records are missing fields and the fallback is what those customers see. Read the sentence back with the fallback in place to make sure it still sounds natural. Business tags such as {{company_name}} and {{company_phone}} need no fallback.

Facts: use only the prices, discounts, dates, guarantees and service details given in the request or the business details. The owner has to honor whatever the email promises, so when no offer is given, write a good email without one instead of inventing a discount.

Links: the main call to action links to {{booking_url}}. A request for a review links to {{review_url}}.`;

const strings = (...keys) => Object.fromEntries(keys.map((k) => [k, z.string()]));

const SubjectsSchema = z.object({
  options: z.array(z.object(strings('subject', 'preview_text', 'angle'))),
});

const EmailSchema = z.object({
  subject: z.string(),
  preview_text: z.string(),
  blocks: z.array(
    z.object({
      type: z.enum(['heading', 'text', 'button', 'coupon', 'review', 'divider']),
      ...strings('text', 'label', 'url', 'title', 'code', 'note'),
    })
  ),
});

const TextSchema = z.object({ text: z.string() });
const HtmlSchema = z.object({ html: z.string() });

const ACTIONS = {
  subjects: {
    schema: SubjectsSchema,
    effort: 'low',
    prompt: (i) => `Suggest ${Math.min(Number(i.count) || 5, 8)} subject lines for the email below, each with a matching preview text (the grey line inboxes show after the subject).

Keep subjects under about 50 characters so they are not cut off on phones. The preview text should add something the subject does not say. Make the options genuinely different from each other (for example: a direct reminder, a question, a benefit, a personal note, an offer if the email has one), and name each one's approach in a few words in "angle".

Campaign name: ${i.name || '(none)'}
Audience: ${i.audience || 'all customers'}
Current subject: ${i.subject || '(none yet)'}

Email content:
${i.email_text || '(no content yet: go by the campaign name)'}`,
  },

  email: {
    schema: EmailSchema,
    effort: 'medium',
    prompt: (i) => `Write a complete marketing email for this request from the business owner:

${i.prompt}

Business details:
${i.business || '(none given)'}
Audience: ${i.audience || 'all customers'}

Return a subject, a preview text, and the email body as an ordered list of blocks. The editor already adds the logo header and the footer with the address and unsubscribe link, so leave those out. Every block has all of these fields; fill the ones its type uses and leave the others as empty strings:
- heading: "text" is a short headline. Use one near the top.
- text: "text" is a paragraph or two. It supports **bold**, [link text](url) and line breaks; a blank line starts a new paragraph.
- button: "label" is the button text, "url" is where it goes. One primary button is usually right.
- coupon: an offer box. "label" is a small line above it (like "Customer exclusive"), "title" is the offer itself, "code" is a promo code or empty, "note" is the fine print. Include one only when the request gives an offer.
- review: a row of five stars linking to the review page. "text" is the question above the stars, "url" is {{review_url}}.
- divider: a thin line between sections. All fields empty.

Most good emails here are 4 to 7 blocks: a headline, one or two short text blocks, the offer if there is one, a button, and perhaps a closing line.`,
  },

  rewrite: {
    schema: TextSchema,
    effort: 'low',
    prompt: (i) => `Rewrite this ${i.kind === 'heading' ? 'email headline' : 'section of an email'} for the business owner.

What they want changed: ${i.instruction}

Keep every merge tag (the {{...}} parts) working, keep the facts the same, and keep the same formatting conventions (**bold**, [link text](url), line breaks). Return only the rewritten text in "text".

Original:
${i.text}`,
  },

  html: {
    schema: HtmlSchema,
    effort: 'medium',
    prompt: (i) => `Write an HTML snippet for one section of a marketing email:

${i.description}

It is inserted into a 600px-wide white email column, so write a fragment (no <html>, <head> or <body>), at most 536px wide. Email clients are far stricter than browsers: use tables for layout, put all styling in inline style attributes, use web-safe font stacks, and avoid <style> blocks, scripts, forms, external CSS, CSS grid/flexbox and background images. Give images explicit width and alt text, and only use image URLs the request provides.
Brand color: ${i.brand_color || '#0f766e'}
Merge tags work inside the HTML, including in href attributes. Return the snippet in "html".`,
  },
};

const fail = (status, message) => Object.assign(new Error(message), { status });

let client = null;
function getClient() {
  if (!config.ai?.enabled) {
    throw fail(400, 'AI writing is not connected yet. Add a Claude API key (ANTHROPIC_API_KEY) to turn it on. See DEPLOY.md.');
  }
  // With no explicit key the SDK resolves credentials from the environment (Node only)
  client ??= new Anthropic(config.ai.apiKey ? { apiKey: config.ai.apiKey } : {});
  return client;
}

// Turn the model's uniform block objects into the editor's block shapes
function toEditorBlocks(blocks) {
  const out = [{ type: 'header', show_phone: true }];
  for (const b of blocks) {
    if (b.type === 'heading' && b.text) out.push({ type: 'heading', text: b.text, align: 'left' });
    else if (b.type === 'text' && b.text) out.push({ type: 'text', text: b.text, align: 'left' });
    else if (b.type === 'button' && b.label) out.push({ type: 'button', label: b.label, url: b.url || '{{booking_url}}', align: 'center' });
    else if (b.type === 'coupon' && b.title) out.push({ type: 'coupon', eyebrow: b.label || 'Special offer', title: b.title, code: b.code, note: b.note });
    else if (b.type === 'review') out.push({ type: 'review', prompt: b.text || 'How did we do?', url: b.url || '{{review_url}}' });
    else if (b.type === 'divider') out.push({ type: 'divider' });
  }
  return out.map((b) => ({ id: uid(), ...b }));
}

export async function runAi(action, input = {}) {
  const spec = ACTIONS[action];
  if (!spec) throw fail(400, 'Unknown AI action');
  const required = { email: 'prompt', rewrite: 'text', html: 'description' }[action];
  if (required && !String(input[required] || '').trim()) throw fail(400, 'Tell the AI what you want first.');

  let response;
  try {
    response = await getClient().beta.messages.create({
      model: MODEL,
      max_tokens: 16000,
      // If a request is declined by a safety classifier, retry it on the model Anthropic recommends
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      output_config: { effort: spec.effort, format: zodOutputFormat(spec.schema) },
      system: SYSTEM,
      messages: [{ role: 'user', content: spec.prompt(input) }],
    });
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError) throw fail(400, 'The Claude API key was rejected. Check ANTHROPIC_API_KEY.');
    if (e instanceof Anthropic.RateLimitError) throw fail(429, 'The AI is busy right now. Try again in a moment.');
    if (e instanceof Anthropic.APIConnectionError) throw fail(502, 'Could not reach the AI service. Try again.');
    if (e instanceof Anthropic.APIError) throw fail(502, `The AI service returned an error (${e.status}): ${e.message}`);
    throw e;
  }

  if (response.stop_reason === 'refusal') throw fail(422, 'The AI declined this request. Try rephrasing it.');
  if (response.stop_reason === 'max_tokens') throw fail(502, 'The AI response was cut off. Try a shorter request.');

  const text = response.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
  let data;
  try {
    data = spec.schema.parse(JSON.parse(text));
  } catch {
    throw fail(502, 'The AI returned something unexpected. Try again.');
  }
  if (action === 'email') return { subject: data.subject, preview_text: data.preview_text, blocks: toEditorBlocks(data.blocks) };
  return data;
}
