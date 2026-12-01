import { describe, expect, it } from 'vitest';
import { validatePlan, type Plan } from '@orbit/shared';
import { demoPlan, nameFrom } from './demo-planner';

const titles = (p: Plan) => p.tasks.map((t) => t.title);

const CAFE =
  'Launch a mobile app that lets customers of our three cafés order and pay ahead, then pick up at the counter. We need iOS and Android, a simple staff screen for incoming orders, and card payments. Launch before the spring menu.';
const WEBSITE =
  'Redesign our company website: new brand look, rewritten copy for the 12 main pages, a blog moved from WordPress, and a contact form that goes to our CRM. Keep existing URLs working.';
const MOVE =
  'Move our 40-person team to a new office across town over one weekend: furniture, network and Wi-Fi, desk plan, movers, and telling clients the new address.';
const EVENT =
  'Organise a two-day developer conference for 300 attendees with speakers, catering and ticket sales.';

describe('demo planner', () => {
  it('plans an app from what the brief asks for', () => {
    const p = demoPlan(CAFE);
    expect(titles(p)).toEqual(
      expect.arrayContaining([
        'Card payments integration',
        'Build the iOS app',
        'Build the Android app',
        'Build the staff and admin screen',
        'App store submission and review',
      ]),
    );
    expect(titles(p)).not.toContain('Build the web app');
    expect(titles(p)).not.toContain('Accounts and sign-in'); // not mentioned
    expect(p.assumptions[0]).toMatch(/software product .*“iOS”/);
  });

  it('plans a website, sizing the copy work from the number of pages', () => {
    const p = demoPlan(WEBSITE);
    expect(titles(p)).toEqual(
      expect.arrayContaining([
        'Write and edit copy for 12 pages',
        'Migrate blog and CMS content',
        'Contact form connected to the CRM',
        'Keep old URLs working, and SEO checks',
      ]),
    );
    expect(p.tasks.find((t) => t.title.startsWith('Write'))?.estimatedDays).toBe(6);
  });

  it('plans an office move and an event', () => {
    expect(titles(demoPlan(MOVE))).toContain('Network, Wi-Fi and IT setup');
    expect(titles(demoPlan(EVENT))).toEqual(
      expect.arrayContaining(['Confirm speakers and agenda', 'Arrange catering', 'Event day']),
    );
  });

  it('falls back to a general template, and says so', () => {
    const p = demoPlan('Write a research paper on soil bacteria and submit it to a journal.');
    expect(p.assumptions[0]).toMatch(/general template/);
    expect(p.tasks.at(-1)?.isMilestone).toBe(true);
  });

  it('always produces a valid plan, the same every time', () => {
    for (const brief of [CAFE, WEBSITE, MOVE, EVENT, 'Something else entirely, described.']) {
      const p = demoPlan(brief);
      expect(validatePlan(p)).toEqual([]);
      expect(demoPlan(brief)).toEqual(p);
      // Links only go forward, so the plan reads top to bottom in order.
      const index = new Map(p.tasks.map((t, i) => [t.key, i]));
      for (const d of p.dependencies) {
        expect(index.get(d.before)).toBeLessThan(index.get(d.after) ?? -1);
      }
    }
  });

  it('notices a deadline in the brief', () => {
    expect(demoPlan(CAFE).assumptions.join(' ')).toMatch(/set it as the target date/);
    expect(demoPlan(MOVE).assumptions.join(' ')).not.toMatch(/target date/);
  });

  it('names the project from the first clause of the brief', () => {
    expect(nameFrom(CAFE)).toBe('Launch a mobile app');
    expect(nameFrom(WEBSITE)).toBe('Redesign our company website');
    expect(nameFrom('Write a research paper on soil bacteria and submit it.')).toBe(
      'Write a research paper on soil bacteria',
    );
  });
});
