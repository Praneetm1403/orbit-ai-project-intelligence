import { describe, expect, it } from 'vitest';
import { isDateOrderValid } from './common';
import { createProjectRequestSchema, updateProjectRequestSchema } from './projects';
import { createTaskRequestSchema, updateTaskRequestSchema } from './tasks';

describe('task and project schemas', () => {
  it('applies defaults and turns empty text into null', () => {
    const task = createTaskRequestSchema.parse({ title: '  Write API  ', description: '   ' });
    expect(task).toEqual({
      title: 'Write API',
      description: null,
      status: 'TODO',
      priority: 'MEDIUM',
      isMilestone: false,
    });
  });

  it('rejects impossible dates and due-before-start', () => {
    expect(createTaskRequestSchema.safeParse({ title: 'x', dueDate: '2026-02-30' }).success).toBe(
      false,
    );
    const result = createTaskRequestSchema.safeParse({
      title: 'x',
      startDate: '2026-12-10',
      dueDate: '2026-12-01',
    });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.path).toEqual(['dueDate']);
  });

  it('bounds estimates to whole days between 0 and 365', () => {
    for (const estimatedDays of [-1, 366, 1.5]) {
      expect(createTaskRequestSchema.safeParse({ title: 'x', estimatedDays }).success).toBe(false);
    }
    expect(createTaskRequestSchema.safeParse({ title: 'x', estimatedDays: 0 }).success).toBe(true);
  });

  it('requires a version on every update', () => {
    expect(updateTaskRequestSchema.safeParse({ title: 'x' }).success).toBe(false);
    expect(updateTaskRequestSchema.safeParse({ version: 1, title: 'x' }).success).toBe(true);
    expect(updateProjectRequestSchema.safeParse({ name: 'x' }).success).toBe(false);
  });

  it('checks project date order and defaults status to PLANNING', () => {
    expect(createProjectRequestSchema.parse({ name: 'Launch' }).status).toBe('PLANNING');
    expect(
      createProjectRequestSchema.safeParse({
        name: 'Launch',
        startDate: '2026-12-02',
        targetDate: '2026-12-01',
      }).success,
    ).toBe(false);
  });

  it('compares ISO dates as strings, ignoring missing ends', () => {
    expect(isDateOrderValid('2026-01-09', '2026-01-10')).toBe(true);
    expect(isDateOrderValid('2026-01-10', '2026-01-09')).toBe(false);
    expect(isDateOrderValid(null, '2026-01-09')).toBe(true);
  });
});
