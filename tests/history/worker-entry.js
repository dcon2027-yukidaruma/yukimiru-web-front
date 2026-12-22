import staticWorker from "../../worker/index.js";
import { serveHistory } from "../../worker/history.js";

const localHistoryWorker = {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/api/v1/history") {
      return serveHistory(request, url, env.READINGS);
    }
    return staticWorker.fetch(request, env);
  },
};

export default localHistoryWorker;
