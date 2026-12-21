import * as Sentry from "@sentry/browser";
import { datadogRum } from "@datadog/browser-rum";

const environment = process.env.NEXT_PUBLIC_ENVIRONMENT || "development";
const version = process.env.NEXT_PUBLIC_RELEASE;

if (process.env.NEXT_PUBLIC_SENTRY_DSN) {
  Sentry.init({
    dsn: process.env.NEXT_PUBLIC_SENTRY_DSN,
    environment,
    release: version,
    integrations: [Sentry.browserTracingIntegration()],
    tracesSampleRate: 0.1,
  });
}

if (
  process.env.NEXT_PUBLIC_DD_APPLICATION_ID &&
  process.env.NEXT_PUBLIC_DD_CLIENT_TOKEN
) {
  datadogRum.init({
    applicationId: process.env.NEXT_PUBLIC_DD_APPLICATION_ID,
    clientToken: process.env.NEXT_PUBLIC_DD_CLIENT_TOKEN,
    site: process.env.NEXT_PUBLIC_DD_SITE || "us5.datadoghq.com",
    service: "yukimiru-web-front",
    env: environment,
    version,
    sessionSampleRate: 100,
    sessionReplaySampleRate: 0,
    trackUserInteractions: false,
    trackResources: true,
    trackLongTasks: true,
    defaultPrivacyLevel: "mask",
  });
}
