// Prints a receipt from the screen the person is on, without opening another tab (browser only).

/** Phone browsers print the whole page instead of one frame, so there the receipt opens by itself. */
export const canPrintFrame = () => window.matchMedia("(pointer: fine)").matches;

/** Prints the receipt shown in this frame. */
export function printFrame(frame: HTMLIFrameElement | null) {
  const w = frame?.contentWindow;
  if (!w) return;
  w.focus();
  w.print();
}

/** Loads a bill's receipt in a hidden frame and prints it. */
export function printReceipt(href: string) {
  document.getElementById("print-frame")?.remove();
  const f = document.createElement("iframe");
  f.id = "print-frame";
  f.setAttribute("aria-hidden", "true");
  // Not display:none: browsers print a frame that is not laid out as an empty page.
  f.style.cssText = "position:fixed;inset-inline-start:-9999px;top:0;width:320px;height:600px;border:0";
  f.onload = () => printFrame(f);
  f.src = href;
  document.body.appendChild(f);
}
