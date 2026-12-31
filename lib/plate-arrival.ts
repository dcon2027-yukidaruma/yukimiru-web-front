// yukimiru-web-sv/snowfall-prediction/src/snowfall_prediction/model.py
// snow-removal-v1-f4bfc79dbcfc (simulation). The JSON is model_weights.json["mass"]
// only. The source file SHA-256 is f4bfc79dbcfc5dd3092bbc6fbfd86fdf74d6b33a73457ca87481047a8d4a9ae5.
import layers from "./plate-arrival-weights.json";

type Hour = { snowfall_cm: number; temperature_c: number };

function bounded(value: number, min: number, max: number): boolean {
  return Number.isFinite(value) && value >= min && value <= max;
}

// model.py _network and _probability. ReLU applies only to the hidden layers.
function score(inputs: number[]): number {
  let values = inputs;
  for (const [i, layer] of layers.entries()) {
    values = layer.weight.map((row, j) => {
      const z =
        row.reduce((sum, w, k) => sum + w * values[k], 0) + layer.bias[j];
      return i === layers.length - 1 ? z : Math.max(0, z);
    });
  }
  return 1 / (1 + Math.exp(-Math.max(-60, Math.min(60, values[0]))));
}

/**
 * Experimental, synthetic-trained threshold model for one plate.
 * Supply consecutive, complete forecast hours starting at +1 h. The caller
 * checks timestamps and freshness. Each score is for its own forecast prefix.
 * Evaluating every hour extends the server's slot-end sampling. The first
 * crossing is not a snow mass estimate, work recommendation or safety limit.
 */
export function plateArrival(
  massKg: number,
  thresholdKg: number,
  hours: readonly Hour[],
): { reachedHour: number | null; scores: number[] } {
  if (!bounded(massKg, 0, 15) || !bounded(thresholdKg, 0.01, 15)) {
    throw new RangeError("Invalid plate mass or threshold");
  }
  if (!Array.isArray(hours) || hours.length < 1 || hours.length > 72) {
    throw new RangeError("Expected 1 to 72 hourly forecasts");
  }
  // Validate the full interval, including sparse entries and any hours
  // following the first crossing. Never fill missing observations with zero.
  for (const hour of hours) {
    if (
      !bounded(hour?.snowfall_cm, 0, 1000) ||
      !bounded(hour?.temperature_c, -100, 100)
    ) {
      throw new RangeError("Invalid or missing hourly forecast");
    }
  }
  if (massKg >= thresholdKg) return { reachedHour: 0, scores: [] };

  const gap = thresholdKg - massKg;
  const scores: number[] = [];
  let reachedHour: number | null = null;
  let snowfall = 0;
  let warming = 0;
  let gain = 0;
  let peakGain = 0;
  for (const { snowfall_cm: snow, temperature_c: temperature } of hours) {
    const warm = Math.max(0, temperature);
    snowfall += snow;
    warming += warm;
    gain += 0.034 * snow - 0.006 * warm;
    peakGain = Math.max(peakGain, gain);
    // Exactly mass_features(...)[0:6]. No distance or case climate inputs.
    const value = score([
      (gap - peakGain) / 0.5,
      gap / 2,
      peakGain,
      snowfall / 40,
      warming / 180,
      (scores.length + 1) / 72,
    ]);
    scores.push(value);
    if (value >= 0.5 && reachedHour === null) reachedHour = scores.length;
  }
  return { reachedHour, scores };
}
