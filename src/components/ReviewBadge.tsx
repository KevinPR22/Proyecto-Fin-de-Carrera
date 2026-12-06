import { CheckCircle2, Circle, MessageCircleWarning } from 'lucide-react';
import { REVIEW_LABELS, type ReviewState } from '../lib/documentReview';

export default function ReviewBadge({ state }: { state: ReviewState }) {
  const icons = { pending: Circle, reviewed: CheckCircle2, observed: MessageCircleWarning };
  const Icon = icons[state];
  const colors = { pending: 'text-slate-600', reviewed: 'text-green-800', observed: 'text-amber-800' };
  return <span className={`inline-flex items-center gap-1 text-xs ${colors[state]}`}>
    <Icon size={14} aria-hidden="true" /> {REVIEW_LABELS[state]}
  </span>;
}
