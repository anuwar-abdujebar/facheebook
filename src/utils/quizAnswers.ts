export function normalizeMultipleChoiceAnswer(answer: string, options: string[]): string | null {
  const answerIndex = /^\d+$/.test(answer)
    ? Number(answer)
    : options.findIndex((option) => option.toLowerCase() === answer.toLowerCase());
  if (!Number.isInteger(answerIndex) || answerIndex < 0 || answerIndex >= options.length) return null;
  return String(answerIndex);
}
