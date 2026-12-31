// jsdom lacks the native dialog open/close and focus restoration algorithms.
if (
  typeof HTMLDialogElement !== "undefined" &&
  !HTMLDialogElement.prototype.showModal
) {
  const openers = new WeakMap<HTMLDialogElement, HTMLElement>();
  HTMLDialogElement.prototype.showModal = function () {
    if (document.activeElement instanceof HTMLElement) {
      openers.set(this, document.activeElement);
    }
    this.open = true;
    this.querySelector<HTMLElement>("button:not(:disabled)")?.focus();
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
    openers.get(this)?.focus();
    openers.delete(this);
  };
}
