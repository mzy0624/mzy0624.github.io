import { element } from '../api/dom.js';
import { routingExplanation } from '../data/routing-explanation.js';

let triggerSequence = 0;

export function createRoutingExplanationTrigger() {
  triggerSequence += 1;
  const tooltipId = `routing-explanation-${triggerSequence}`;
  const trigger = element(
    'button',
    {
      className: 'unknown-explanation-trigger',
      text: '?',
      attributes: {
        type: 'button',
        'aria-label': 'Why this answer?',
        'aria-describedby': tooltipId,
      },
    },
  );
  const tooltip = element('span', {
    className: 'unknown-explanation-tooltip',
    text: routingExplanation.text,
    attributes: { id: tooltipId, role: 'tooltip' },
  });

  return element(
    'span',
    { className: 'unknown-explanation-control' },
    trigger,
    tooltip,
  );
}
