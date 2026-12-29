import * as Sentry from "@sentry/browser";
import { registerGuideTool } from "./app/register-guide-tool";

registerGuideTool();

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

const applicationId = process.env.NEXT_PUBLIC_DD_APPLICATION_ID;
const clientToken = process.env.NEXT_PUBLIC_DD_CLIENT_TOKEN;

if (applicationId && clientToken) {
  // Fetch the RUM SDK asynchronously so its download and initialization do not
  // hold up hydration. Sentry remains available for startup errors.
  void import("@datadog/browser-rum")
    .then(({ datadogRum }) => {
      datadogRum.init({
        applicationId,
        clientToken,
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
    })
    .catch((error: unknown) => Sentry.captureException(error));
}
