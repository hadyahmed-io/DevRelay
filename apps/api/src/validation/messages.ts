import { z } from 'zod';

const KINDS: Record<string, string> = {
  string: 'text',
  number: 'a number',
  int: 'a whole number',
  boolean: 'true or false',
  array: 'a list',
  object: 'a set of fields',
  record: 'a set of fields',
};

/**
 * What people read when a field has no message of its own. The interface shows these as they are,
 * so they replace Zod's "Too small: expected string to have >=2 characters".
 */
z.config({
  localeError: (issue) => {
    switch (issue.code) {
      case 'invalid_type':
        return issue.input === undefined ? 'This is required.' : `This must be ${KINDS[issue.expected] ?? issue.expected}.`;
      case 'too_small':
        if (issue.origin === 'string') return issue.minimum === 1 ? 'This cannot be empty.' : `Use at least ${issue.minimum} characters.`;
        return issue.origin === 'array' ? `Add at least ${issue.minimum}.` : `This must be ${issue.minimum} or more.`;
      case 'too_big':
        if (issue.origin === 'string') return `Use ${issue.maximum} characters or fewer.`;
        return issue.origin === 'array' ? `Add ${issue.maximum} at most.` : `This must be ${issue.maximum} or less.`;
      case 'invalid_format':
        return issue.format === 'email' ? 'Enter a valid email address.' : 'This is not in the right format.';
      case 'invalid_value':
        return `Choose one of: ${issue.values.map(String).join(', ')}.`;
      case 'unrecognized_keys':
        return `Unknown field: ${issue.keys.join(', ')}.`;
      default:
        return 'This is not valid.';
    }
  },
});
