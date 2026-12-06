export interface PredictedFinding {
  path: string;
  line: number;
  category: string;
  severity: string;
  dismissed?: boolean;
  markedFalsePositive?: boolean;
}

export interface HeldOutComment {
  path: string;
  line: number;
  category: string;
}

export interface EvaluationReport {
  agreement: number;
  falsePositiveRate: number;
  acceptedRate: number;
  matched: number;
  total: number;
}

export function evaluate(predictions: PredictedFinding[], heldOut: HeldOutComment[]): EvaluationReport {
  const matched = predictions.filter((prediction) =>
    heldOut.some(
      (comment) =>
        comment.path === prediction.path &&
        Math.abs(comment.line - prediction.line) <= 3 &&
        comment.category === prediction.category,
    ),
  ).length;
  const dismissed = predictions.filter((p) => p.dismissed || p.markedFalsePositive).length;
  return {
    agreement: heldOut.length === 0 ? 0 : round(matched / heldOut.length),
    falsePositiveRate: predictions.length === 0 ? 0 : round(dismissed / predictions.length),
    acceptedRate: predictions.length === 0 ? 0 : round((predictions.length - dismissed) / predictions.length),
    matched,
    total: predictions.length,
  };
}

function round(value: number): number {
  return Math.round(value * 1000) / 1000;
}
