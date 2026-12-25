/* The three papers of a vehicle, and what their state means in words. */
import { day, daysUntil } from './format.js';
import { Chip } from './ui.jsx';

export const PAPERS = [
  ['rc', 'RC'],
  ['insurance', 'Insurance'],
  ['puc', 'PUC'],
];
const SOON = 30; // days

/** Is there something for the owner to do? Yes if a paper is missing, was refused, or ends soon. */
export const needsCare = (paper) =>
  !paper || paper.state === 'refused' || (paper.state === 'checked' && daysUntil(paper.expires_at) <= SOON);

/** The state of one paper as time left. "12 days left" says more than a date does. sent: words for a paper on its way. */
export function PaperState({ paper, sent = 'To check' }) {
  if (!paper) return <Chip>Not added yet</Chip>;
  if (paper.state === 'sent') {
    return (
      <Chip tone="blue" icon="file">
        {sent}
      </Chip>
    );
  }
  if (paper.state === 'refused') return <Chip icon="x">Not accepted</Chip>;
  const left = daysUntil(paper.expires_at);
  if (left < 0) {
    return (
      <Chip tone="red" icon="alert">
        Expired {day(paper.expires_at)}
      </Chip>
    );
  }
  if (left <= SOON) {
    return (
      <Chip tone="amber" icon="clock">
        {left === 0 ? 'Ends today' : left === 1 ? '1 day left' : `${left} days left`}
      </Chip>
    );
  }
  return <span>Valid to {day(paper.expires_at)}</span>;
}
