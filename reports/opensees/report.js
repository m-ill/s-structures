const picker = document.getElementById('case-picker');
const cases = Array.from(document.querySelectorAll('article'));
function showCase() {
  const selected = cases.find(c => c.id === location.hash.slice(1)) || cases[0];
  for (const c of cases) c.hidden = c !== selected;
  picker.value = selected.id;
}
picker.addEventListener('change', () => { location.hash = picker.value; });
window.addEventListener('hashchange', showCase);
showCase();

const stepPicker = document.getElementById('step-picker');
function showStep() {
  for (const row of document.querySelectorAll('[data-step]')) row.hidden = row.dataset.step !== stepPicker.value;
}
if (stepPicker) {
  stepPicker.value = stepPicker.options[stepPicker.options.length-1].value;
  stepPicker.addEventListener('change', showStep);
  showStep();
}

let closed = [];
window.addEventListener('beforeprint', () => {
  closed = Array.from(document.querySelectorAll('details:not([open])'));
  for (const d of closed) d.open = true;
});
window.addEventListener('afterprint', () => {
  for (const d of closed) d.open = false;
  closed = [];
});
