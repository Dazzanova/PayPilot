export type CalculationEvidenceValue =
  | string
  | number
  | boolean
  | null
  | Array<Record<string, string | number | boolean | null>>;

export interface CalculationEvidence {
  method: string;
  explanation: string;
  inputs: Record<string, CalculationEvidenceValue>;
}
