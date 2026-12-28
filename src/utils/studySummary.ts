export const STUDY_SUMMARY_DESCRIPTION_LIMIT = 8_000;
export const STUDY_SUMMARY_NOTES_LIMIT = 60_000;

interface LimitedText {
  value: string;
  truncated: boolean;
  includedSuffix: boolean;
}

function joinWithinLimit(
  prefix: string,
  suffix: string,
  limit: number,
  preserveSuffix: boolean,
): LimitedText {
  if (!prefix) {
    return {
      value: suffix.slice(0, limit),
      truncated: suffix.length > limit,
      includedSuffix: suffix.length > 0,
    };
  }
  if (!suffix) {
    return {
      value: prefix.slice(0, limit),
      truncated: prefix.length > limit,
      includedSuffix: false,
    };
  }

  if (prefix.length + suffix.length + 2 <= limit) {
    return { value: `${prefix}\n\n${suffix}`, truncated: false, includedSuffix: true };
  }

  if (preserveSuffix) {
    const keptSuffix = suffix.slice(0, limit);
    const prefixBudget = Math.max(0, limit - keptSuffix.length - 2);
    const keptPrefix = prefix.slice(0, prefixBudget);
    return {
      value: [keptPrefix, keptSuffix].filter(Boolean).join('\n\n'),
      truncated: keptPrefix.length < prefix.length || keptSuffix.length < suffix.length,
      includedSuffix: keptSuffix.length > 0,
    };
  }

  const keptPrefix = prefix.slice(0, limit);
  const suffixBudget = Math.max(0, limit - keptPrefix.length - 2);
  const keptSuffix = suffix.slice(0, suffixBudget);
  return {
    value: [keptPrefix, keptSuffix].filter(Boolean).join('\n\n'),
    truncated: keptPrefix.length < prefix.length || keptSuffix.length < suffix.length,
    includedSuffix: keptSuffix.length > 0,
  };
}

export function buildStudySummaryRequestFields(input: {
  title: string;
  subject: string;
  description: string;
  notes: string;
  fileName: string;
  fileText?: string;
}) {
  const fileText = input.fileText?.trim() ? input.fileText : '';
  const description = joinWithinLimit(
    input.description,
    `Attached file: ${input.fileName}`,
    STUDY_SUMMARY_DESCRIPTION_LIMIT,
    true,
  );
  const notes = joinWithinLimit(
    input.notes,
    fileText,
    STUDY_SUMMARY_NOTES_LIMIT,
    false,
  );

  return {
    title: input.title,
    subject: input.subject,
    description: description.value,
    notes: notes.value,
    truncated: description.truncated || notes.truncated,
    hasDocumentText: Boolean(fileText),
    includesDocumentText: notes.includedSuffix,
  };
}
