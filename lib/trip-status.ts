export const DELAY_CHOICES = ["10", "20", "30+", "cancelled"] as const;

export type DelayChoice = (typeof DELAY_CHOICES)[number];

export const DELAY_OPTIONS: readonly { value: DelayChoice; label: string }[] = [
  { value: "10", label: "10 minute" },
  { value: "20", label: "20 minute" },
  { value: "30+", label: "30+ minute" },
  { value: "cancelled", label: "Anulată" },
];

export const RIDER_REPORT_NOTE =
  "Raport al călătorului, nu date oficiale ale operatorului.";

export type RiderReport = {
  id: string;
  tripId: string;
  date: string;
  choice: DelayChoice;
  source: "rider";
  reportedAt: string;
};

export const OPERATOR_STATUS_CODES = ["on-time", "delayed", "cancelled"] as const;

export type OperatorStatusCode = (typeof OPERATOR_STATUS_CODES)[number];

export type OperatorStatusRecord = {
  tripId: string;
  date: string;
  code: OperatorStatusCode;
  source: "operator";
  updatedAt: string;
};

const STATUS_LABEL = {
  "on-time": "La timp",
  delayed: "Întârziat",
  cancelled: "Anulată",
} as const satisfies Record<OperatorStatusCode, string>;

export type TripStatus = {
  code: OperatorStatusCode;
  label: (typeof STATUS_LABEL)[OperatorStatusCode];
  minutesLabel: string | null;
  riderReported: boolean;
  operatorSet: boolean;
};

const ON_TIME: TripStatus = {
  code: "on-time",
  label: "La timp",
  minutesLabel: null,
  riderReported: false,
  operatorSet: false,
};

export function isDelayChoice(value: string): value is DelayChoice {
  return (DELAY_CHOICES as readonly string[]).includes(value);
}

export function isOperatorStatusCode(value: string): value is OperatorStatusCode {
  return (OPERATOR_STATUS_CODES as readonly string[]).includes(value);
}

export function statusForTrip(
  tripId: string,
  date: string,
  reports: readonly RiderReport[],
  operatorStatuses: readonly OperatorStatusRecord[] = [],
): TripStatus {
  const rider = latestRiderReport(tripId, date, reports);
  const operator = latestOperatorStatus(tripId, date, operatorStatuses);
  const riderStatus = rider ? statusFromReport(rider) : null;

  if (operator) {
    return {
      code: operator.code,
      label: STATUS_LABEL[operator.code],
      minutesLabel: riderStatus?.minutesLabel ?? null,
      riderReported: Boolean(rider),
      operatorSet: true,
    };
  }
  return riderStatus ?? ON_TIME;
}

function latestRiderReport(
  tripId: string,
  date: string,
  reports: readonly RiderReport[],
): RiderReport | undefined {
  for (let index = reports.length - 1; index >= 0; index -= 1) {
    const report = reports[index];
    if (report.tripId === tripId && report.date === date && report.source === "rider") {
      return report;
    }
  }
  return undefined;
}

function latestOperatorStatus(
  tripId: string,
  date: string,
  statuses: readonly OperatorStatusRecord[],
): OperatorStatusRecord | undefined {
  for (let index = statuses.length - 1; index >= 0; index -= 1) {
    const status = statuses[index];
    if (status.tripId === tripId && status.date === date && status.source === "operator") {
      return status;
    }
  }
  return undefined;
}

function statusFromReport(report: RiderReport): TripStatus {
  if (report.choice === "cancelled") {
    return {
      code: "cancelled",
      label: "Anulată",
      minutesLabel: null,
      riderReported: true,
      operatorSet: false,
    };
  }
  return {
    code: "delayed",
    label: "Întârziat",
    minutesLabel: report.choice === "30+" ? "30+ min" : `${report.choice} min`,
    riderReported: true,
    operatorSet: false,
  };
}
