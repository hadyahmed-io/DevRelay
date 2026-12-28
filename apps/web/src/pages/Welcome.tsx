import { useState } from 'react';
import { request } from '../lib/api';
import { useApp } from '../lib/store';
import type { User, Workspace } from '../lib/types';
import { Button, Field, Form } from '../ui/controls';
import { Logo } from '../shell/Shell';

export function Welcome() {
  const [isNew, setIsNew] = useState(false);
  return (
    <main className="welcome">
      <section className="welcome-sign" aria-hidden="true">
        <svg viewBox="0 0 420 520" preserveAspectRatio="xMidYMid slice">
          <path className="line-1 track" d="M60 -10v150c0 60 90 60 90 120v270" />
          <path className="line-2 track" d="M210 -10v190c0 50-60 40-60 90" />
          <path className="line-3 track" d="M340 -10v240c0 70-190 60-190 150" />
          <path className="line-5 track" d="M340 330v210M340 330c0-50-100-30-130-80" />
          <circle cx="150" cy="270" r="15" /><circle cx="150" cy="390" r="15" /><circle cx="60" cy="90" r="10" />
          <circle cx="210" cy="90" r="10" /><circle cx="210" cy="248" r="10" /><circle cx="340" cy="150" r="10" /><circle cx="340" cy="430" r="10" />
        </svg>
      </section>
      <section className="welcome-form">
        <p className="brand"><Logo />DevRelay</p>
        <h1>{isNew ? 'Create your account' : 'Sign in'}</h1>
        <p className="muted">DevRelay keeps several coding agents working on one codebase without getting in each other's way. Its records are kept on this computer.</p>
        <Form key={String(isNew)} submit={isNew ? 'Create account' : 'Sign in'} onSubmit={async (values) => {
          const result = await request<{ user: User; workspaces: Workspace[] }>('POST', isNew ? '/auth/register' : '/auth/login', values);
          useApp.getState().signedIn(result.user, result.workspaces);
        }}>
          {isNew && <Field label="Name" wide><input name="name" autoComplete="name" required minLength={2} maxLength={120} /></Field>}
          <Field label="Email" wide><input name="email" type="email" autoComplete="username" required /></Field>
          <Field label="Password" wide hint={isNew ? 'At least 8 characters.' : undefined}>
            <input name="password" type="password" autoComplete={isNew ? 'new-password' : 'current-password'} required minLength={isNew ? 8 : 1} maxLength={128} />
          </Field>
        </Form>
        <Button kind="quiet" onClick={() => setIsNew(!isNew)}>{isNew ? 'I already have an account' : 'Create an account'}</Button>
      </section>
    </main>
  );
}
