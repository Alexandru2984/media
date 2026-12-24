export const REPORT_REASONS = [
  ['spam', 'Spam sau înșelătorie'],
  ['harassment', 'Hărțuire sau intimidare'],
  ['hate', 'Discurs instigator la ură'],
  ['violence', 'Violență sau amenințări'],
  ['sexual', 'Conținut sexual'],
  ['self_harm', 'Autovătămare'],
  ['impersonation', 'Uzurpare de identitate'],
  ['privacy', 'Încălcarea vieții private'],
  ['illegal', 'Activitate ilegală'],
  ['other', 'Alt motiv'],
];
const REASON_LABELS = Object.fromEntries(REPORT_REASONS);
const TARGET_LABELS = { user: 'Cont', post: 'Postare', comment: 'Comentariu' };

export const reasonLabel = (reason) => REASON_LABELS[reason] || 'Alt motiv';
export const targetLabel = (target) => TARGET_LABELS[target] || 'Conținut';
