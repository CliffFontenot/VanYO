/** One row in the place picker. `tokens` are the ids and names the server also accepts. */
export type PickerChoice = {
  label: string;
  tokens: string[];
  kind: "city" | "stop";
  cityId: string;
  stopId: string | null;
};
