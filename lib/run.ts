export const RUN_CODES = ["in-progress", "finished"] as const;

export type RunCode = (typeof RUN_CODES)[number];

export const RUN_LABEL = {
  "in-progress": "În curs",
  finished: "Finalizată",
} as const satisfies Record<RunCode, string>;

export type RunState = {
  tripId: string;
  date: string;
  code: RunCode;
  source: "operator";
  updatedAt: string;
};

export function isRunCode(value: string): value is RunCode {
  return (RUN_CODES as readonly string[]).includes(value);
}
