// Ready-made emails for home-service businesses. Every template uses merge tags
// with fallbacks so they read naturally even when a field is missing.

let n = 0;
export const uid = () => `b${Date.now().toString(36)}${(n++).toString(36)}${Math.random().toString(36).slice(2, 6)}`;

const withIds = (blocks) => blocks.map((b) => ({ id: uid(), ...b }));

const T = [
  {
    id: 'tuneup',
    name: 'Seasonal tune-up',
    emoji: '🌡️',
    description: 'Get ahead of summer/winter rush with a tune-up offer.',
    subject: '{{first_name|Hey there}}, is your {{equipment|AC}} ready for the season?',
    preview_text: 'Book a tune-up before the rush and save $30.',
    blocks: [
      { type: 'header', show_phone: true },
      { type: 'heading', text: 'Beat the rush, {{first_name|neighbor}}!', align: 'left' },
      {
        type: 'text',
        text: "It's almost peak season, and the last thing you want is your {{equipment|system}} quitting on the hottest (or coldest) day of the year.\n\nA quick tune-up now keeps it running efficiently, lowers your energy bill, and catches small problems before they become **expensive** ones.",
      },
      { type: 'coupon', eyebrow: 'Customer exclusive', title: '$30 OFF a seasonal tune-up', code: 'TUNEUP30', note: 'Mention this code when you book. Expires at the end of the month.' },
      { type: 'button', label: 'Book my tune-up', url: '{{booking_url}}', align: 'center' },
      { type: 'text', text: 'Prefer to talk to a person? Call us at **{{company_phone}}**.', align: 'center' },
    ],
  },
  {
    id: 'maintenance',
    name: 'Maintenance due reminder',
    emoji: '🔧',
    description: 'Remind customers it has been a while since their last visit.',
    subject: '{{first_name|Hi}}, your {{service_type|maintenance}} is due',
    preview_text: "It's been a while since we last saw you. Let's keep things running smoothly.",
    blocks: [
      { type: 'header', show_phone: true },
      { type: 'heading', text: "It's time for a check-up, {{first_name|friend}}", align: 'left' },
      {
        type: 'text',
        text: 'Our records show your last visit was on **{{last_service_date|over a year ago}}**, when {{technician|one of our technicians}} took care of your {{equipment|system}}.\n\nMost manufacturers recommend yearly maintenance to keep warranties valid and avoid surprise breakdowns. Pick a time that works for you, it only takes a minute.',
      },
      { type: 'button', label: 'Schedule my visit', url: '{{booking_url}}', align: 'center' },
      { type: 'divider' },
      { type: 'text', text: "**What's included:** full system inspection, safety check, cleaning, and a written report of anything we find. No surprises, no pressure.", align: 'left' },
    ],
  },
  {
    id: 'review',
    name: 'Review request',
    emoji: '⭐',
    description: 'Ask happy customers for a Google/Yelp review after a job.',
    subject: 'How did {{technician|we}} do, {{first_name|friend}}?',
    preview_text: 'Your feedback takes 30 seconds and helps a local business.',
    blocks: [
      { type: 'header', show_phone: false },
      { type: 'heading', text: 'Thanks for choosing {{company_name}}!', align: 'center' },
      {
        type: 'text',
        text: "Hi {{first_name|there}}, thanks for trusting us with your recent {{service_type|service}}. We'd love to hear how {{technician|our team}} did.\n\nReviews help neighbors in {{city|your area}} find a contractor they can trust.",
        align: 'center',
      },
      { type: 'review', prompt: 'How would you rate your experience?', url: '{{review_url}}' },
      { type: 'text', text: "Something not right? Just reply to this email and we'll make it right.", align: 'center' },
    ],
  },
  {
    id: 'membership',
    name: 'Membership / service plan',
    emoji: '🛡️',
    description: 'Sell or renew your maintenance membership plan.',
    subject: '{{first_name|Hi}}, never pay full price for maintenance again',
    preview_text: 'Priority scheduling, 15% off repairs, and 2 tune-ups a year.',
    blocks: [
      { type: 'header', show_phone: true },
      { type: 'heading', text: 'Join the {{company_name}} Comfort Club', align: 'left' },
      {
        type: 'text',
        text: 'Members get:\n✔ **2 precision tune-ups** every year\n✔ **Priority scheduling**, you skip the line\n✔ **15% off** all repairs\n✔ **No overtime fees**, ever',
      },
      { type: 'coupon', eyebrow: 'Join this month', title: 'First month FREE', code: 'COMFORT1', note: 'Cancel anytime.' },
      { type: 'button', label: 'Become a member', url: '{{booking_url}}', align: 'center' },
    ],
  },
  {
    id: 'winback',
    name: 'Win-back',
    emoji: '👋',
    description: "Re-engage customers you haven't seen in a long time.",
    subject: 'We miss you, {{first_name|neighbor}}!',
    preview_text: "Here's $50 off to welcome you back.",
    blocks: [
      { type: 'header', show_phone: true },
      { type: 'heading', text: "It's been a while, {{first_name|friend}}", align: 'center' },
      {
        type: 'text',
        text: "We haven't seen you since {{last_service_date|your last visit}} and wanted to check in. Whether it's a repair, an upgrade, or just peace of mind, we're here to help.",
        align: 'center',
      },
      { type: 'coupon', eyebrow: 'Welcome back', title: '$50 OFF any service over $250', code: 'WELCOME50', note: 'Valid for 30 days.' },
      { type: 'button', label: 'Book a visit', url: '{{booking_url}}', align: 'center' },
    ],
  },
  {
    id: 'html',
    name: 'Paste your own HTML',
    emoji: '🧩',
    description: 'Bring an email from another tool, or hand-code it. Merge tags and tracking still work.',
    subject: '',
    preview_text: '',
    blocks: [
      { type: 'header', show_phone: true },
      { type: 'html', html: '<h2 style="margin:0 0 8px;font-family:Arial,sans-serif;color:#0f172a">Hi {{first_name|there}},</h2>\n<p style="margin:0;font-family:Arial,sans-serif;font-size:16px;line-height:1.6;color:#334155">Paste or write your HTML here. <a href="{{booking_url}}">Links</a> are tracked automatically.</p>' },
    ],
  },
  {
    id: 'blank',
    name: 'Start from scratch',
    emoji: '✏️',
    description: 'A header and an empty canvas.',
    subject: '',
    preview_text: '',
    blocks: [
      { type: 'header', show_phone: true },
      { type: 'heading', text: 'Hi {{first_name|there}},', align: 'left' },
      { type: 'text', text: 'Write your message here.' },
      { type: 'button', label: 'Book now', url: '{{booking_url}}', align: 'center' },
    ],
  },
];

export const TEMPLATES = T;

export function templateById(id) {
  const t = T.find((x) => x.id === id) || T[T.length - 1];
  return { ...t, blocks: withIds(t.blocks) };
}

// Automation recipes: a trigger + a ready-to-go email
const R = [
  {
    id: 'thankyou', emoji: '🙏', name: 'Thank-you after service', trigger_type: 'after_service', trigger_days: 1,
    description: 'A personal thank-you the day after every job.',
    subject: 'Thanks for having us out, {{first_name|friend}}',
    preview_text: 'A quick note from the {{company_name}} team.',
    blocks: [
      { type: 'header', show_phone: true },
      { type: 'heading', text: 'Thank you, {{first_name|friend}}!', align: 'left' },
      { type: 'text', text: 'Thanks for trusting {{company_name}} with your {{service_type|service}} yesterday. {{technician|Our team}} enjoyed working with you.\n\nIf anything about your {{equipment|system}} seems off, or you have a question about the work, just reply to this email or call **{{company_phone}}**. We stand behind every job.' },
      { type: 'button', label: 'Book another visit', url: '{{booking_url}}', align: 'center' },
    ],
  },
  { id: 'review', template: 'review', emoji: '⭐', name: 'Review request', trigger_type: 'after_service', trigger_days: 3, description: 'Ask for a Google review 3 days after every job, while it is still fresh.' },
  { id: 'maintenance', template: 'maintenance', emoji: '🔧', name: 'Annual maintenance reminder', trigger_type: 'after_service', trigger_days: 330, description: 'Bring customers back 11 months after their last visit, before the year is up.' },
  { id: 'winback', template: 'winback', emoji: '👋', name: 'Win-back', trigger_type: 'after_service', trigger_days: 540, description: 'A welcome-back offer when someone has been gone 18 months.' },
  {
    id: 'welcome', emoji: '🏠', name: 'Welcome new customers', trigger_type: 'new_contact', trigger_days: 0,
    description: 'Introduce your business the day a customer is added.',
    subject: 'Welcome to {{company_name}}, {{first_name|neighbor}}!',
    preview_text: "Here's how to reach us and what to expect.",
    blocks: [
      { type: 'header', show_phone: true },
      { type: 'heading', text: 'Welcome, {{first_name|neighbor}}!', align: 'left' },
      { type: 'text', text: "Thanks for choosing {{company_name}}. We're a local team serving {{city|your area}}, and we're glad to have you.\n\n**Need us?** Book online any time, or call **{{company_phone}}** and a real person will pick up." },
      { type: 'button', label: 'Book online', url: '{{booking_url}}', align: 'center' },
      { type: 'coupon', eyebrow: 'New customer offer', title: '$25 OFF your first service', code: 'WELCOME25', note: 'Valid for 60 days.' },
    ],
  },
];

export const AUTOMATION_RECIPES = R;

export function recipeById(id) {
  const r = R.find((x) => x.id === id);
  if (!r) return { name: 'New automation', trigger_type: 'after_service', trigger_days: 3, subject: '', preview_text: '', blocks: withIds(T[T.length - 1].blocks) };
  const t = r.template ? T.find((x) => x.id === r.template) : r;
  return { name: r.name, trigger_type: r.trigger_type, trigger_days: r.trigger_days, subject: t.subject, preview_text: t.preview_text, blocks: withIds(t.blocks) };
}

export const BLOCK_DEFAULTS = {
  heading: { text: 'Your headline here', align: 'left' },
  text: { text: 'Write something helpful. Use **bold** and [links](https://example.com).', align: 'left' },
  button: { label: 'Book now', url: '{{booking_url}}', align: 'center' },
  image: { src: '', alt: '', url: '' },
  coupon: { eyebrow: 'Exclusive offer', title: '$25 OFF your next service', code: 'SAVE25', note: 'Expires in 30 days.' },
  review: { prompt: 'How did we do?', url: '{{review_url}}' },
  html: { html: '<p style="margin:0;font-family:Arial,sans-serif;font-size:16px;color:#334155">Your HTML here. Merge tags like {{first_name|there}} work.</p>', no_padding: false },
  divider: {},
  spacer: { height: 24 },
  header: { show_phone: true },
};

export const newBlock = (type) => ({ id: uid(), type, ...BLOCK_DEFAULTS[type] });
