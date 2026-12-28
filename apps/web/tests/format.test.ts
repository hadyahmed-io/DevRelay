import { describe, expect, it } from 'vitest';
import { runName } from '../src/lib/format';

describe('runName', () => {
  const prompt = '# Context\nProject: Shop\n\n## Additional Execution Instructions\nFix the total\nand test it\n\n## Execution Guidelines\nx';
  it('uses the task, then what the user asked for, never the internal heading', () => {
    expect(runName({ taskTitle: 'Checkout', promptContext: prompt })).toBe('Checkout');
    expect(runName({ taskTitle: null, promptContext: prompt })).toBe('Fix the total');
    expect(runName({ taskTitle: null, promptContext: '# Context\nProject: Shop' })).toBe('Run without a task');
  });
});
