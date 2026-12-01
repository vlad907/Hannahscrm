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

export const BLOCK_DEFAULTS = {
  heading: { text: 'Your headline here', align: 'left' },
  text: { text: 'Write something helpful. Use **bold** and [links](https://example.com).', align: 'left' },
  button: { label: 'Book now', url: '{{booking_url}}', align: 'center' },
  image: { src: '', alt: '', url: '' },
  coupon: { eyebrow: 'Exclusive offer', title: '$25 OFF your next service', code: 'SAVE25', note: 'Expires in 30 days.' },
  review: { prompt: 'How did we do?', url: '{{review_url}}' },
  divider: {},
  spacer: { height: 24 },
  header: { show_phone: true },
};

export const newBlock = (type) => ({ id: uid(), type, ...BLOCK_DEFAULTS[type] });
