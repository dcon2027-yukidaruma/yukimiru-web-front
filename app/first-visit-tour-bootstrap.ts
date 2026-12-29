export const tutorialStorageKey = "yukimiru-first-visit-tour-v1";

export const tutorialBootstrap = `
try {
  if (localStorage.getItem("${tutorialStorageKey}") !== "1") {
    document.documentElement.dataset.firstVisitTour = "";
  }
} catch {}
`;
