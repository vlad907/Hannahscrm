import { merge } from './personalize.js';

export const esc = (s) =>
  String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";


export function addUtm(url, utm) {
  try {
    const u = new URL(url);
    for (const [k, v] of Object.entries(utm)) {
      if (v && !u.searchParams.has(k)) u.searchParams.set(k, v);
    }
    return u.toString();
  } catch {
    return url;
  }
}

export function utmFor(campaign) {
  if (!campaign.utm_enabled) return null;
  return {
    utm_source: campaign.utm_source,
    utm_medium: campaign.utm_medium,
    utm_campaign: campaign.utm_campaign,
    utm_content: campaign.utm_content,
  };
}

// Personalize -> add UTM -> wrap in click tracker
function makeHref(raw, ctx) {
  let url = merge(raw, ctx.vars).trim();
  if (!url) return '#';
  if (!/^https?:\/\//i.test(url)) {
    if (/^(mailto:|tel:|sms:|#)/i.test(url)) return url;
    if (/^[\w-]+(\.[\w-]+)+(\/.*)?$/.test(url)) url = 'https://' + url;
    else return url;
  }
  if (ctx.unsub && url === ctx.unsub) return url; // the unsubscribe link is never tagged or tracked
  if (ctx.utm) url = addUtm(url, ctx.utm);
  if (ctx.track && ctx.sendId && ctx.sign) {
    url = `${ctx.publicUrl}/t/c/${ctx.sendId}?u=${encodeURIComponent(url)}&s=${ctx.sign(url)}`;
  }
  return url;
}

// Text blocks support **bold**, [link text](https://url) and line breaks.
function inlineText(text, ctx) {
  const fmt = (s) =>
    merge(esc(s), ctx.vars, { escapeValues: esc })
      .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
      .replace(/\n/g, '<br>');
  const re = /\[([^\]]+)\]\(([^)\s]+)\)/g;
  const out = [];
  let last = 0;
  let m;
  const src = String(text ?? '');
  while ((m = re.exec(src))) {
    out.push(fmt(src.slice(last, m.index)));
    out.push(`<a href="${esc(makeHref(m[2], ctx))}" style="color:${ctx.color};text-decoration:underline">${fmt(m[1])}</a>`);
    last = re.lastIndex;
  }
  out.push(fmt(src.slice(last)));
  return out.join('');
}

// Raw HTML supplied by the user (an "HTML snippet" block or a whole pasted email).
// Merge tags still work, links still get UTM tags + click tracking, and scripts are removed
// (email clients drop them anyway, and they must never run in the in-app preview).
export function processHtml(html, ctx) {
  const unescape = (s) => s.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'");
  const cleaned = String(html ?? '')
    .replace(/<script\b[\s\S]*?<\/script\s*>/gi, '')
    .replace(/<script\b[^>]*>/gi, '')
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '');
  const linked = cleaned.replace(/(<a\b[^>]*?\shref\s*=\s*)(["'])([\s\S]*?)\2/gi, (_, pre, q, url) => `${pre}"${esc(makeHref(unescape(url), ctx))}"`);
  return merge(linked, ctx.vars, { escapeValues: esc });
}

const isFullDocument = (html) => /<body[\s>]/i.test(html || '') || /<html[\s>]/i.test(html || '');

const row = (inner, pad = '12px 32px') => `<tr><td style="padding:${pad}">${inner}</td></tr>`;

function renderBlock(b, ctx, s) {
  const align = ['left', 'center', 'right'].includes(b.align) ? b.align : 'left';
  const color = ctx.color;
  switch (b.type) {
    case 'header': {
      const logo = s.logo_url
        ? `<img src="${esc(s.logo_url)}" alt="${esc(s.company_name)}" style="max-height:48px;max-width:220px;display:inline-block;border:0">`
        : `<span style="font-family:${FONT};font-size:22px;font-weight:800;color:${color}">${esc(s.company_name || 'Your Company')}</span>`;
      const phone =
        b.show_phone !== false && s.company_phone
          ? `<a href="tel:${esc(s.company_phone.replace(/[^\d+]/g, ''))}" style="font-family:${FONT};color:#374151;text-decoration:none;font-size:14px;font-weight:600">&#128222; ${esc(s.company_phone)}</a>`
          : '';
      return `<tr><td style="border-top:6px solid ${color};padding:20px 32px;border-bottom:1px solid #f1f5f9"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="left" valign="middle">${logo}</td><td align="right" valign="middle">${phone}</td></tr></table></td></tr>`;
    }
    case 'heading':
      return row(`<h1 style="margin:0;font-family:${FONT};font-size:${b.size === 'small' ? 20 : 28}px;line-height:1.25;color:#0f172a;text-align:${align}">${inlineText(b.text, ctx)}</h1>`, '20px 32px 4px');
    case 'text':
      return row(`<div style="font-family:${FONT};font-size:16px;line-height:1.6;color:#334155;text-align:${align}">${inlineText(b.text, ctx)}</div>`);
    case 'button': {
      const bg = b.color || color;
      const btnAlign = b.align || 'center';
      return row(
        `<table role="presentation" cellpadding="0" cellspacing="0" align="${btnAlign}" style="margin:${btnAlign === 'center' ? '0 auto' : '0'}"><tr><td style="border-radius:8px;background:${bg}"><a href="${esc(makeHref(b.url, ctx))}" style="display:inline-block;padding:14px 28px;font-family:${FONT};font-size:16px;font-weight:700;color:#ffffff;text-decoration:none;border-radius:8px">${inlineText(b.label || 'Book now', ctx)}</a></td></tr></table>`,
        '16px 32px'
      );
    }
    case 'image': {
      if (!b.src) return '';
      const w = Math.min(Number(b.width) || 536, 536);
      const img = `<img src="${esc(b.src)}" alt="${esc(b.alt || '')}" width="${w}" style="display:block;width:100%;max-width:${w}px;height:auto;border:0;border-radius:10px;margin:0 auto">`;
      return row(b.url ? `<a href="${esc(makeHref(b.url, ctx))}">${img}</a>` : img);
    }
    case 'coupon':
      return row(
        `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:2px dashed ${color};border-radius:12px;background:#f8fafc"><tr><td align="center" style="padding:22px 16px;font-family:${FONT}">
          <div style="font-size:13px;letter-spacing:1.5px;font-weight:700;color:#64748b;text-transform:uppercase">${inlineText(b.eyebrow || 'Exclusive offer', ctx)}</div>
          <div style="font-size:26px;font-weight:800;color:#0f172a;margin:6px 0 10px">${inlineText(b.title || '', ctx)}</div>
          ${b.code ? `<div style="display:inline-block;font-family:Menlo,Consolas,monospace;font-size:18px;font-weight:700;letter-spacing:2px;color:${color};background:#fff;border:1px solid #e2e8f0;border-radius:6px;padding:8px 16px">${esc(b.code)}</div>` : ''}
          ${b.note ? `<div style="font-size:12px;color:#64748b;margin-top:10px">${inlineText(b.note, ctx)}</div>` : ''}
        </td></tr></table>`
      );
    case 'review': {
      const href = esc(makeHref(b.url || '{{review_url}}', ctx));
      const stars = Array.from({ length: 5 }, () => `<a href="${href}" style="text-decoration:none;font-size:34px;color:#f59e0b;padding:0 3px">&#9733;</a>`).join('');
      return row(`<div style="text-align:center;font-family:${FONT}"><div style="font-size:17px;font-weight:600;color:#0f172a;margin-bottom:8px">${inlineText(b.prompt || 'How did we do?', ctx)}</div><div>${stars}</div><div style="font-size:13px;color:#64748b;margin-top:6px">Tap a star to leave a review</div></div>`);
    }
    case 'html':
      return row(processHtml(b.html, ctx), b.no_padding ? '0' : '12px 32px');
    case 'divider':
      return row(`<div style="border-top:1px solid #e2e8f0;font-size:0;line-height:0">&nbsp;</div>`, '8px 32px');
    case 'spacer': {
      const h = Math.max(4, Math.min(Number(b.height) || 24, 120));
      return `<tr><td style="height:${h}px;line-height:${h}px;font-size:0">&nbsp;</td></tr>`;
    }
    default:
      return '';
  }
}

export function renderEmail({ blocks = [], settings = {}, vars = {}, previewText = '', utm = null, track = false, sendId = null, publicUrl = '', sign = null }) {
  const color = settings.brand_color || '#0f766e';
  const unsub = sendId ? `${publicUrl}/u/${sendId}` : '#';
  vars = { ...vars, unsubscribe_url: unsub };
  const ctx = { vars, utm, track, sendId, publicUrl, sign, color, unsub };
  const preheader = esc(merge(previewText, vars));
  const pixel = track && sendId ? `<img src="${publicUrl}/t/o/${sendId}.gif" width="1" height="1" alt="" style="display:block;border:0;width:1px;height:1px">` : '';
  const website = settings.website_url ? ` &middot; <a href="${esc(makeHref(settings.website_url, ctx))}" style="color:#64748b">${esc(settings.website_url.replace(/^https?:\/\//, '').replace(/\/$/, ''))}</a>` : '';
  const footer = `
    <tr><td style="padding:24px 32px 32px;background:#f8fafc;border-top:1px solid #e2e8f0;font-family:${FONT};font-size:12px;line-height:1.6;color:#64748b;text-align:center">
      <strong style="color:#334155">${esc(settings.company_name || '')}</strong><br>
      ${settings.company_address ? esc(settings.company_address) + '<br>' : ''}
      ${settings.company_phone ? esc(settings.company_phone) : ''}${website}<br><br>
      You're receiving this because you're a customer of ${esc(settings.company_name || 'ours')}.<br>
      <a href="${unsub}" style="color:#64748b;text-decoration:underline">Unsubscribe</a>
    </td></tr>`;

  // A single HTML block holding a complete document (e.g. exported from another email tool)
  // is sent as-is rather than wrapped in our layout. We only add what every marketing email
  // must have: the unsubscribe footer (unless the HTML places {{unsubscribe_url}} itself) and the open pixel.
  if (blocks.length === 1 && blocks[0].type === 'html' && isFullDocument(blocks[0].html)) {
    const own = /\{\{\s*unsubscribe_url\s*\}\}/i.test(blocks[0].html);
    const legal = own ? '' : `<div style="padding:24px 16px;font-family:${FONT};font-size:12px;line-height:1.6;color:#64748b;text-align:center">
      ${esc(settings.company_name || '')}${settings.company_address ? ' &middot; ' + esc(settings.company_address) : ''}<br>
      <a href="${unsub}" style="color:#64748b;text-decoration:underline">Unsubscribe</a></div>`;
    const doc = processHtml(blocks[0].html, ctx);
    const tail = legal + pixel;
    return /<\/body\s*>/i.test(doc) ? doc.replace(/<\/body\s*>/i, `${tail}</body>`) : doc + tail;
  }

  const rows = blocks.map((b) => renderBlock(b, ctx, settings)).join('\n');

  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title></title></head>
<body style="margin:0;padding:0;background:#eef2f6">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent">${preheader}&#847;&zwnj;&nbsp;&#847;&zwnj;&nbsp;&#847;&zwnj;&nbsp;</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#eef2f6"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="width:100%;max-width:600px;background:#ffffff;border-radius:12px;overflow:hidden">
${rows}
<tr><td style="height:16px;font-size:0">&nbsp;</td></tr>
${footer}
</table>
${pixel}
</td></tr></table>
</body></html>`;
}

export function htmlToText(html) {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<a [^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi, '$2 ($1)')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|h1|tr)>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;|&#847;|&zwnj;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n\s*\n\s*\n+/g, '\n\n')
    .trim();
}
