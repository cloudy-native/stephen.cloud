// The native radio group works without JavaScript. A morning question
// selects the matching example before the browser follows the anchor.
for (const link of document.querySelectorAll<HTMLAnchorElement>(".briefing[data-tour]")) {
  link.addEventListener("click", (event) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const input = document.getElementById(`moment-${link.dataset.tour}`) as HTMLInputElement | null;
    if (input) input.checked = true;
  });
}
