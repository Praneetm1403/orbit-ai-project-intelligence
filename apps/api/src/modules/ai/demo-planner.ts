import type { Plan, PlanTask, TaskPriority } from '@orbit/shared';

/*
 * Orbit's demo planner: a deterministic stand-in for an AI model, used when no provider key is
 * set (and by tests). It reads the brief for keywords, picks a kind of project, and assembles
 * a plan from building blocks, adding a block only when the brief mentions what it's for
 * ("payments" → a payments task, "iOS" → an iOS build, "blog" → a content migration).
 *
 * It's honest about what it is: the first assumption says it's keyword-based and lists the
 * words it matched. Same brief in, same plan out.
 */

type Block = {
  id: string;
  title: string;
  days: number;
  priority: TaskPriority;
  description: string;
  /** Blocks this one waits for. Ones not included in the plan are skipped. */
  after: string[];
  milestone?: boolean;
  /** Include only when this matches the brief; always included when absent. */
  when?: RegExp;
};

type Kind = {
  label: string;
  /** Words that suggest this kind of project; the kind with the most matches wins. */
  signals: RegExp[];
  blocks: (brief: string) => Block[];
};

const has = (re: RegExp, text: string) => re.test(text);

/** Matches nothing: for blocks switched off by a condition computed above. */
const NEVER = /(?!)/;

const MOBILE = /\b(mobile|ios|iphone|android|app store|play store)\b/;

const software: Kind = {
  label: 'a software product',
  signals: [
    /\bapp\b/,
    MOBILE,
    /\b(platform|saas|api|backend|software|portal|dashboard)\b/,
    /\bweb app\b/,
  ],
  blocks: (b) => {
    const mobile = has(MOBILE, b);
    const ios = has(/\b(ios|iphone)\b/, b) || (mobile && !has(/\bandroid\b/, b));
    const android = has(/\bandroid\b/, b) || (mobile && !has(/\b(ios|iphone)\b/, b));
    const web = has(/\b(web app|website|browser|web)\b/, b) || !mobile;
    const builds = [
      ...(ios ? ['ios'] : []),
      ...(android ? ['android'] : []),
      ...(web ? ['web'] : []),
    ];
    return [
      block(
        'scope',
        'Agree scope and success criteria',
        3,
        'HIGH',
        'What’s in the first release, and how you’ll know it worked.',
      ),
      block(
        'flows',
        'Map user flows and requirements',
        4,
        'HIGH',
        'Every step a user takes, and the rules behind it.',
        ['scope'],
      ),
      block(
        'design',
        'Design the screens and a clickable prototype',
        6,
        'HIGH',
        'Reviewed with real users before building.',
        ['flows'],
      ),
      block(
        'backend',
        'Build the backend and database',
        8,
        'HIGH',
        'Data model, API and hosting.',
        ['flows'],
      ),
      block(
        'auth',
        'Accounts and sign-in',
        4,
        'MEDIUM',
        'Sign-up, sign-in and password reset.',
        ['backend'],
        /\b(account|login|log in|sign[ -]?in|sign[ -]?up|user profile)s?\b/,
      ),
      block(
        'payments',
        'Card payments integration',
        5,
        'HIGH',
        'Payment provider, receipts and refunds.',
        ['backend'],
        /\b(pay|payment|payments|card|checkout|stripe|billing)\b/,
      ),
      block(
        'ios',
        'Build the iOS app',
        12,
        'HIGH',
        'The customer app for iPhone.',
        ['design', 'backend'],
        ios ? undefined : NEVER,
      ),
      block(
        'android',
        'Build the Android app',
        12,
        'HIGH',
        'The customer app for Android phones.',
        ['design', 'backend'],
        android ? undefined : NEVER,
      ),
      block(
        'web',
        'Build the web app',
        10,
        'HIGH',
        'The customer-facing web interface.',
        ['design', 'backend'],
        web ? undefined : NEVER,
      ),
      block(
        'admin',
        'Build the staff and admin screen',
        5,
        'MEDIUM',
        'Where staff see and manage what comes in.',
        ['design', 'backend'],
        /\b(staff|admin|back[ -]?office|dashboard|operator)s?\b/,
      ),
      block(
        'notify',
        'Notifications',
        3,
        'MEDIUM',
        'Emails or push messages at the key moments.',
        ['backend'],
        /\b(notif\w*|email|sms|push|alert)s?\b/,
      ),
      block(
        'analytics',
        'Analytics and reporting',
        3,
        'LOW',
        'Track the success criteria agreed at the start.',
        ['backend'],
        /\b(analytics|report|reporting|metrics|insights)\b/,
      ),
      block(
        'testing',
        'End-to-end testing and fixes',
        5,
        'HIGH',
        'Real devices, real payments in test mode, real data.',
        [...builds, 'auth', 'payments', 'admin', 'notify', 'analytics'],
      ),
      block(
        'store',
        'App store submission and review',
        4,
        'HIGH',
        'Store listings, screenshots and the review wait.',
        ['testing'],
        ios || android ? undefined : NEVER,
      ),
      milestone('launch', 'Launch', 'Live for customers.', ['testing', 'store']),
    ];
  },
};

const website: Kind = {
  label: 'a website',
  signals: [
    /\b(website|web site|site|landing page|homepage)\b/,
    /\b(redesign|rebrand|copy|seo|blog|wordpress|cms|pages)\b/,
  ],
  blocks: (b) => {
    const pages = Number(/\b(\d{1,3})\s+(?:\w+\s+){0,2}pages\b/.exec(b)?.[1] ?? 0);
    const copyDays = pages > 0 ? Math.min(15, Math.max(3, Math.ceil(pages / 2))) : 5;
    return [
      block(
        'scope',
        'Agree goals, audience and sitemap',
        2,
        'HIGH',
        'Who the site is for, and which pages it needs.',
      ),
      block(
        'brand',
        'Brand look and visual design',
        5,
        'HIGH',
        'Colours, type and page designs, signed off.',
        ['scope'],
      ),
      block(
        'copy',
        pages > 0 ? `Write and edit copy for ${pages} pages` : 'Write and edit page copy',
        copyDays,
        'MEDIUM',
        'Drafts, review and final text.',
        ['scope'],
      ),
      block(
        'build',
        'Build the page templates',
        6,
        'HIGH',
        'Responsive templates for every page type.',
        ['brand'],
      ),
      block(
        'cms',
        'Migrate blog and CMS content',
        4,
        'MEDIUM',
        'Move posts, images and authors to the new site.',
        ['build'],
        /\b(blog|wordpress|cms|migrat\w*|posts)\b/,
      ),
      block(
        'forms',
        'Contact form connected to the CRM',
        2,
        'MEDIUM',
        'Submissions land in the CRM, with spam protection.',
        ['build'],
        /\b(form|forms|crm|contact|lead|leads)\b/,
      ),
      block(
        'redirects',
        'Keep old URLs working, and SEO checks',
        2,
        'HIGH',
        'Redirect every old address; titles and descriptions.',
        ['build'],
        /\b(url|urls|redirect\w*|seo|links)\b/,
      ),
      block(
        'qa',
        'Content review and testing on all devices',
        3,
        'HIGH',
        'Phones, tablets, browsers and accessibility.',
        ['copy', 'build', 'cms', 'forms', 'redirects'],
      ),
      milestone('live', 'Go live', 'The new site replaces the old one.', ['qa']),
    ];
  },
};

const event: Kind = {
  label: 'an event',
  signals: [
    /\b(event|conference|meetup|summit|workshop|offsite|wedding|party|festival|hackathon)\b/,
    /\b(venue|speakers?|tickets?|attendees|rsvp|catering)\b/,
  ],
  blocks: () => [
    block(
      'scope',
      'Set goals, budget and date',
      2,
      'HIGH',
      'Who it’s for, how many people, what it may cost.',
    ),
    block('venue', 'Book the venue', 5, 'HIGH', 'Visit, compare and sign.', ['scope']),
    block(
      'speakers',
      'Confirm speakers and agenda',
      10,
      'HIGH',
      'Invites, confirmations and the running order.',
      ['scope'],
      /\b(speakers?|talks?|agenda|sessions?|panel)\b/,
    ),
    block(
      'catering',
      'Arrange catering',
      3,
      'MEDIUM',
      'Menu, dietary needs and numbers.',
      ['venue'],
      /\b(food|catering|lunch|dinner|drinks|breakfast)\b/,
    ),
    block(
      'registration',
      'Open registration',
      3,
      'HIGH',
      'Sign-up page, tickets and confirmations.',
      ['venue'],
    ),
    block(
      'promote',
      'Promote the event',
      10,
      'MEDIUM',
      'Announcements, reminders and social posts.',
      ['registration'],
    ),
    block(
      'logistics',
      'Run-of-show, AV and signage',
      3,
      'MEDIUM',
      'Who does what on the day, with a plan B.',
      ['venue', 'speakers'],
    ),
    milestone('day', 'Event day', 'Doors open.', ['promote', 'logistics', 'catering']),
    block(
      'followup',
      'Follow-up and feedback',
      2,
      'LOW',
      'Thank-yous, recordings and a short survey.',
      ['day'],
    ),
  ],
};

const move: Kind = {
  label: 'an office move',
  signals: [
    /\b(move|moving|relocat\w*|new office|office)\b/,
    /\b(movers|furniture|desks?|lease)\b/,
  ],
  blocks: () => [
    block(
      'plan',
      'Plan the move and the desk layout',
      3,
      'HIGH',
      'Who sits where, what moves and what doesn’t.',
    ),
    block('movers', 'Book the movers', 2, 'HIGH', 'Quotes, insurance and a confirmed slot.', [
      'plan',
    ]),
    block(
      'furniture',
      'Order and place furniture',
      7,
      'MEDIUM',
      'Delivery booked before move day.',
      ['plan'],
      /\b(furniture|desks?|chairs?)\b/,
    ),
    block(
      'network',
      'Network, Wi-Fi and IT setup',
      5,
      'HIGH',
      'Internet line, Wi-Fi, printers and access badges.',
      ['plan'],
      /\b(network|wi-?fi|internet|it|printers?)\b/,
    ),
    block('pack', 'Pack and label everything', 2, 'MEDIUM', 'Labels match the new desk plan.', [
      'movers',
    ]),
    block(
      'notify',
      'Tell clients and update the address',
      2,
      'LOW',
      'Website, invoices, email signatures and suppliers.',
      ['plan'],
      /\b(clients?|customers?|address|suppliers?)\b/,
    ),
    milestone('day', 'Move day', 'Everyone in the new office.', [
      'pack',
      'furniture',
      'network',
      'notify',
    ]),
    block(
      'settle',
      'First-week fixes and unpacking',
      3,
      'MEDIUM',
      'Snag list from the first days.',
      ['day'],
    ),
  ],
};

const general: Kind = {
  label: 'a general project',
  signals: [],
  blocks: () => [
    block('scope', 'Kickoff and scope', 2, 'HIGH', 'Agree goals, scope and what “done” means.'),
    block(
      'reqs',
      'Requirements and success criteria',
      3,
      'HIGH',
      'List must-haves and how success is measured.',
      ['scope'],
    ),
    block(
      'design',
      'Design',
      4,
      'MEDIUM',
      'Flows, screens or architecture, reviewed before building.',
      ['reqs'],
    ),
    block('core', 'Do the core work', 8, 'HIGH', 'The must-have deliverables.', ['design']),
    block(
      'extras',
      'Supporting work',
      5,
      'MEDIUM',
      'Everything the core work depends on from outside.',
      ['design'],
    ),
    block('docs', 'Content and documentation', 3, 'LOW', 'Copy, help text and handover notes.', [
      'reqs',
    ]),
    block(
      'test',
      'Testing and fixes',
      4,
      'HIGH',
      'Checks end to end, and the fixes they lead to.',
      ['core', 'extras'],
    ),
    milestone('done', 'Launch', 'Ready for users.', ['docs', 'test']),
  ],
};

const KINDS = [software, website, event, move];

function block(
  id: string,
  title: string,
  days: number,
  priority: TaskPriority,
  description: string,
  after: string[] = [],
  when?: RegExp,
): Block {
  return { id, title, days, priority, description, after, ...(when ? { when } : {}) };
}

function milestone(id: string, title: string, description: string, after: string[]): Block {
  return { id, title, days: 0, priority: 'HIGH', description, after, milestone: true };
}

/** Words of the brief that matched a pattern, for the honest "here's what I used" note. */
function matches(patterns: RegExp[], text: string): string[] {
  const found = new Set<string>();
  for (const p of patterns) {
    const m = new RegExp(p.source, 'gi'); // on the original brief, so "iOS" keeps its case
    for (const hit of text.matchAll(m)) if (hit[0].trim()) found.add(hit[0].trim());
  }
  return [...found];
}

const TRAILING = /^(and|or|but|of|on|in|for|to|with|the|a|an|our|at|by|from)$/i;

/** "Build a mobile app that lets…" → "Build a mobile app"; at most 8 words. */
export function nameFrom(brief: string): string {
  const first = brief.split(/[.!?\n:;]/)[0]?.trim() ?? '';
  const clause = first.split(/\s+(?:that|which|who|so that|where)\s+/i)[0] ?? first;
  const words = clause.split(/\s+/).filter(Boolean).slice(0, 8);
  // Don't end on a dangling joining word: "…soil bacteria and" → "…soil bacteria".
  while (words.length > 3 && TRAILING.test(words[words.length - 1] ?? '')) words.pop();
  const joined = words.join(' ').replace(/[,–-]+$/, '');
  const name = joined.length > 0 ? joined : 'New project';
  return (name.charAt(0).toUpperCase() + name.slice(1)).slice(0, 120);
}

export function demoPlan(brief: string): Plan {
  const text = brief.toLowerCase();
  // The kind whose signal words appear most often; ties go to the earlier kind.
  let kind = general;
  let best = 0;
  for (const k of KINDS) {
    const score = k.signals.reduce((n, re) => n + (has(re, text) ? 1 : 0), 0);
    if (score > best) {
      best = score;
      kind = k;
    }
  }

  const all = kind.blocks(text);
  const included = all.filter((b) => !b.when || has(b.when, text));
  const ids = new Set(included.map((b) => b.id));
  const key = new Map(included.map((b, i) => [b.id, `t${i + 1}`]));

  const tasks: PlanTask[] = included.map((b) => ({
    key: key.get(b.id) ?? b.id,
    title: b.title,
    description: b.description,
    estimatedDays: b.milestone ? 0 : b.days,
    isMilestone: b.milestone === true,
    priority: b.priority,
  }));
  const dependencies = included.flatMap((b) =>
    b.after
      .filter((a) => ids.has(a))
      .map((a) => ({ before: key.get(a) ?? a, after: key.get(b.id) ?? b.id })),
  );

  const matched = matches(
    [...kind.signals, ...all.flatMap((b) => (b.when && included.includes(b) ? [b.when] : []))],
    brief,
  ).slice(0, 6);
  const assumptions = [
    kind === general
      ? 'Made by Orbit’s demo planner (no AI model): your brief didn’t match a known kind of project, so this is a general template. Edit anything that doesn’t fit.'
      : `Made by Orbit’s demo planner (no AI model): it planned ${kind.label} from words in your brief (${matched.map((m) => `“${m}”`).join(', ')}). Edit anything that doesn’t fit.`,
    'Estimates are calendar days of focused work per task.',
  ];
  if (/\b(before|by|deadline|due|until)\b/.test(text)) {
    assumptions.push(
      'Your brief mentions a deadline: set it as the target date to see how much slack you have.',
    );
  }

  return {
    projectName: nameFrom(brief),
    description: brief.length > 300 ? `${brief.slice(0, 297)}...` : brief,
    tasks,
    dependencies,
    assumptions,
  };
}
