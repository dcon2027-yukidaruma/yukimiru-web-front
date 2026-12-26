const candidateWindow = {
  start: "2025-11-30T08:00:00+09:00",
  end: "2025-11-30T12:00:00+09:00",
  gust: 3,
  precipitation: 20,
};

const candidate = { ...candidateWindow, score: 0.52, before_limit: true };
const later = {
  start: "2025-11-30T12:00:00+09:00",
  end: "2025-11-30T16:00:00+09:00",
  score: 0.17,
  before_limit: false,
  gust: 7,
  precipitation: 80,
};

export const candidateRecommendation = {
  as_of: "2025-11-29T06:00:00+09:00",
  source: "simulation",
  model_source: "simulation",
  uncertainty: "unvalidated_on_real_snow",
  status: "candidate",
  reason: null,
  candidate,
  slots: [candidate, later],
  weather_reference: null,
  latest: {
    observed_at: "2025-11-29T06:00:00+09:00",
    snow_mass_kg: 0.823,
    distance_cm: 88.55,
    probe_temperature_c: -3.21,
    air_temperature_c: -4.52,
    humidity_percent: 69.8,
  },
};

export const weatherReferenceRecommendation = {
  ...candidateRecommendation,
  status: "not_reached",
  candidate: null,
  slots: [candidate, { ...later, before_limit: true }],
  weather_reference: {
    start: "2025-12-01T08:00:00+09:00",
    end: "2025-12-01T12:00:00+09:00",
    gust: 2,
    precipitation: 10,
  },
};

export const measuredUnavailableRecommendation = {
  ...candidateRecommendation,
  source: "measured",
  status: "unavailable",
  reason: "uncalibrated_mass",
  candidate: null,
  slots: [],
  latest: { ...candidateRecommendation.latest, snow_mass_kg: null },
};
