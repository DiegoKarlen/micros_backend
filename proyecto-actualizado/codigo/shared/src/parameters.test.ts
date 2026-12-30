import { describe, expect, it } from 'vitest';
import { updateParameterRequestSchema } from './parameters';

const issues = (result: { success: boolean; error?: { issues: { message: string }[] } }) =>
  result.error?.issues.map((issue) => issue.message);

describe('parameters (P-09)', () => {
  it('[P-09] the new value is a whole number; its range is checked by the server', () => {
    expect(updateParameterRequestSchema.parse({ value: -3 })).toEqual({ value: -3 });
    for (const value of [2.5, '5', null, undefined]) {
      expect(issues(updateParameterRequestSchema.safeParse({ value }))).toEqual(['Poné un número entero.']);
    }
  });
});
