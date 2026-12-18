/**
 * Preset registry: ready-made sets of business drivers a seller can install in one click
 * from Settings → Business drivers. Add a preset by adding an entry here.
 */
import type { DriverSeed } from "../constants";
import { mandateDrivers } from "./eu-einvoicing";

export type DriverPreset = {
  key: string;
  name: string;
  description: string;
  drivers: () => DriverSeed[];
};

export const PRESETS: DriverPreset[] = [
  {
    key: "eu-einvoicing",
    name: "EU e-invoicing mandates",
    description: "B2B e-invoicing and e-reporting deadlines by country, with sources. For anyone selling finance, tax or invoicing software into Europe.",
    drivers: () => mandateDrivers(),
  },
];

/** Installed on first run so a new database is not empty. */
export const DEFAULT_PRESET = "eu-einvoicing";

export const getPreset = (key: string) => PRESETS.find((p) => p.key === key) ?? null;
