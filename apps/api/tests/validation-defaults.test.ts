import { describe, expect, it } from 'vitest';
import { AddWorkspaceMemberSchema, CreateProjectSchema, StartExecutionSchema, UpdateProjectSchema, UpdateTaskSchema } from '../src/validation/schemas';

const run = { projectId: 'p', providerId: 'openai-codex-cli' as const };
const safe = { mode: 'accept-edits', sandbox: true, allowFileEdits: true, autoClaimFiles: true, timeoutSeconds: 300 };

describe('Validation defaults', () => {
  it('keeps the sandbox on when a run is started without permissions', () => {
    expect(StartExecutionSchema.parse(run).permissions).toEqual(safe);
  });

  it('keeps the other permissions when only one is sent', () => {
    expect(StartExecutionSchema.parse({ ...run, permissions: { timeoutSeconds: 60 } }).permissions).toEqual({ ...safe, timeoutSeconds: 60 });
  });

  it('adds nothing to an edit', () => {
    expect(Object.keys(UpdateTaskSchema.parse({ title: 'New title' }))).toEqual(['title']);
    expect(Object.keys(UpdateProjectSchema.parse({ name: 'New name' }))).toEqual(['name']);
  });

  it('explains a refused field in plain words', () => {
    const first = (result: { error?: { issues: { message: string }[] } }) => result.error?.issues[0]?.message;
    expect(first(UpdateProjectSchema.safeParse({ name: 'a' }))).toBe('Use at least 2 characters.');
    expect(first(UpdateTaskSchema.safeParse({ title: 'a'.repeat(201) }))).toBe('Use 200 characters or fewer.');
    expect(first(CreateProjectSchema.safeParse({}))).toBe('This is required.');
    expect(first(AddWorkspaceMemberSchema.safeParse({ email: 'nope' }))).toBe('Enter a valid email address.');
    expect(first(UpdateTaskSchema.safeParse({ status: 'Lost' }))).toMatch(/^Choose one of: Backlog, Ready/);
    // A message written for the field still wins.
    expect(first(CreateProjectSchema.safeParse({ name: 'a' }))).toBe('Project name must be at least 2 characters.');
  });
});
