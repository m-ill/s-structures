export function resultEvidence(doc, label, calculation) {
  const details = doc.createElement('details');
  const summary = doc.createElement('summary');
  summary.textContent = 'ⓘ ' + label;
  summary.title = calculation;
  const body = doc.createElement('p');
  body.textContent = calculation;
  details.appendChild(summary);
  details.appendChild(body);
  return details;
}
