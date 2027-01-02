export class ReasonRequiredError extends Error {
  constructor(message = 'A reason is required before saving.') {
    super(message);
    this.name = 'ReasonRequiredError';
  }
}

export function requireSaveReason(reason: string | null | undefined): string {
  const trimmed = (reason || '').trim();
  if (!trimmed) throw new ReasonRequiredError();
  return trimmed;
}

export function canSaveWithReason(reason: string | null | undefined): boolean {
  return Boolean((reason || '').trim());
}
